import type { EngineInterface, Register } from 'claude-code'

import type { SwarmView, WorkerRequest, WorkerState } from '../types'
import { createAcpClient, type AcpClient } from './acp'
import {
  AFTER_COMMAND_MS,
  BROWSER_SERVER,
  CHILD_COMMAND,
  CHILD_ENVIRONMENT,
  CLOSE_LIMIT_MS,
  COLLECT_MS,
  DEFAULT_LEVEL,
  DEFAULT_MAX_WORKERS,
  DEFAULT_MODEL,
  EVERY_WORKER,
  LIMITS_AGE_MS,
  MAX_CONTINUATIONS,
  MAX_ERROR_CHARACTERS,
  MS_PER_SECOND,
  QUESTION_MARK,
  SECONDS_PER_MINUTE,
  SILENCE_LIMIT_MS,
  START_LIMIT_MS,
  SWARM_COMMAND,
  TICK_MS,
  USAGE_COMMAND,
  USAGE_TIMEOUT_MS,
} from './constants'
import type { Limit, Report, Rights } from './types'
import { changedFiles } from './utils/changedFiles'
import { continueText } from './utils/continueText'
import { coordinatorText } from './utils/coordinatorText'
import { isAllowed } from './utils/isAllowed'
import { isDeliveryDue } from './utils/isDeliveryDue'
import { layoutRows } from './utils/layoutRows'
import { leftWorktrees } from './utils/leftWorktrees'
import { limitsIn } from './utils/limitsIn'
import { makeWorktree } from './utils/makeWorktree'
import { messageOf } from './utils/messageOf'
import { questionIn } from './utils/questionIn'
import { refusalOf } from './utils/refusalOf'
import { refusedTitle } from './utils/refusedTitle'
import { removeWorktree } from './utils/removeWorktree'
import { reportText } from './utils/reportText'
import { statusText } from './utils/statusText'
import { summaryRow } from './utils/summaryRow'
import { toOneLine } from './utils/toOneLine'
import { usedUp } from './utils/usedUp'
import { workerText } from './utils/workerText'

/** Where the rows read the swarm from. */
const VIEW = { plugin: 'swarm-agy', key: 'view' } as const
const EMPTY_VIEW: SwarmView = { isOn: false, workers: [], heldCount: 0, now: 0 }

/** What a subagent of Claude Code reads: the reports would go to the main conversation, which did not ask for them. */
const MAIN_ONLY = 'Only the main conversation can use swarm-agy workers.'

type Child = Awaited<ReturnType<EngineInterface['process']['open']>>['token']

/** One worker, from the `spawn` call until it is stopped. */
type Worker = {
  name: string
  model: string
  level: string
  /** Absent until `agy` has started it. */
  sessionId?: string
  state: WorkerState
  /** Set by a stop: whatever of it still runs then reaches nobody. */
  isStopped: boolean
  /** What its row says: what it does, its question, or why it failed. */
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
}

// The swarm of this session. The engine loads the module once for each session, so these are never shared
let maxWorkers = DEFAULT_MAX_WORKERS
const workers = new Map<string, Worker>()
let held: Report[] = []
let child: Child | undefined
let client: AcpClient | undefined
let isOn = false
/** Set when the person stopped Claude: reports then wait for `/swarm-agy`, so that none lands in another task. */
let isPaused = false
let isDelivering = false
/** Counts how often everything was stopped, so that work begun before a stop can tell that it is over. */
let stopCount = 0
let isOnTerminal = true
let ticker: { cancel: () => void } | undefined
let limits: Limit[] = []
let limitsReadAt = Number.NEGATIVE_INFINITY

/** Whether a worker is in a turn or on its way to one; a message for it then has to wait. */
const isBusy = (worker: Worker) => worker.state === 'running' || worker.state === 'starting'
/** The workers that take up a place. */
const livingWorkers = () => [...workers.values()].filter(worker => worker.state !== 'failed')

/**
 * Lets work run on after its hook has answered: the read loop, the turns, the deliveries.
 *
 * When the mod is unloaded meanwhile, the engine refuses every further `$` call. That is the work's end, not a failure
 * anybody can act on, so it goes to the debug log at most.
 *
 * @param $ - The engine interface.
 * @param work - The work, already begun.
 */
function inBackground($: EngineInterface, work: Promise<unknown>) {
  work.catch(error => {
    try {
      $.ui.log(`stopped: ${messageOf(error)}`, { to: 'debug' })
    } catch {
      // Unloaded: there is no log to write to either
    }
  })
}

/**
 * Shows the swarm as it is now; everything that changes a worker calls it. Writing the view redraws the rows.
 *
 * @param $ - The engine interface.
 * @returns The view it wrote.
 */
async function publish($: EngineInterface): Promise<SwarmView> {
  // The limit that runs out first is the one to know about
  const [lowestLimit] = [...limits].sort((left, right) => left.left - right.left)
  const view: SwarmView = {
    isOn,
    workers: [...workers.values()].map(({ name, model, state, detail, startedAt, seconds, tokens }) => ({
      name,
      model,
      state,
      detail,
      startedAt,
      seconds,
      tokens,
    })),
    // While workers run, reports are held for each other, and that needs nobody's attention
    heldCount: isPaused ? held.length : 0,
    quota: lowestLimit && { window: lowestLimit.window, left: lowestLimit.left },
    now: await $.clock.now(),
  }
  await $.state.set(VIEW, view)
  // The other surfaces have no rows under the prompt to draw
  if (!isOnTerminal) $.ui.status(view.workers.length > 0 || view.heldCount > 0 ? summaryRow(view) : undefined)
  return view
}

/**
 * Sends the held reports to Claude in one message, when they are due; called after every turn, failure, stop and tick.
 *
 * @param $ - The engine interface.
 */
async function deliver($: EngineInterface) {
  // Again after each delivery, since reports may have come in while Claude took the last one
  for (;;) {
    const now = await $.clock.now()
    // One delivery at a time: a second one would put the reports in two requests
    if (isPaused || isDelivering || !isDeliveryDue(held, [...workers.values()].some(isBusy), now)) break

    isDelivering = true
    let batch: Report[] = []
    const stopCountBefore = stopCount
    let isRefused = false
    try {
      await $.clock.sleep(COLLECT_MS)
      // Stopped in the meantime
      if (isPaused || held.length === 0) continue
      batch = held
      held = []
      const answer = await $.prompt.submit({ text: batch.map(reportText).join('\n\n'), wait: false })
      isRefused = answer.drop !== undefined
    } catch {
      isRefused = true
    } finally {
      isDelivering = false
      // The person stopped Claude and has typed nothing since. A stop of the workers meanwhile has dropped the batch for good
      if (isRefused && stopCount === stopCountBefore) {
        held = [...batch, ...held]
        isPaused = true
      }
    }
  }
  await publish($)
}

/**
 * Puts a turn's outcome on hold for Claude; called at the end of a turn and when a worker fails.
 *
 * @param $ - The engine interface.
 * @param worker - The worker.
 * @param state - Where the turn leaves it.
 * @param error - Why it failed.
 */
async function hold($: EngineInterface, worker: Worker, state: WorkerState, error?: string) {
  const { name, model, turn, seconds, tokens, text, refused } = worker
  const { worktree } = worker.rights
  const now = await $.clock.now()
  const changed = worktree === undefined ? [] : ((await changedFiles($, worktree.path)) ?? ['(git could not list the changes)'])
  // Stopped while git listed the changes: a stop drops what has not been delivered
  if (worker.isStopped) return

  held.push({
    worker: name,
    model,
    state,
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

/**
 * Reads the Gemini limits again when they are old; every tick asks for it. It takes seconds, so nothing waits for it.
 *
 * @param $ - The engine interface.
 */
async function refreshLimits($: EngineInterface) {
  const now = await $.clock.now()
  if (now - limitsReadAt < LIMITS_AGE_MS) return
  // Before the command runs, so that the next tick does not start a second one
  limitsReadAt = now
  const { stdout } = await $.process.run(USAGE_COMMAND, { timeoutMs: USAGE_TIMEOUT_MS })
  limits = limitsIn(stdout)
  await publish($)
}

/**
 * Ends a worker that cannot go on, and tells Claude why; called for an error of `agy`, a time limit and a lost child.
 *
 * @param $ - The engine interface.
 * @param worker - The worker.
 * @param reason - Why it cannot go on.
 */
async function failWorker($: EngineInterface, worker: Worker, reason: string) {
  // Its end has been told already
  if (worker.isStopped || worker.state === 'failed') return
  // Before anything is awaited: a time limit and a lost child may both come here
  worker.state = 'failed'
  worker.detail = reason
  const unsentCount = worker.queue.splice(0).length
  const now = await $.clock.now()
  worker.seconds = Math.round((now - worker.startedAt) / MS_PER_SECOND)

  const emptyLimit = usedUp(limits, now)
  const notes = [
    reason,
    ...(unsentCount > 0 ? [`${unsentCount} queued message(s) never reached it.`] : []),
    ...(emptyLimit === undefined ? [] : [`Also: ${emptyLimit}.`]),
  ]
  await hold($, worker, 'failed', notes.join('\n'))
  if (worker.sessionId !== undefined && client !== undefined) inBackground($, client.closeWorker(worker.sessionId))
  // Nobody is left to use the child
  if (livingWorkers().length === 0) await closeChild($)
  await deliver($)
}

/**
 * Reads the child until it ends; it runs on after the `spawn` call that opened the child.
 *
 * @param $ - The engine interface.
 * @param token - The child.
 * @param itsClient - The client that speaks to it.
 */
async function readChild($: EngineInterface, token: Child, itsClient: AcpClient) {
  let errorOutput = ''
  let reason = 'agy ended'
  try {
    // Until the exit comes as the last piece
    for (;;) {
      const piece = await $.process.read({ token })
      if ('exit' in piece) {
        reason = `agy ended (${piece.exit.signal ?? `exit code ${piece.exit.code}`})`
        break
      }
      // Bytes that are no text are no protocol
      if (!('text' in piece)) continue
      if (piece.stream === 'stdout') itsClient.receive(piece.text)
      else errorOutput = (errorOutput + piece.text).slice(-MAX_ERROR_CHARACTERS)
    }
  } catch (error) {
    reason = `lost agy: ${messageOf(error)}`
  }

  itsClient.fail(reason)
  // Closed on purpose, or another child has taken its place
  if (child !== token) return
  child = undefined
  client = undefined
  const fullReason = errorOutput.trim() === '' ? reason : `${reason}\n${errorOutput.trim()}`
  // Every worker ran in this child
  for (const worker of livingWorkers()) await failWorker($, worker, fullReason)
}

/**
 * Opens the child for the first worker of a `spawn` call; later workers share it. It rejects when `agy` cannot start.
 *
 * @param $ - The engine interface.
 */
async function openChild($: EngineInterface) {
  if (child !== undefined) return
  const { token } = await $.process.open({ argv: CHILD_COMMAND, env: CHILD_ENVIRONMENT })
  // Every worker was stopped while it opened
  if (livingWorkers().length === 0) {
    await $.process.close({ token })
    return
  }

  const findWorker = (sessionId: string) => [...workers.values()].find(worker => worker.sessionId === sessionId)
  child = token
  client = createAcpClient({
    write: text => $.process.send({ token, text }),
    isAllowed: (sessionId, call) => {
      const worker = findWorker(sessionId)
      // A stopped worker may do nothing any more
      if (worker === undefined) return false
      if (isAllowed(call, worker.rights)) return true
      worker.refused.push(refusedTitle(call))
      worker.isCutOff = true
      return false
    },
    onText: (sessionId, text) => {
      const worker = findWorker(sessionId)
      if (worker === undefined) return
      worker.text += text
      worker.isCutOff = false
      worker.hasSpoken = true
    },
    onStep: (sessionId, title) => {
      const worker = findWorker(sessionId)
      if (worker === undefined) return
      worker.detail = title
      worker.hasSpoken = true
      inBackground($, publish($))
    },
  })
  inBackground($, readChild($, token, client))
}

/**
 * Closes the child when nobody uses it, so that no process stays behind; the engine ends everything the child started too.
 *
 * @param $ - The engine interface.
 */
async function closeChild($: EngineInterface) {
  const token = child
  child = undefined
  client = undefined
  ticker?.cancel()
  ticker = undefined
  // It may have ended by itself in this moment
  if (token !== undefined) await $.process.close({ token }).catch(() => undefined)
}

/**
 * Starts the ticker, unless it runs; every turn does. It counts the seconds on the rows and watches the time limits.
 *
 * @param $ - The engine interface.
 */
function startTicker($: EngineInterface) {
  ticker ??= $.clock.every(TICK_MS, () => inBackground($, tick($)))
}

/**
 * Does one second of the ticker, and stops it when there is nothing left to count.
 *
 * @param $ - The engine interface.
 */
async function tick($: EngineInterface) {
  const now = await $.clock.now()
  inBackground($, refreshLimits($))
  // Only a busy worker can be late
  for (const worker of [...workers.values()].filter(isBusy)) {
    if (worker.hasSpoken) Object.assign(worker, { hasSpoken: false, heardAt: now })
    // `agy` waits for something, such as a sign-in nobody sees
    if (worker.state === 'starting' && now - worker.startedAt > START_LIMIT_MS) {
      await failWorker($, worker, `did not start within ${START_LIMIT_MS / MS_PER_SECOND} s`)
    } else if (worker.state === 'running' && now - worker.heardAt > SILENCE_LIMIT_MS) {
      await failWorker($, worker, `sent nothing for ${SILENCE_LIMIT_MS / MS_PER_SECOND / SECONDS_PER_MINUTE} minutes`)
    }
  }
  // The workers are done, and what is held waits for the person
  if (![...workers.values()].some(isBusy) && (held.length === 0 || isPaused)) {
    ticker?.cancel()
    ticker = undefined
  }
  await deliver($)
}

/**
 * Runs one turn of a worker to its end, and then the messages that came in meanwhile; called for its first message and for
 * each one Claude sends while it rests.
 *
 * @param $ - The engine interface.
 * @param worker - A worker that is in no turn.
 * @param message - What to tell it.
 */
async function takeTurn($: EngineInterface, worker: Worker, message: string) {
  let nextMessage: string | undefined = message
  while (nextMessage !== undefined) {
    // Before anything is awaited, so that a message sent now is queued
    Object.assign(worker, { state: 'running', detail: 'thinking', text: '', refused: [], turn: worker.turn + 1 })
    const startedAt = await $.clock.now()
    Object.assign(worker, { startedAt, heardAt: startedAt })
    startTicker($)
    await publish($)

    // A refusal ends the turn with nothing said, so the worker is told to go on
    let prompt: string | undefined = nextMessage
    for (let continuationCount = 0; prompt !== undefined; continuationCount += 1) {
      worker.isCutOff = false
      const answer = worker.sessionId === undefined ? undefined : await client?.prompt(worker.sessionId, prompt)
      // Stopped, or failed by a time limit, while it ran
      if (worker.isStopped || worker.state !== 'running') return
      if (answer === undefined || answer.error !== undefined) return failWorker($, worker, answer?.error ?? 'agy ended')
      worker.tokens += answer.tokens
      const lastRefused = worker.refused.at(-1)
      prompt = worker.isCutOff && lastRefused !== undefined && continuationCount < MAX_CONTINUATIONS ? continueText(lastRefused) : undefined
    }

    worker.seconds = Math.round(((await $.clock.now()) - startedAt) / MS_PER_SECOND)
    const question = questionIn(worker.text)
    const endState = question === undefined ? 'idle' : 'waiting'
    // The worker still counts as running here: a message sent while git lists its changes must not begin a second turn
    await hold($, worker, endState)
    if (worker.isStopped || worker.state !== 'running') return
    worker.state = endState
    worker.detail = question === undefined ? 'reported' : `${QUESTION_MARK} ${question}`
    nextMessage = worker.queue.length > 0 ? worker.queue.splice(0).join('\n\n') : undefined
  }
  await deliver($)
}

/**
 * Starts one accepted worker and runs its first turn; it runs on after the `spawn` call has answered.
 *
 * @param $ - The engine interface.
 * @param worker - The worker.
 * @param prompt - Claude's brief.
 * @param sessionFolder - The session's folder, where a worker without a worktree works.
 */
async function runWorker($: EngineInterface, worker: Worker, prompt: string, sessionFolder: string) {
  const { model, level, rights } = worker
  const mcpServers = rights.browserBrief === undefined ? [] : [BROWSER_SERVER]
  const itsClient = client
  const started = await itsClient?.startWorker(rights.worktree?.path ?? sessionFolder, { model, level }, mcpServers)
  if (started === undefined || started.error !== undefined) return failWorker($, worker, started?.error ?? 'agy ended')
  // Stopped, or out of time, while it started
  if (worker.isStopped || worker.state !== 'starting') {
    await itsClient?.closeWorker(started.sessionId)
    return
  }
  worker.sessionId = started.sessionId
  await takeTurn($, worker, [workerText(prompt, rights), ...worker.queue.splice(0)].join('\n\n'))
}

/**
 * Ends one worker while others go on, and waits until `agy` confirms it; {@link stopWorkers} calls it.
 *
 * @param $ - The engine interface.
 * @param worker - The worker.
 * @returns Whether it is certain that the worker does nothing any more.
 */
async function endWorker($: EngineInterface, worker: Worker): Promise<boolean> {
  // It has got no message yet, and {@link runWorker} sends none to a stopped worker
  if (worker.sessionId === undefined || client === undefined) return true
  return Promise.race([client.closeWorker(worker.sessionId), $.clock.sleep(CLOSE_LIMIT_MS).then(() => false)])
}

/**
 * Stops workers by name, for the `stop` tool and `/swarm-agy stop`; the last one takes the child with it.
 *
 * @param $ - The engine interface.
 * @param names - The workers; a name nobody has is left out.
 * @returns What the caller has to say about it: messages that were never read, and worktrees that stay.
 */
async function stopWorkers($: EngineInterface, names: readonly string[]): Promise<string[]> {
  const stoppedWorkers = names.map(name => workers.get(name)).filter(worker => worker !== undefined)
  // All of them before anything is awaited, so that none begins another turn
  for (const worker of stoppedWorkers) {
    worker.isStopped = true
    workers.delete(worker.name)
  }

  // Closing the child ends its workers for certain
  const isLastOne = livingWorkers().length === 0
  if (isLastOne) await closeChild($)
  const haveEnded = await Promise.all(stoppedWorkers.map(worker => isLastOne || endWorker($, worker)))

  const notes: string[] = []
  const unsentCount = stoppedWorkers.reduce((count, worker) => count + worker.queue.length, 0)
  if (unsentCount > 0) notes.push(`${unsentCount} queued message(s) never reached them.`)
  const sessionFolder = await $.session.cwd()
  for (const [index, { name, rights }] of stoppedWorkers.entries()) {
    const { worktree } = rights
    if (worktree === undefined) continue
    // A worker that may still write needs its folder
    if (!haveEnded[index]) notes.push(`Kept, because agy did not confirm that ${name} has ended: ${worktree.path} (${worktree.branch})`)
    else if (!(await removeWorktree($, sessionFolder, worktree))) notes.push(`Kept, because the work in it is not merged: ${worktree.path} (${worktree.branch})`)
  }
  await deliver($)
  return notes
}

/**
 * Forgets everything of this conversation, when it ends: its workers cannot report to another one.
 *
 * @param $ - The engine interface.
 */
async function forgetConversation($: EngineInterface) {
  stopCount += 1
  // What still runs for them must reach nobody
  for (const worker of workers.values()) worker.isStopped = true
  workers.clear()
  held = []
  isOn = false
  isPaused = false
  await closeChild($)
  await publish($)
}

/**
 * Gives Claude the three tools. Only `/swarm-agy` does, so that other conversations do not pay for their descriptions.
 *
 * @param $ - The engine interface.
 */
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
              browser: { type: 'boolean', description: 'Gives it a headless browser that opens only the addresses in the brief.' },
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
 * Starts the workers of one `spawn` call.
 *
 * Each accepted worker takes its place before git and `agy` are asked for anything, so that a stop in the meantime finds it.
 *
 * @param $ - The engine interface.
 * @param requests - The workers Claude asked for.
 * @returns One line for each worker, or `{ deny }` when none can start.
 */
async function spawnWorkers($: EngineInterface, requests: readonly WorkerRequest[]): Promise<{ result: string } | { deny: string }> {
  const stopCountBefore = stopCount
  const sessionFolder = await $.session.cwd()
  const now = await $.clock.now()
  const emptyLimit = usedUp(limits, now)
  if (emptyLimit !== undefined) {
    // No worker runs, so no tick would ever read them again
    inBackground($, refreshLimits($))
    return { deny: `No worker started: ${emptyLimit}.` }
  }
  if (stopCount !== stopCountBefore) return { deny: 'No worker started: the person has just stopped the workers.' }

  // The person works with the swarm again, so its reports may come
  isPaused = false
  const refusals = new Map<WorkerRequest, string>()
  const accepted: { request: WorkerRequest; worker: Worker }[] = []
  for (const request of requests) {
    const takenNames = livingWorkers().map(worker => worker.name)
    const refusal = refusalOf(request, takenNames, maxWorkers - takenNames.length)
    if (refusal !== undefined) {
      refusals.set(request, refusal)
      continue
    }
    const { name, prompt, model = DEFAULT_MODEL, level = DEFAULT_LEVEL, browser } = request
    const worker: Worker = {
      name,
      model,
      level,
      state: 'starting',
      isStopped: false,
      detail: 'starting',
      startedAt: now,
      heardAt: now,
      hasSpoken: false,
      seconds: 0,
      tokens: 0,
      turn: 0,
      text: '',
      refused: [],
      isCutOff: false,
      queue: [],
      rights: { browserBrief: browser === true ? prompt : undefined },
    }
    workers.set(name, worker)
    accepted.push({ request, worker })
  }
  await publish($)

  // One after the other: git locks the repository while it adds a worktree
  for (const { request, worker } of accepted) {
    if (request.access !== 'write' || worker.isStopped) continue
    const made = await makeWorktree($, sessionFolder, worker.name, request.base === 'HEAD')
    if (made.refusal !== undefined) {
      refusals.set(request, made.refusal)
      worker.isStopped = true
      workers.delete(worker.name)
    } else if (worker.isStopped) {
      // Whoever stopped it could not know of the worktree yet
      await removeWorktree($, sessionFolder, made.worktree)
    } else {
      worker.rights = { ...worker.rights, worktree: made.worktree }
    }
  }

  const isAnyLeft = accepted.some(({ worker }) => !worker.isStopped)
  try {
    if (isAnyLeft) await openChild($)
  } catch (error) {
    // Nothing has run in them, so their places and worktrees are free again
    for (const { worker } of accepted.filter(each => !each.worker.isStopped)) {
      worker.isStopped = true
      workers.delete(worker.name)
      if (worker.rights.worktree !== undefined) await removeWorktree($, sessionFolder, worker.rights.worktree)
    }
    await publish($)
    return {
      deny: `Could not start the Antigravity CLI: ${messageOf(error)}. Install it, run \`agy\` once in a terminal to sign in, then try again.`,
    }
  }

  const startedWorkers = accepted.filter(({ worker }) => !worker.isStopped)
  // Not awaited: the call answers now, the reports come later
  for (const { request, worker } of startedWorkers) inBackground($, runWorker($, worker, request.prompt, sessionFolder))
  if (startedWorkers.length > 0) startTicker($)
  await publish($)

  const answers = requests.map(request => {
    const refusal = refusals.get(request)
    if (refusal !== undefined) return `${request.name}: refused: ${refusal}`
    const worker = accepted.find(each => each.request === request)?.worker
    if (worker === undefined || worker.isStopped) return `${request.name}: stopped by the person before it started`
    return `${request.name}: started${worker.rights.worktree === undefined ? '' : ` in ${worker.rights.worktree.path}`}`
  })
  return { result: [...answers, ...(startedWorkers.length > 0 ? ['Their reports arrive as messages. End your turn now.'] : [])].join('\n') }
}

/**
 * Answers `/swarm-agy` with transcript lines that Claude never reads; called by the command's hook in {@link register} for
 * all that is news to the person only.
 *
 * Any `text` in a command's answer makes the engine record the command, and the next request then carries it, even with
 * `isTextDisplayOnly`.
 *
 * @param $ - The engine interface of the command's hook.
 * @param lines - What to say. Each becomes a row of its own, since the engine draws a line break inside a row as `\uFFFD`.
 * @returns The command's answer: nothing for the engine to record.
 * @example
 * tellPerson($, ['Handed to Claude.'])
 * // => {}, and the transcript shows "swarm-agy: Handed to Claude."
 */
function tellPerson($: EngineInterface, lines: readonly string[]): Record<string, never> {
  for (const line of lines) $.ui.log(toOneLine(line))
  return {}
}

/**
 * Registers `/swarm-agy`, its tools and its rows; the engine calls it at load and on every reload.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 * @param options - `maxWorkers`, from the plugin's settings.
 * @returns Nothing; the hooks it adds are the mod.
 * @example
 * // typing `/swarm-agy find every route`
 * // => Claude starts workers, and `agy · 3 running` stands under the prompt
 */
export const register: Register = (on, options) => {
  const chosenMaximum = Math.floor(Number(options?.maxWorkers))
  maxWorkers = chosenMaximum > 0 ? chosenMaximum : DEFAULT_MAX_WORKERS

  on('session.start', async ($, e, next) => {
    isOnTerminal = e.surface === null || e.surface === 'terminal'
    await $.command.register({
      name: SWARM_COMMAND,
      description: 'Hand a task to Antigravity CLI workers on Gemini models',
      argumentHint: '[task | status | stop]',
      // stop and status must work while Claude is in a turn; a task then waits for the turn to end
      immediate: true,
    })

    const { value: viewBefore = EMPTY_VIEW } = await $.state.get(VIEW)
    // The mod was reloaded in the middle of a conversation: the engine ended the workers with the old copy
    if (viewBefore.isOn && !isOn) {
      isOn = true
      await registerTools($)
      const now = await $.clock.now()
      // Claude would wait for their reports for ever
      for (const { name, model, tokens, state } of viewBefore.workers) {
        if (state === 'failed') continue
        const error = 'the swarm-agy mod was reloaded, which ended this worker'
        held.push({ worker: name, model, state: 'failed', turn: 0, seconds: 0, tokens, text: '', refused: [], error, heldSince: now })
      }
      // Not awaited: the message may wait for a turn, and the session's start may not
      inBackground($, deliver($))
    }

    return next(e)
  })

  on('command.run', { command: SWARM_COMMAND }, async ($, e) => {
    const typedText = e.args.trim()
    // The person is back: what was held for them may go out
    isPaused = false

    if (typedText === 'stop') {
      stopCount += 1
      const workerCount = workers.size
      const droppedCount = held.length
      held = []
      const notes = await stopWorkers($, [...workers.keys()])
      const lines = [`Stopped ${workerCount} worker(s), dropped ${droppedCount} report(s).`, ...notes]
      // Claude may be waiting for a report that now never comes. An answer with `text` keeps `/swarm-agy stop` in the
      // conversation, which is how Claude learns of it
      if (workerCount > 0 || droppedCount > 0) return { text: lines.join('\n'), isTextDisplayOnly: true }
      return tellPerson($, lines)
    }

    // Once for each conversation
    if (!isOn) {
      isOn = true
      await registerTools($)
    }

    if (typedText !== '' && typedText !== 'status') {
      let refusal: string | undefined
      try {
        // `consent` makes it the person's own request, and lets the call answer before the turn it starts
        const answer = await $.prompt.submit({ text: coordinatorText(typedText), consent: `Typed /${SWARM_COMMAND}` })
        refusal = answer.drop
      } catch (error) {
        refusal = messageOf(error)
      }
      // The task itself reaches Claude as a prompt, which the transcript shows too
      return tellPerson($, [refusal === undefined ? 'Handed to Claude.' : `Could not hand the task to Claude: ${refusal}`])
    }

    // After this hook has answered: the engine refuses a prompt that a command sends while it runs
    $.clock.after(AFTER_COMMAND_MS, () => inBackground($, deliver($)))
    const pathsInUse = [...workers.values()].flatMap(worker => worker.rights.worktree?.path ?? [])
    const worktreeLines = await leftWorktrees($, await $.session.cwd(), pathsInUse)
    return tellPerson($, [...statusText(await publish($)).split('\n'), ...worktreeLines])
  })

  on('tool.run', { tool: 'mcp__swarm-agy__spawn' }, async ($, e) => {
    if (e.agentId !== undefined) return { deny: MAIN_ONLY }
    const requests = e.workers ?? []
    if (requests.length === 0) return { deny: 'Name at least one worker.' }
    return spawnWorkers($, requests)
  })

  on('tool.run', { tool: 'mcp__swarm-agy__send' }, async ($, e) => {
    if (e.agentId !== undefined) return { deny: MAIN_ONLY }
    const { to, text } = e
    const worker = workers.get(to)
    if (worker === undefined) {
      return { deny: `No worker is named ${to}. Alive: ${livingWorkers().map(each => each.name).join(', ') || 'none'}.` }
    }
    if (worker.state === 'failed') return { deny: `${to} has failed: ${worker.detail}. Start a new worker.` }

    // The person works with the swarm again, so its reports may come
    isPaused = false
    const { browserBrief } = worker.rights
    // Claude may name another address for its browser
    if (browserBrief !== undefined) worker.rights = { ...worker.rights, browserBrief: `${browserBrief}\n${text}` }
    if (isBusy(worker)) {
      worker.queue.push(text)
      return { result: `queued: ${to} reads it after the turn it is in` }
    }
    // Not awaited: the call answers now, the report comes later
    inBackground($, takeTurn($, worker, text))
    return { result: 'sent. Its answer arrives as a message.' }
  })

  on('tool.run', { tool: 'mcp__swarm-agy__stop' }, async ($, e) => {
    if (e.agentId !== undefined) return { deny: MAIN_ONLY }
    const { to } = e
    if (to !== EVERY_WORKER && !workers.has(to)) return { deny: `No worker is named ${to}.` }
    const names = to === EVERY_WORKER ? [...workers.keys()] : [to]
    const notes = await stopWorkers($, names)
    return { result: [`stopped: ${names.join(', ') || 'none were alive'}`, ...notes].join('\n') }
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
    await forgetConversation($)
    return next(e)
  })

  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const { value: view = EMPTY_VIEW } = await $.state.get(VIEW)
    const ownRowCount = e.props.text === null ? 0 : e.props.text.split('\n').length
    const rows = layoutRows(view, { rows: e.props.maxRows - ownRowCount, columns: e.props.columns })
    if (rows.length === 0) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {/* The person's own status line, and rows of other mods, as Claude Code draws them: a colour in the text is an escape
            sequence, and the engine refuses a mod's whole drawing over one */}
        {await next(e)}
        {rows.map(({ text, state }) => (
          <Text
            wrap="truncate"
            dimColor={state === undefined || state === 'idle'}
            color={state === 'failed' ? 'error' : state === 'waiting' ? 'warning' : undefined}
          >
            {text}
          </Text>
        ))}
      </Box>
    )
  })
}
