import type { EngineInterface, Register } from 'claude-code'
import type { SwarmView, WorkerRequest, WorkerState } from '../types'
import { createAcpClient, type AcpClient } from './acp'
import { changesIn, leftWorktrees, makeWorktree, removeWorktree, type Worktree } from './git'
import {
  BROWSER_SERVER,
  COLLECT_MS,
  DEFAULT_LEVEL,
  DEFAULT_MAX_WORKERS,
  DEFAULT_MODEL,
  MAX_CONTINUATIONS,
  SILENCE_LIMIT_MS,
  START_LIMIT_MS,
  continueText,
  coordinatorText,
  isAllowed,
  isDeliveryDue,
  layoutRows,
  limitsIn,
  questionIn,
  refusalOf,
  refusedTitle,
  reportText,
  statusText,
  summaryRow,
  workerText,
  usedUp,
  type Limit,
  type Report,
  type Rights,
} from './swarm'

/** Where the rows read the swarm from. */
const VIEW = { plugin: 'swarm-agy', key: 'view' } as const
const EMPTY_VIEW: SwarmView = { isOn: false, workers: [], heldCount: 0, now: 0 }

/** One child serves every worker; each worker runs in a process of its own behind it. */
const CHILD_COMMAND = ['agy', 'acp', '--sandbox', '--process-per-session']

type Child = Awaited<ReturnType<EngineInterface['process']['open']>>['token']

/** One worker, as long as it lives. */
type Worker = {
  name: string
  model: string
  level: string
  sessionId?: string
  state: WorkerState | 'stopped'
  detail: string
  startedAt: number
  /** When it was last known to have sent anything, for the time limit. */
  heardAt: number
  /** Whether it sent anything since the ticker last looked. */
  hasSpoken: boolean
  seconds: number
  tokens: number
  turn: number
  /** The answer of the turn that runs. */
  text: string
  refused: string[]
  /** Whether a refusal was the last thing that happened, so the turn ends with nothing said. */
  isCutOff: boolean
  /** Messages for after the turn that runs. */
  queue: string[]
  rights: Rights
  /** Where a `write` worker works. Its changes stay there until Claude has merged them. */
  worktree?: Worktree
}

/** How old the Gemini limits on the rows may get while workers run. */
const LIMITS_AGE_MS = 5 * 60_000

// The swarm of this session. The engine loads the module once for each session, so these are never shared.
let maxWorkers = DEFAULT_MAX_WORKERS
const workers = new Map<string, Worker>()
let held: Report[] = []
let child: Child | undefined
let client: AcpClient | undefined
let isOn = false
/** Set when the person stopped Claude: reports then wait for `/swarm-agy`, so none lands in another task. */
let isPaused = false
let isDelivering = false
let isOnTerminal = true
let ticker: { cancel: () => void } | undefined
let limits: Limit[] = []
let limitsReadAt = Number.NEGATIVE_INFINITY

const isBusy = (worker: Worker) => worker.state === 'running' || worker.state === 'starting'
const alive = () => [...workers.values()].filter(worker => worker.state !== 'failed')

/**
 * Lets work run on after its hook has answered: the read loop, the turns, the deliveries.
 *
 * When the mod is unloaded meanwhile, the engine refuses every further `$` call. That is the work's end, not a failure
 * anybody can act on, so it goes to the debug log at most.
 */
function inBackground($: EngineInterface, work: Promise<unknown>) {
  work.catch(error => {
    try {
      $.ui.log(`stopped: ${error instanceof Error ? error.message : String(error)}`, { to: 'debug' })
    } catch {
      // Unloaded: there is no log to write to either
    }
  })
}

/** Shows the swarm as it is now; everything that changes a worker calls it. */
async function publish($: EngineInterface) {
  const view: SwarmView = {
    isOn,
    workers: [...workers.values()].map(({ name, model, state, detail, startedAt, seconds, tokens }) => ({
      name,
      model,
      state: state as WorkerState,
      detail,
      startedAt,
      seconds,
      tokens,
    })),
    // While workers run, reports are held for each other and that needs nobody's attention
    heldCount: isPaused ? held.length : 0,
    // The limit that runs out first is the one to know about
    quota: [...limits].sort((a, b) => a.left - b.left).map(({ window, left }) => ({ window, left }))[0],
    now: await $.clock.now(),
  }
  await $.state.set(VIEW, view)
  // The other surfaces have no rows under the prompt to draw
  if (!isOnTerminal) $.ui.status(view.workers.length > 0 || view.heldCount > 0 ? summaryRow(view) : undefined)
  return view
}

/** Sends the held reports to Claude in one message, when they are due. */
async function deliver($: EngineInterface) {
  for (;;) {
    const now = await $.clock.now()
    // One delivery at a time: a second one would put the reports in two requests
    if (isPaused || isDelivering || !isDeliveryDue(held, [...workers.values()].some(isBusy), now)) break
    isDelivering = true
    let batch: Report[] = []
    try {
      await $.clock.sleep(COLLECT_MS)
      // Stopped by the person, or dropped by /swarm-agy stop, in the meantime
      if (isPaused || held.length === 0) continue
      batch = held
      held = []
      const answer = await $.prompt.submit({ text: batch.map(reportText).join('\n\n'), wait: false })
      if (answer.drop === undefined) continue
      // The person stopped Claude and has typed nothing since
      held = [...batch, ...held]
      isPaused = true
    } catch {
      held = [...batch, ...held]
      isPaused = true
    } finally {
      isDelivering = false
    }
  }
  await publish($)
}

/** Puts a turn's outcome on hold for Claude. */
async function hold($: EngineInterface, worker: Worker, now: number, error?: string) {
  const { name, model, turn, seconds, tokens, text, refused, state, worktree } = worker
  const changed = worktree === undefined ? [] : await changesIn($, worktree)
  held.push({
    worker: name,
    model,
    state: state as WorkerState,
    turn,
    seconds,
    tokens,
    text,
    refused,
    worktree: worktree && { path: worktree.path, branch: worktree.branch, changed },
    error,
    heldSince: now,
  })
}

/** Reads the Gemini limits again when they are old. It takes seconds, so nothing waits for it. */
async function refreshLimits($: EngineInterface) {
  const now = await $.clock.now()
  if (now - limitsReadAt < LIMITS_AGE_MS) return
  // Before the call, so that the next tick does not ask a second time
  limitsReadAt = now
  const { stdout } = await $.process.run(['agy', 'usage', '--json'], { timeoutMs: 30_000 })
  limits = limitsIn(stdout)
  await publish($)
}

/** Ends a worker that cannot go on, and tells Claude why. */
async function failWorker($: EngineInterface, worker: Worker, reason: string) {
  // Stopped or failed already: its end has been told
  if (worker.state === 'stopped' || worker.state === 'failed') return
  // Before anything is awaited: a time limit and a lost child may both come here
  worker.state = 'failed'
  worker.detail = reason
  const now = await $.clock.now()
  const unsent = worker.queue.length
  worker.seconds = Math.round((now - worker.startedAt) / 1000)
  worker.queue = []
  const empty = usedUp(limits, now)
  const notes = [reason, ...(unsent > 0 ? [`${unsent} queued message(s) never reached it.`] : []), ...(empty === undefined ? [] : [`Also: ${empty}.`])]
  await hold($, worker, now, notes.join('\n'))
  if (worker.sessionId !== undefined && client !== undefined) inBackground($, client.closeWorker(worker.sessionId))
  if (alive().length === 0) await closeChild($)
  await deliver($)
}

/** Reads the child until it ends; it runs on after the `spawn` call that started it. */
async function readChild($: EngineInterface, token: Child, itsClient: AcpClient) {
  let lastError = ''
  let reason = 'agy ended'
  try {
    for (;;) {
      const piece = await $.process.read({ token })
      if ('exit' in piece) {
        reason = `agy ended (${piece.exit.signal ?? `exit code ${piece.exit.code}`})`
        break
      }
      if (!('text' in piece)) continue
      if (piece.stream === 'stdout') itsClient.receive(piece.text)
      else lastError = (lastError + piece.text).slice(-500)
    }
  } catch (error) {
    reason = `lost agy: ${error instanceof Error ? error.message : String(error)}`
  }

  itsClient.fail(reason)
  // Closed on purpose, or another child has taken its place
  if (child !== token) return
  child = undefined
  client = undefined
  const why = lastError.trim() === '' ? reason : `${reason}\n${lastError.trim()}`
  for (const worker of alive()) await failWorker($, worker, why)
}

/** Opens the child for the first worker; later workers share it. */
async function openChild($: EngineInterface) {
  if (child !== undefined) return
  const { token } = await $.process.open({
    argv: CHILD_COMMAND,
    // Google asks for this where another program runs agy, so that two updates do not collide
    env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
  })
  const bySession = (sessionId: string) => [...workers.values()].find(worker => worker.sessionId === sessionId)
  child = token
  client = createAcpClient({
    write: text => $.process.send({ token, text }),
    isAllowed: (sessionId, call) => {
      const worker = bySession(sessionId)
      if (isAllowed(call, worker?.rights ?? { hasBrowser: false })) return true
      if (worker !== undefined) {
        worker.refused.push(refusedTitle(call))
        worker.isCutOff = true
      }
      return false
    },
    onText: (sessionId, text) => {
      const worker = bySession(sessionId)
      if (worker === undefined) return
      worker.text += text
      worker.isCutOff = false
      worker.hasSpoken = true
    },
    onStep: (sessionId, title) => {
      const worker = bySession(sessionId)
      if (worker === undefined) return
      worker.detail = title
      worker.hasSpoken = true
      inBackground($, publish($))
    },
  })
  inBackground($, readChild($, token, client))
}

/** Closes the child when nobody uses it, so that no process stays behind. */
async function closeChild($: EngineInterface) {
  const token = child
  child = undefined
  client = undefined
  ticker?.cancel()
  ticker = undefined
  if (token !== undefined) await $.process.close({ token }).catch(() => undefined)
}

/** Counts the seconds on the rows and watches the time limits, while any worker is busy or a report waits. */
function startTicker($: EngineInterface) {
  if (ticker !== undefined) return
  ticker = $.clock.every(1000, () => inBackground($, tick($)))
}

/** One second of the ticker. */
async function tick($: EngineInterface) {
  const now = await $.clock.now()
  inBackground($, refreshLimits($))
  for (const worker of [...workers.values()].filter(isBusy)) {
    if (worker.hasSpoken) Object.assign(worker, { hasSpoken: false, heardAt: now })
    if (worker.state === 'starting' && now - worker.startedAt > START_LIMIT_MS) {
      await failWorker($, worker, `did not start within ${START_LIMIT_MS / 1000} s`)
    } else if (worker.state === 'running' && now - worker.heardAt > SILENCE_LIMIT_MS) {
      await failWorker($, worker, `sent nothing for ${SILENCE_LIMIT_MS / 60_000} minutes`)
    }
  }
  // Nothing left to count: the workers are done, and what is held waits for the person
  if (![...workers.values()].some(isBusy) && (held.length === 0 || isPaused)) {
    ticker?.cancel()
    ticker = undefined
  }
  await deliver($)
}

/** Runs one turn of a worker to its end, and then the messages that came in meanwhile. */
async function takeTurn($: EngineInterface, worker: Worker, message: string) {
  let next: string | undefined = message
  while (next !== undefined) {
    // Before anything is awaited, so that a second message sent now is queued
    Object.assign(worker, { state: 'running', detail: 'thinking', text: '', refused: [] })
    const startedAt = await $.clock.now()
    Object.assign(worker, { startedAt, heardAt: startedAt })
    worker.turn += 1
    startTicker($)
    await publish($)

    // A refusal ends the turn with nothing said, so the worker is told to go on
    for (let continuations = 0; next !== undefined; continuations += 1) {
      worker.isCutOff = false
      const answer = await client?.prompt(worker.sessionId!, next)
      // Stopped, or failed by a time limit, while it ran
      if (worker.state !== 'running') return
      if (answer === undefined || answer.error !== undefined) return failWorker($, worker, answer?.error ?? 'agy ended')
      worker.tokens += answer.tokens
      next = worker.isCutOff && continuations < MAX_CONTINUATIONS ? continueText(worker.refused.at(-1)!) : undefined
    }

    const now = await $.clock.now()
    const question = questionIn(worker.text)
    worker.state = question === undefined ? 'idle' : 'waiting'
    worker.detail = question === undefined ? 'reported' : `QUESTION: ${question}`
    worker.seconds = Math.round((now - worker.startedAt) / 1000)
    await hold($, worker, now)
    // Stopped while git listed its changes
    if (workers.get(worker.name) !== worker) return
    next = worker.queue.length > 0 ? worker.queue.splice(0).join('\n\n') : undefined
  }
  await deliver($)
}

/** Starts one accepted worker; it runs on after the `spawn` call has answered. */
async function runWorker($: EngineInterface, worker: Worker, prompt: string, cwd: string) {
  const servers = worker.rights.hasBrowser ? [BROWSER_SERVER] : []
  const started = await client?.startWorker(worker.worktree?.path ?? cwd, { model: worker.model, level: worker.level }, servers)
  if (started === undefined || started.error !== undefined) return failWorker($, worker, started?.error ?? 'agy ended')
  // Stopped, or out of time, while it started
  if (worker.state !== 'starting') {
    await client?.closeWorker(started.sessionId)
    return
  }
  worker.sessionId = started.sessionId
  await takeTurn($, worker, [workerText(prompt, worker.rights), ...worker.queue.splice(0)].join('\n\n'))
}

/** Ends workers by name for `stop` and `/swarm-agy stop`; the last one takes the child with it. */
async function stopWorkers($: EngineInterface, names: readonly string[]) {
  let unsent = 0
  const stopped: Worker[] = []
  for (const name of names) {
    const worker = workers.get(name)
    if (worker === undefined) continue
    worker.state = 'stopped'
    unsent += worker.queue.length
    workers.delete(name)
    stopped.push(worker)
    if (worker.sessionId !== undefined && client !== undefined) inBackground($, client.closeWorker(worker.sessionId))
  }
  if (alive().length === 0) await closeChild($)

  const kept: string[] = []
  const cwd = await $.session.cwd()
  for (const { worktree } of stopped) {
    if (worktree !== undefined && !(await removeWorktree($, cwd, worktree))) kept.push(`${worktree.path} (${worktree.branch})`)
  }
  await deliver($)
  return [
    ...(unsent > 0 ? [`${unsent} queued message(s) never reached them.`] : []),
    ...(kept.length > 0 ? [`Kept, because the work in it is not merged: ${kept.join(', ')}`] : []),
  ].join('\n')
}

/** Forgets everything of this conversation: its workers cannot report to another one. */
async function reset($: EngineInterface) {
  for (const worker of workers.values()) worker.state = 'stopped'
  workers.clear()
  held = []
  isOn = false
  isPaused = false
  await closeChild($)
  await publish($)
}

/** Gives Claude the three tools. Only `/swarm-agy` does, so other conversations do not pay for their descriptions. */
async function registerTools($: EngineInterface) {
  const name = { type: 'string', description: 'The name of a worker.' }
  await $.tool.register({
    name: 'spawn',
    description:
      'Start background workers on Gemini models. They read and search in this folder and on the web, and on request change files in a worktree or look at a page in a browser. Answers at once. Each report arrives later by itself as a message: end your turn, do not wait or poll. A worker sees nothing of this conversation.',
    inputSchema: {
      type: 'object',
      properties: {
        workers: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Short, a-z, 0-9 and "-".' },
              prompt: { type: 'string', description: 'A brief that stands on its own.' },
              model: { type: 'string', description: `gemini-4-hydrogen (fast), ${DEFAULT_MODEL} (default), or another gemini-* id.` },
              level: { type: 'string', description: `Thinking: ${DEFAULT_LEVEL} (default), medium, high, xhigh.` },
              access: { type: 'string', enum: ['read', 'write'], description: 'read (default), or write: change files in a git worktree of its own.' },
              base: { type: 'string', enum: ['HEAD'], description: 'With write: "HEAD" says that the worker may miss uncommitted changes.' },
              browser: { type: 'boolean', description: 'Gives it a headless browser, for a page the brief names.' },
            },
            required: ['name', 'prompt'],
          },
        },
      },
      required: ['workers'],
    },
    isDeferred: false,
    runsCode: true,
  })
  await $.tool.register({
    name: 'send',
    description: 'Send a message to a worker: the answer to its QUESTION:, or more work. It still knows what it did before.',
    inputSchema: { type: 'object', properties: { to: name, text: { type: 'string' } }, required: ['to', 'text'] },
    isDeferred: false,
  })
  await $.tool.register({
    name: 'stop',
    description: 'End a worker you no longer need, or "all".',
    inputSchema: { type: 'object', properties: { to: name }, required: ['to'] },
    isDeferred: false,
  })
}

/**
 * Registers `/swarm-agy`, its tools and its rows; the engine calls it at load and on every reload.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 * @param options - `maxWorkers`, from the plugin's settings.
 */
export const register: Register = (on, options) => {
  const chosen = Math.floor(Number(options?.maxWorkers))
  maxWorkers = chosen > 0 ? chosen : DEFAULT_MAX_WORKERS

  on('session.start', async ($, e, next) => {
    isOnTerminal = e.surface === null || e.surface === 'terminal'
    await $.command.register({
      name: 'swarm-agy',
      description: 'Hand a task to Antigravity CLI workers on Gemini models',
      argumentHint: '[task | status | stop]',
      // stop and status must work while Claude is in a turn; a task then waits for the turn to end
      immediate: true,
    })

    const { value: before = EMPTY_VIEW } = await $.state.get(VIEW)
    // The mod was reloaded in the middle of a conversation: the engine ended the workers with the old copy
    if (before.isOn && !isOn) {
      isOn = true
      await registerTools($)
      const now = await $.clock.now()
      for (const { name, model, tokens, state } of before.workers) {
        if (state === 'failed') continue
        held.push({ worker: name, model, state: 'failed', turn: 0, seconds: 0, tokens, text: '', refused: [], error: 'the swarm-agy mod was reloaded, which ended this worker', heldSince: now })
      }
      // Not awaited: the message may wait for a turn, and the session's start may not
      inBackground($, deliver($))
    }

    return next(e)
  })

  on('command.run', { command: 'swarm-agy' }, async ($, e) => {
    const typed = e.args.trim()
    // The person is back: what was held for them may go out
    isPaused = false

    if (typed === 'stop') {
      const count = workers.size
      const dropped = held.length
      held = []
      const notes = await stopWorkers($, [...workers.keys()])
      return { text: [`Stopped ${count} worker(s), dropped ${dropped} report(s).`, notes].filter(Boolean).join('\n'), isTextDisplayOnly: true }
    }

    if (!isOn) {
      isOn = true
      await registerTools($)
    }

    if (typed !== '' && typed !== 'status') {
      try {
        // `consent` makes it the person's own request, and lets the call answer before the turn it starts
        const answer = await $.prompt.submit({ text: coordinatorText(typed), consent: 'Typed /swarm-agy' })
        if (answer.drop !== undefined) return { text: `Could not hand the task to Claude: ${answer.drop}`, isTextDisplayOnly: true }
      } catch (error) {
        return { text: `Could not hand the task to Claude: ${error instanceof Error ? error.message : String(error)}`, isTextDisplayOnly: true }
      }
      return { text: 'Handed to Claude.', isTextDisplayOnly: true }
    }

    // After this hook has answered: the engine refuses a prompt that a command sends while it runs
    $.clock.after(100, () => inBackground($, deliver($)))
    const inUse = [...workers.values()].flatMap(worker => worker.worktree?.path ?? [])
    const left = await leftWorktrees($, await $.session.cwd(), inUse)
    return { text: [statusText(await publish($)), ...left].join('\n'), isTextDisplayOnly: true }
  })

  on('tool.run', { tool: 'mcp__swarm-agy__spawn' }, async ($, e) => {
    // Its report would go to the main conversation, which did not ask for it
    if (e.agentId !== undefined) return { deny: 'Only the main conversation can use swarm-agy workers.' }
    const requests = e.workers ?? []
    if (requests.length === 0) return { deny: 'Name at least one worker.' }

    const now = await $.clock.now()
    const empty = usedUp(limits, now)
    if (empty !== undefined) return { deny: `No worker started: ${empty}.` }

    // The person works with the swarm again, so its reports may come
    isPaused = false
    const cwd = await $.session.cwd()
    const answers: string[] = []
    const accepted: { request: WorkerRequest; worktree?: Worktree }[] = []
    for (const request of requests) {
      const taken = [...alive().map(worker => worker.name), ...accepted.map(each => each.request.name)]
      let refusal = refusalOf(request, taken, maxWorkers - taken.length)
      let worktree: Worktree | undefined
      if (refusal === undefined && request.access === 'write') {
        const made = await makeWorktree($, cwd, request.name, request.base === 'HEAD')
        refusal = made.refusal
        if (made.refusal === undefined) worktree = made.worktree
      }
      if (refusal === undefined) accepted.push({ request, worktree })
      answers.push(`${request.name}: ${refusal === undefined ? `started${worktree === undefined ? '' : ` in ${worktree.path}`}` : `refused: ${refusal}`}`)
    }
    if (accepted.length === 0) return { result: answers.join('\n') }

    try {
      await openChild($)
    } catch (error) {
      // Nothing has been written in them yet
      for (const { worktree } of accepted) if (worktree !== undefined) await removeWorktree($, cwd, worktree)
      const reason = error instanceof Error ? error.message : String(error)
      return { deny: `Could not start the Antigravity CLI: ${reason}. Install it, run \`agy\` once in a terminal to sign in, then try again.` }
    }

    const started = accepted.map(({ request, worktree }) => {
      const { name, prompt, model = DEFAULT_MODEL, level = DEFAULT_LEVEL, browser } = request
      const rights: Rights = { folder: worktree?.path, links: worktree?.links, hasBrowser: browser === true }
      const worker: Worker = { name, model, level, state: 'starting', detail: 'starting', startedAt: now, heardAt: now, hasSpoken: false, seconds: 0, tokens: 0, turn: 0, text: '', refused: [], isCutOff: false, queue: [], rights, worktree }
      workers.set(name, worker)
      return { worker, prompt }
    })
    await publish($)
    startTicker($)
    // Not awaited: the call answers now, the reports come later
    for (const { worker, prompt } of started) inBackground($, runWorker($, worker, prompt, cwd))

    return { result: `${answers.join('\n')}\nTheir reports arrive as messages. End your turn now.` }
  })

  on('tool.run', { tool: 'mcp__swarm-agy__send' }, async ($, e) => {
    if (e.agentId !== undefined) return { deny: 'Only the main conversation can use swarm-agy workers.' }
    const { to, text } = e
    const worker = workers.get(to)
    if (worker === undefined) return { deny: `No worker is named ${to}. Alive: ${alive().map(each => each.name).join(', ') || 'none'}.` }
    isPaused = false
    if (worker.state === 'failed') return { deny: `${to} has failed: ${worker.detail}. Start a new worker.` }
    if (isBusy(worker)) {
      worker.queue.push(text)
      return { result: `queued: ${to} reads it after the turn it is in` }
    }
    inBackground($, takeTurn($, worker, text))
    return { result: 'sent. Its answer arrives as a message.' }
  })

  on('tool.run', { tool: 'mcp__swarm-agy__stop' }, async ($, e) => {
    if (e.agentId !== undefined) return { deny: 'Only the main conversation can use swarm-agy workers.' }
    const { to } = e
    const names = to === 'all' ? [...workers.keys()] : [to]
    if (to !== 'all' && !workers.has(to)) return { deny: `No worker is named ${to}.` }
    const notes = await stopWorkers($, names)
    return { result: [`stopped: ${names.join(', ') || 'none were alive'}`, notes].filter(Boolean).join('\n') }
  })

  on('turn.complete', async ($, e, next) => {
    // The person stopped Claude: a report now would start it again
    if (e.agentId === undefined && e.reason === 'aborted' && (workers.size > 0 || held.length > 0)) {
      isPaused = true
      await publish($)
    }
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    // For every reason, /clear included: no other event tells that the conversation is over
    await reset($)
    return next(e)
  })

  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const { value: view = EMPTY_VIEW } = await $.state.get(VIEW)
    const own = e.props.text === null ? [] : e.props.text.split('\n')
    const rows = layoutRows(view, { rows: e.props.maxRows - own.length, columns: e.props.columns })
    if (rows.length === 0) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {/* The person's own status line keeps its place */}
        {e.props.text === null ? null : <Text dimColor>{e.props.text}</Text>}
        {rows.map(row => (
          <Text wrap="truncate" dimColor={row.state === undefined || row.state === 'idle'} color={row.state === 'failed' ? 'error' : row.state === 'waiting' ? 'warning' : undefined}>
            {row.text}
          </Text>
        ))}
      </Box>
    )
  })
}
