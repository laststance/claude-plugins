import type { On } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { SwarmView } from '../types'

/** What a fake worker does with one message: it answers, or asks to do something first. */
type Script = (message: string, turn: number) => { text?: string; asks?: { title: string; rawInput: object }; never?: true; error?: string }

/**
 * Stands for everything beneath the mod: an `agy acp` child that follows a script, and the engine calls the mod makes.
 *
 * @param on - The test's `on`.
 * @param script - What the workers answer.
 */
function world(on: On, script: Script) {
  const clock = mock.clock(on)
  const state = new Map<string, unknown>()
  /** The transcript lines the person reads. */
  const lines: string[] = []
  const seen = {
    clock,
    /** The messages Claude got, in order. */
    delivered: [] as string[],
    lines,
    /** Every message a worker got. */
    prompts: [] as string[],
    tools: [] as string[],
    permissionAnswers: [] as string[],
    /** The folder and the extra programs each worker started with. */
    sessions: [] as { cwd: string; mcpServers: { name: string }[] }[],
    /** The git commands that ran, without `git`. */
    git: [] as string[],
    /** What `git status` prints for a folder. */
    changes: {} as Record<string, string>,
    /** Whether the workers' branches are part of the session's commit. */
    isMerged: false,
    /** Worktrees that are there before the test starts one. */
    earlier: [] as string[],
    /** How long `git worktree add` takes. */
    addMs: 0,
    /** Whether the symbolic links of a worktree can be listed. */
    canListLinks: true,
    /** How long Claude Code takes to answer a prompt of the mod. */
    submitMs: 0,
    /** Whether `agy` answers when a worker is to end. */
    isCloseAnswered: true,
    fiveHourLeft: 0.82,
    /** How long `git status` takes. */
    statusMs: 0,
    opened: 0,
    closed: 0,
    /** Set to a reason to refuse the next prompts, as the engine does after the person stopped Claude. */
    stop: undefined as string | undefined,
    openFailure: undefined as string | undefined,
    exit: (code: number) => print({ exit: { code, signal: null } }),
  }

  // The child's stdout: pieces that wait for a read, or reads that wait for a piece
  const pieces: object[] = []
  const reads: ((piece: object) => void)[] = []
  const print = (piece: object) => {
    const read = reads.shift()
    // The mod's read loop is usually waiting already
    if (read) read(piece)
    else pieces.push(piece)
  }
  const say = (message: object) => print({ stream: 'stdout', text: `${JSON.stringify({ jsonrpc: '2.0', ...message })}\n` })

  let sessions = 0
  const turns = new Map<string, number>()
  const open = new Map<number, { id: number; sessionId: string }>()
  const finish = (id: number, sessionId: string, text: string | undefined) => {
    // After a refusal agy ends the turn with nothing said
    if (text !== undefined) say({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } })
    say({ id, result: { stopReason: 'end_turn', usage: { inputTokens: 1000, outputTokens: 100 } } })
  }

  on('process.open', () => {
    // As when agy is not installed
    if (seen.openFailure !== undefined) return { deny: seen.openFailure }
    seen.opened += 1
    return { value: { token: 'child' as never, pid: 1 } }
  })
  on('process.close', () => {
    seen.closed += 1
    return { value: undefined }
  })
  on('process.read', async () => ({ value: (pieces.shift() ?? (await new Promise<object>(resolve => reads.push(resolve)))) as never }))
  on('process.send', (_, e) => {
    const { id, method, params, result } = JSON.parse(e.text)
    if (method === undefined) {
      // No method: the mod's answer to a permission request: a refusal ends the turn with nothing said, as agy does it
      seen.permissionAnswers.push(result.outcome.optionId)
      const turn = open.get(id)
      if (turn) finish(turn.id, turn.sessionId, result.outcome.optionId === 'no' ? undefined : 'done')
    } else if (method === 'session/close' && !seen.isCloseAnswered) {
      // agy hangs: nothing comes back
    } else if (method === 'session/new') {
      sessions += 1
      seen.sessions.push(params)
      say({ id, result: { sessionId: `s${sessions}` } })
    } else if (method === 'session/prompt') {
      const message: string = params.prompt[0].text
      const turn = (turns.get(params.sessionId) ?? 0) + 1
      turns.set(params.sessionId, turn)
      seen.prompts.push(message)
      const { text, asks, never, error } = script(message, turn)
      // One of the four things a script can make the worker do
      if (error !== undefined) say({ id, error: { code: -32000, message: error } })
      else if (asks !== undefined) {
        const requestId = 9000 + id
        open.set(requestId, { id, sessionId: params.sessionId })
        say({
          id: requestId,
          method: 'session/request_permission',
          params: { sessionId: params.sessionId, toolCall: { name: 'run_command', kind: 'execute', ...asks }, options: [{ optionId: 'yes', kind: 'allow_once' }, { optionId: 'no', kind: 'reject_once' }] },
        })
      } else if (never !== true) finish(id, params.sessionId, text)
      // Every other request succeeds; what is in its answer the mod does not read
    } else if (id !== undefined) say({ id, result: {} })
    return { value: undefined }
  })

  on('process.run', async (_, e) => {
    const [program, ...args] = e.argv
    const answer = (stdout: string, exitCode = 0, stderr = '') => ({ value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } }) as never
    // `agy usage --json`
    if (program === 'agy') {
      return answer(JSON.stringify({ command: { data: { groups: [{ name: 'Gemini Models', buckets: [{ window: 'weekly', remaining_fraction: 0.99, reset_time: '2099-01-02T00:00:00Z' }, { window: '5h', remaining_fraction: seen.fiveHourLeft, reset_time: '2099-01-01T00:00:00Z' }] }] } } }))
    }
    // `find` lists the symbolic links of a new worktree
    if (program === 'find') return answer('', seen.canListLinks ? 0 : 1)
    seen.git.push(args.join(' '))
    if (args[0] === 'worktree' && args[1] === 'add' && seen.addMs > 0) await clock.sleep(seen.addMs)
    if (args[0] === 'rev-parse') return answer(`${e.init?.cwd}\n`)
    if (args[0] === 'status' && seen.statusMs > 0) await clock.sleep(seen.statusMs)
    if (args[0] === 'status') return answer(seen.changes[e.init?.cwd ?? ''] ?? '')
    if (args[0] === 'worktree' && args[1] === 'list') return answer(['/work/app', ...seen.earlier].map(path => `worktree ${path}\nHEAD abc\nbranch refs/heads/${path === '/work/app' ? 'main' : 'swarm-agy/fixer'}\n`).join('\n'))
    if (args[0] === 'merge-base') return answer('', seen.isMerged ? 0 : 1)
    return answer('')
  })
  on('ui.log', (_, e) => {
    seen.lines.push(e.text)
    return { value: undefined }
  })
  on('state.get', (_, e) => ({ value: { value: state.get(e.key) as never, version: 1 } }))
  on('state.set', (_, e) => {
    state.set(e.key, e.value)
    return { value: { isSet: true, version: 1 } }
  })
  on('session.cwd', () => ({ value: '/work/app' }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('tool.register', (_, e) => {
    seen.tools.push(e.name)
    return { value: { tool: `mcp__swarm-agy__${e.name}` } }
  })
  on('prompt.submit', async (_, e) => {
    if (seen.submitMs > 0) await clock.sleep(seen.submitMs)
    if (seen.stop !== undefined) return { drop: seen.stop }
    seen.delivered.push(e.text)
    return { text: e.text }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('turn.complete', () => ({}) as never)
  return { seen, state, view: () => state.get('view') as SwarmView | undefined }
}

const start = ($: Engine) => $.session.start({ cwd: '/work/app', surface: 'terminal', isInteractive: true })

/** The person types the command. */
const type = ($: Engine, args = '') =>
  $.command.run({ command: 'swarm-agy', args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } } as never)

/** Claude calls one of the mod's tools. */
const call = ($: Engine, tool: string, input: object) =>
  $.tool.call({ tool: `mcp__swarm-agy__${tool}`, ...input } as never) as Promise<{ result?: unknown; isError?: true; text?: string }>

const STATUS_LINE = { plugin: 'swarm-agy', surface: 'terminal', component: 'StatusLine', requestId: 'status-line', props: { text: null, isManaged: false, isWorking: false, maxRows: 5, columns: 100 } } as const

describe('/swarm-agy', () => {
  test('a conversation that never types it has none of its tools', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))

    // Act
    await start($)

    // Assert
    expect(seen.tools).toEqual([])
  })

  test('typing it gives Claude the tools', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))
    await start($)

    // Act
    await type($)

    // Assert
    expect(seen.tools).toEqual(['spawn', 'send', 'stop'])
  })

  // The test kit types for nobody, so the engine refuses the prompt here; that a task reaches Claude is a live check
  test('a task that begins with "stop" stops no worker, and a task Claude cannot get is said to the person', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ never: true }))
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'p' }] })

    // Act
    const answer = await type($, 'stop the flaky test from failing')

    // Assert
    expect(seen.closed).toBe(0)
    expect(seen.lines.at(-1)?.startsWith('Could not hand the task to Claude: ')).toBe(true)
    expect(answer.text).toBeUndefined()
  })

  test('/swarm-agy status tells the person, and leaves nothing for Claude to read', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))
    await start($)

    // Act
    const answer = await type($, 'status')

    // Assert
    expect(seen.lines).toEqual(['swarm-agy is on. No workers. Type /swarm-agy <task> to start some.'])
    // Either one would put `/swarm-agy status` in the next request
    expect(answer.text).toBeUndefined()
    expect(answer.context).toBeUndefined()
  })

  test('/swarm-agy stop with nothing to stop tells the person, and leaves nothing for Claude to read', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))
    await start($)

    // Act
    const answer = await type($, 'stop')

    // Assert
    expect(seen.lines).toEqual(['Stopped 0 worker(s), dropped 0 report(s).'])
    expect(answer.text).toBeUndefined()
  })

  test('/swarm-agy stop ends the workers, says how many, and stays in the conversation so that Claude waits for none', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ never: true }))
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'a', prompt: 'p' }, { name: 'b', prompt: 'p' }] })

    // Act
    const answer = await type($, 'stop')

    // Assert
    expect(answer.text).toBe('Stopped 2 worker(s), dropped 0 report(s).')
    expect(seen.closed).toBe(1)
  })
})

describe('workers and their reports', () => {
  test('two workers share one agy, and Claude gets both reports in one message', async ($, on) => {
    // Arrange
    const { seen } = world(on, message => ({ text: message.includes('routes') ? 'Six routes.' : 'Two forms.' }))
    await start($)
    await type($)

    // Act
    const answer = await call($, 'spawn', { workers: [{ name: 'routes', prompt: 'Count the routes.' }, { name: 'forms', prompt: 'Count the forms.' }] })
    await seen.clock.advance(400)

    // Assert
    expect(answer.result).toBe('routes: started\nforms: started\nTheir reports arrive as messages. End your turn now.')
    expect(seen.opened).toBe(1)
    expect(seen.delivered.length).toBe(1)
    expect(seen.delivered[0]?.includes('Six routes.')).toBe(true)
    expect(seen.delivered[0]?.includes('Two forms.')).toBe(true)
  })

  test("a worker's question reaches Claude while another works, and the answer goes to the same worker", async ($, on) => {
    // Arrange
    const { seen } = world(on, (message, turn) => {
      if (message.includes('slow')) return { never: true }
      return turn === 1 ? { text: 'Two candidates.\nQUESTION: which fruit?' } : { text: `You said ${message}.` }
    })
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'Pick a fruit.' }, { name: 'slow', prompt: 'slow' }] })
    await seen.clock.advance(400)

    // Act
    const answer = await call($, 'send', { to: 'scout', text: 'plum' })
    await seen.clock.advance(400)

    // Assert
    expect(seen.delivered.length).toBe(1)
    expect(seen.delivered[0]?.includes('QUESTION: which fruit?')).toBe(true)
    expect(answer.result).toBe('sent. Its answer arrives as a message.')
    expect(seen.prompts.at(-1)).toBe('plum')
  })

  test('a message to a worker in a turn is read after that turn, not lost', async ($, on) => {
    // Arrange
    const { seen } = world(on, (_, turn) => (turn === 1 ? { asks: { title: 'ls', rawInput: { CommandLine: 'ls' } } } : { text: 'second' }))
    await start($)
    await type($)

    // Act: both calls before the worker's turn can end
    await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'Look around.' }] })
    const answer = await call($, 'send', { to: 'scout', text: 'and count the files' })
    await seen.clock.advance(400)

    // Assert
    expect(answer.result).toBe('queued: scout reads it after the turn it is in')
    expect(seen.prompts.at(-1)?.endsWith('and count the files')).toBe(true)
    expect(seen.delivered.at(-1)?.includes('second')).toBe(true)
  })

  test('two messages sent to a resting worker at once make one turn after the other', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'p' }] })
    await seen.clock.advance(400)

    // Act
    const answers = await Promise.all([call($, 'send', { to: 'scout', text: 'one' }), call($, 'send', { to: 'scout', text: 'two' })])
    await seen.clock.advance(400)

    // Assert
    expect(answers.map(answer => String(answer.result).split(/[.:]/)[0]).sort()).toEqual(['queued', 'sent'])
    expect(seen.prompts.slice(1)).toEqual(['one', 'two'])
  })

  test('a refused action is named in the report, and the worker goes on without it', async ($, on) => {
    // Arrange
    const { seen } = world(on, message =>
      message.startsWith('Policy refused') ? { text: 'The rest is done.' } : { asks: { title: 'echo X > a.txt', rawInput: { CommandLine: 'echo X > a.txt', BypassSandbox: true } } },
    )
    await start($)
    await type($)

    // Act
    await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'Change a.txt.' }] })
    await seen.clock.advance(400)

    // Assert
    expect(seen.permissionAnswers).toEqual(['no'])
    expect(seen.delivered[0]?.includes('The rest is done.')).toBe(true)
    expect(seen.delivered[0]?.includes('[refused by policy]\necho X &gt; a.txt (BypassSandbox)')).toBe(true)
  })

  test('a worker that only tries refused actions is stopped after three more tries', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ asks: { title: 'rm a.txt', rawInput: { CommandLine: 'rm a.txt', BypassSandbox: true } } }))
    await start($)
    await type($)

    // Act
    await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'Delete a.txt.' }] })
    await seen.clock.advance(400)

    // Assert
    expect(seen.permissionAnswers).toEqual(['no', 'no', 'no', 'no'])
    expect(seen.delivered.length).toBe(1)
    expect(seen.delivered[0]?.includes('(empty)')).toBe(true)
  })
})

describe('when something goes wrong', () => {
  test('without agy on the machine, Claude reads what to do about it', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))
    seen.openFailure = 'spawn agy ENOENT'
    await start($)
    await type($)

    // Act
    const answer = await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'Look.' }] })

    // Assert
    expect(answer.text?.includes('spawn agy ENOENT')).toBe(true)
    expect(answer.text?.includes('run `agy` once in a terminal to sign in')).toBe(true)
  })

  test('an agy that ends takes its workers with it, and Claude hears it once for all of them', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ never: true }))
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'a', prompt: 'p' }, { name: 'b', prompt: 'p', access: 'write' }] })
    await seen.clock.advance(400)
    // The write worker's report comes a little later: git lists its changes first
    seen.statusMs = 100

    // Act
    seen.exit(1)
    await seen.clock.advance(400)

    // Assert
    expect(seen.delivered.length).toBe(1)
    expect(seen.delivered[0]?.split('agy ended (exit code 1)').length).toBe(3)
  })

  // The ticker runs 600 times here: about 3 s, and over the usual limit of 5 s on a busy machine
  test('a silent worker is given up after ten minutes', { timeoutMs: 30_000 }, async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ never: true }))
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'p' }] })
    await seen.clock.advance(400)

    // Act
    await seen.clock.advance(599_000)
    await seen.clock.advance(400)
    const before = seen.delivered.length
    await seen.clock.advance(3_000)
    await seen.clock.advance(400)

    // Assert
    expect(before).toBe(0)
    expect(seen.delivered[0]?.includes('sent nothing for 10 minutes')).toBe(true)
  })

  test('after the person stops Claude, reports wait until /swarm-agy is typed', async ($, on) => {
    // Arrange
    const { seen, view } = world(on, () => ({ text: 'Six routes.' }))
    await start($)
    await type($)
    seen.stop = 'the session was stopped and nobody has sent input since'
    await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'Count the routes.' }] })
    await seen.clock.advance(400)

    // Act
    seen.stop = undefined
    await seen.clock.advance(400)
    const whilePaused = [...seen.delivered]
    await type($)
    await seen.clock.advance(500)

    // Assert
    expect(whilePaused).toEqual([])
    expect(seen.delivered.length).toBe(1)
    expect(seen.delivered[0]?.includes('Six routes.')).toBe(true)
  })

  test('when Claude uses the workers again after a stop, reports come again by themselves', async ($, on) => {
    // Arrange
    const { seen, view } = world(on, () => ({ text: 'Six routes.' }))
    await start($)
    await type($)
    seen.stop = 'the session was stopped and nobody has sent input since'
    await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'p' }] })
    await seen.clock.advance(400)
    const heldCount = view()?.heldCount

    // Act
    seen.stop = undefined
    await call($, 'send', { to: 'scout', text: 'again' })
    await seen.clock.advance(400)

    // Assert
    expect(heldCount).toBe(1)
    expect(seen.delivered.length).toBe(1)
    expect(seen.delivered[0]?.split('</agy-report>').length).toBe(3)
  })

  test("a Claude Code subagent cannot start workers, whose reports it would never see", async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))
    await start($)
    await type($)

    // Act
    const answer = await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'p' }], agentId: 'agent-1' })

    // Assert
    expect(answer.text).toBe('Only the main conversation can use swarm-agy workers.')
    expect(seen.opened).toBe(0)
  })
})

describe('write workers', () => {
  const TREE = '/work/app/.claude/worktrees/swarm-agy-fixer'
  const FIXER = { workers: [{ name: 'fixer', prompt: 'Rename b to total.', access: 'write' }] }

  test('it works in a worktree of its own, and the report names what it changed', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'Renamed.' }))
    await start($)
    await type($)
    seen.changes[TREE] = ' M src/a.ts\n?? src/b.ts\n'

    // Act
    const answer = await call($, 'spawn', FIXER)
    await seen.clock.advance(400)

    // Assert
    expect(String(answer.result).startsWith(`fixer: started in ${TREE}`)).toBe(true)
    expect(seen.sessions[0]?.cwd).toBe(TREE)
    expect(seen.delivered[0]?.includes(`[worktree] ${TREE} on branch swarm-agy/fixer, 2 uncommitted file(s)\nsrc/a.ts\nsrc/b.ts`)).toBe(true)
  })

  test('it does not start on older code without a word', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))
    await start($)
    await type($)
    seen.changes['/work/app'] = ' M src/a.ts\n'

    // Act
    const refused = await call($, 'spawn', FIXER)
    const meant = await call($, 'spawn', { workers: [{ ...FIXER.workers[0], base: 'HEAD' }] })

    // Assert
    expect(refused.result).toBe('fixer: refused: the worker would not see 1 uncommitted file(s): src/a.ts. Pass base: "HEAD" if that does not matter')
    expect(String(meant.result).startsWith('fixer: started in ')).toBe(true)
  })

  test('stop never throws away work: changed files keep the worktree', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'Renamed.' }))
    await start($)
    await type($)
    await call($, 'spawn', FIXER)
    await seen.clock.advance(400)
    seen.changes[TREE] = ' M src/a.ts\n'
    seen.isMerged = true

    // Act
    const answer = await call($, 'stop', { to: 'fixer' })

    // Assert
    expect(String(answer.result).includes(`Kept, because the work in it is not merged: ${TREE} (swarm-agy/fixer)`)).toBe(true)
    expect(seen.git.some(command => command.startsWith('worktree remove'))).toBe(false)
  })

  test('stop keeps a branch whose commits are not in the session yet', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'Renamed.' }))
    await start($)
    await type($)
    await call($, 'spawn', FIXER)
    await seen.clock.advance(400)

    // Act
    await call($, 'stop', { to: 'fixer' })

    // Assert
    expect(seen.git.some(command => command.startsWith('worktree remove'))).toBe(false)
  })

  test('once its work is merged, stop takes the worktree and the branch away', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'Renamed.' }))
    await start($)
    await type($)
    await call($, 'spawn', FIXER)
    await seen.clock.advance(400)
    seen.isMerged = true

    // Act
    const answer = await call($, 'stop', { to: 'fixer' })

    // Assert
    expect(answer.result).toBe('stopped: fixer')
    expect(seen.git.slice(-2)).toEqual([`worktree remove ${TREE}`, 'branch -d swarm-agy/fixer'])
  })
})

describe('a worktree that is there already', () => {
  test('/swarm-agy status names it, with what is not committed in it', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))
    seen.earlier = ['/work/app/.claude/worktrees/swarm-agy-fixer']
    seen.changes['/work/app/.claude/worktrees/swarm-agy-fixer'] = ' M a.ts\n'
    await start($)

    // Act
    await type($, 'status')

    // Assert
    expect(seen.lines.at(-1)).toBe('worktree of no worker here: /work/app/.claude/worktrees/swarm-agy-fixer (swarm-agy/fixer, 1 uncommitted file(s))')
  })

  test('a new worker never takes it over, since another session may have a worker in it', async ($, on) => {
    // Arrange: clean and merged, as a worker of another session has it before its first change
    const { seen } = world(on, () => ({ text: 'ok' }))
    seen.earlier = ['/work/app/.claude/worktrees/swarm-agy-fixer']
    seen.isMerged = true
    await start($)
    await type($)

    // Act
    const answer = await call($, 'spawn', { workers: [{ name: 'fixer', prompt: 'p', access: 'write' }] })

    // Assert
    expect(answer.result).toBe(
      'fixer: refused: a worktree of that name is there already: /work/app/.claude/worktrees/swarm-agy-fixer. Take another name, or remove it with git worktree remove when nobody needs it',
    )
    expect(seen.git.some(command => command.startsWith('worktree remove'))).toBe(false)
  })

  test('no worker writes in a worktree whose symbolic links nobody could list', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))
    seen.canListLinks = false
    seen.isMerged = true
    await start($)
    await type($)

    // Act
    const answer = await call($, 'spawn', { workers: [{ name: 'fixer', prompt: 'p', access: 'write' }] })

    // Assert
    expect(answer.result).toBe('fixer: refused: its worktree could not be checked for symbolic links')
    expect(seen.opened).toBe(0)
    expect(seen.git.at(-1)).toBe('branch -d swarm-agy/fixer')
  })
})

describe('stopping in the middle of something', () => {
  test('/swarm-agy stop also stops a worker whose worktree is still being made', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))
    seen.addMs = 1_000
    seen.isMerged = true
    await start($)
    await type($)
    const spawning = call($, 'spawn', { workers: [{ name: 'fixer', prompt: 'p', access: 'write' }] })
    await seen.clock.advance(500)

    // Act
    const stopped = await type($, 'stop')
    await seen.clock.advance(2_000)
    const spawned = await spawning

    // Assert
    expect(stopped.text).toBe('Stopped 1 worker(s), dropped 0 report(s).')
    expect(spawned.result).toBe('fixer: stopped by the person before it started')
    expect(seen.opened).toBe(0)
    expect(seen.git.at(-1)).toBe('branch -d swarm-agy/fixer')
  })

  test('/swarm-agy stop drops the report of a worker whose changes git is still listing', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'Renamed.' }))
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'fixer', prompt: 'p', access: 'write' }] })
    seen.statusMs = 1_000
    await seen.clock.advance(500)

    // Act
    const stopping = type($, 'stop')
    await seen.clock.advance(5_000)
    await stopping
    await type($)
    await seen.clock.advance(1_000)

    // Assert
    expect(seen.delivered).toEqual([])
  })

  test('/swarm-agy stop drops a message that Claude Code refuses only afterwards', async ($, on) => {
    // Arrange: the person has pressed Esc, and the answer to the delivery takes a second
    const { seen, view } = world(on, () => ({ text: 'Six routes.' }))
    seen.submitMs = 1_000
    seen.stop = 'the session was stopped and nobody has sent input since'
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'p' }] })
    await seen.clock.advance(600)

    // Act
    await type($, 'stop')
    await seen.clock.advance(2_000)
    seen.stop = undefined
    await type($)
    await seen.clock.advance(2_000)

    // Assert
    expect(view()?.heldCount).toBe(0)
    expect(seen.delivered).toEqual([])
  })

  test('a message sent while git lists the changes of a worker does not start a second turn', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'Renamed.' }))
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'fixer', prompt: 'p', access: 'write' }] })
    seen.statusMs = 1_000
    await seen.clock.advance(500)

    // Act
    const answer = await call($, 'send', { to: 'fixer', text: 'and the tests' })
    const promptsMeanwhile = seen.prompts.length
    await seen.clock.advance(5_000)

    // Assert
    expect(answer.result).toBe('queued: fixer reads it after the turn it is in')
    expect(promptsMeanwhile).toBe(1)
    expect(seen.prompts.slice(1)).toEqual(['and the tests'])
  })

  test('the worktree of a worker stays while agy does not confirm that the worker has ended', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))
    seen.isMerged = true
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'fixer', prompt: 'p', access: 'write' }, { name: 'reader', prompt: 'p' }] })
    await seen.clock.advance(400)
    seen.isCloseAnswered = false

    // Act
    const stopping = call($, 'stop', { to: 'fixer' })
    await seen.clock.advance(6_000)
    const answer = await stopping

    // Assert
    expect(answer.result).toBe('stopped: fixer\nKept, because agy did not confirm that fixer has ended: /work/app/.claude/worktrees/swarm-agy-fixer (swarm-agy/fixer)')
    expect(seen.git.some(command => command.startsWith('worktree remove'))).toBe(false)
  })
})

describe('browser workers', () => {
  test('only the worker that asks for a browser gets one', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ text: 'ok' }))
    await start($)
    await type($)

    // Act
    await call($, 'spawn', { workers: [{ name: 'qa', prompt: 'Open http://localhost:3000.', browser: true }, { name: 'reader', prompt: 'Read.' }] })
    await seen.clock.advance(400)

    // Assert
    expect(seen.sessions.map(session => session.mcpServers.map(server => server.name))).toEqual([['swarm-browser'], []])
  })
})

describe('the Gemini quota', () => {
  test('a used-up limit starts no worker, and says when it resets', async ($, on) => {
    // Arrange: the first worker makes the mod read the limits
    const { seen } = world(on, () => ({ text: 'ok' }))
    seen.fiveHourLeft = 0
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'first', prompt: 'p' }] })
    await seen.clock.advance(1400)

    // Act
    const answer = await call($, 'spawn', { workers: [{ name: 'second', prompt: 'p' }] })

    // Assert
    expect(answer.text).toBe('No worker started: the Gemini 5h limit is used up; it resets at 2099-01-01T00:00:00Z.')
  })
})

describe('no agy is left behind', () => {
  test('stopping the last worker closes it', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ never: true }))
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'a', prompt: 'p' }, { name: 'b', prompt: 'p' }] })

    // Act
    await call($, 'stop', { to: 'a' })
    expect(seen.closed).toBe(0)
    await call($, 'stop', { to: 'b' })

    // Assert
    expect(seen.closed).toBe(1)
  })

  test('/clear closes it, though no new session starts', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ never: true }))
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'a', prompt: 'p' }] })

    // Act
    await $.session.end({ reason: 'clear', sessionId: 'one', resume: { id: 'one' } } as never)

    // Assert
    expect(seen.closed).toBe(1)
  })
})

describe('the rows under the prompt', () => {
  test('a running worker has a row, and the last stop takes it away', async ($, on) => {
    // Arrange
    const { seen } = world(on, () => ({ never: true }))
    on('ui.render', (inner, e) => {
      const { Text } = inner.ui.resolve(e)
      return <Text>nothing of the mod</Text>
    })
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'p' }] })
    await seen.clock.advance(400)

    // Act
    const during = await $.ui.mount(STATUS_LINE as never)
    const row = await during.find({ type: 'Text', text: /scout/ })
    await during.unmount()
    await call($, 'stop', { to: 'all' })
    const after = await $.ui.mount(STATUS_LINE as never)
    const rest = await after.find({ type: 'Text', text: /nothing of the mod/ })
    await after.unmount()

    // Assert
    expect(row?.text.startsWith(' ● scout  neon  thinking')).toBe(true)
    expect(rest?.text).toBe('nothing of the mod')
  })
})

describe("beside the person's own status line", () => {
  test('a coloured status line keeps its place, and the worker rows stand under it', async ($, on) => {
    // Arrange: Claude Code draws the coloured text itself; a mod may not draw its escape sequences
    const { seen } = world(on, () => ({ never: true }))
    on('ui.render', (engine, e) => {
      const { Text } = engine.ui.resolve(e)
      return <Text>main ✔ (drawn by Claude Code)</Text>
    })
    await start($)
    await type($)
    await call($, 'spawn', { workers: [{ name: 'scout', prompt: 'p' }] })
    await seen.clock.advance(400)

    // Act
    const drawing = await $.ui.mount({ ...STATUS_LINE, props: { ...STATUS_LINE.props, text: '\u001b[32mmain ✔\u001b[0m' } } as never)
    const ownLine = await drawing.find({ type: 'Text', text: /drawn by Claude Code/ })
    const workerLine = await drawing.find({ type: 'Text', text: /scout/ })
    await drawing.unmount()

    // Assert
    expect(ownLine?.text).toBe('main ✔ (drawn by Claude Code)')
    expect(workerLine?.text.startsWith(' ● scout  neon')).toBe(true)
  })
})

describe('a reload of the mod', () => {
  test('Claude hears that its workers are gone, instead of waiting for them', async ($, on) => {
    // Arrange: what the copy before the reload left in the session
    const { seen, state } = world(on, () => ({ text: 'ok' }))
    state.set('view', { isOn: true, heldCount: 0, now: 0, workers: [{ name: 'scout', model: 'gemini-4-neon', state: 'running', detail: 'ls', startedAt: 0, seconds: 0, tokens: 0 }] })

    // Act
    await start($)
    await seen.clock.advance(400)

    // Assert
    expect(seen.tools).toEqual(['spawn', 'send', 'stop'])
    expect(seen.delivered.length).toBe(1)
    expect(seen.delivered[0]?.includes('worker="scout"')).toBe(true)
    expect(seen.delivered[0]?.includes('was reloaded, which ended this worker')).toBe(true)
  })
})
