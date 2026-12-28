import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// the test kit runs on a runtime with timers; Claude Code's types leave them out, as a mod has none of its own
declare function setTimeout(callback: () => void, ms: number): unknown

const PLUGIN = 'syntax-highlight'
const CLAUDE_CODE_DRAWS = 'claude code draws this row'
// How Claude Code 2.1.335 rejects `$.process.run`: when the program cannot start, and when it outruns its timeout. A child
// ended by a signal does not reject: it resolves with exit code 1 and nothing on stderr
const NODE_MISSING = '$.process.run(node) failed to start: ENOENT: Executable not found in $PATH: "node"'
const WORKER_TIMEOUT = '$.process.run(node) aborted: still running after 8000ms'
const NODE_NOT_PERMITTED = "$.process.run(node) failed to start: EACCES: permission denied, posix_spawn '/usr/local/bin/node'"
const NO_PROCESS_FREE = '$.process.run(node) failed to start: EAGAIN: resource temporarily unavailable'
const NOT_ALLOWED = '$.process.run(node) failed to start: EPERM: operation not permitted, posix_spawn \'/usr/local/bin/node\''
// a code the mod does not know, with text after it that is no business of a toast
const ODD_CODE = '$.process.run(node) failed to start: ESECRET9: /Users/someone/private-folder/node'
// How long a drawn row waits for its colours: a `$.clock.sleep` too, but no pause before a retry
const ROW_WAIT_MS = 1500

/** What a stand-in colouring worker does for one attempt at one payload. */
type Verdict = 'colours' | 'is killed' | 'times out' | 'crashes' | 'prints garbage' | 'cannot start' | 'cannot start, no permission' | 'cannot start, no process free' | 'cannot start, not allowed' | 'cannot start, odd code' | 'prints no lines' | 'prints lines that are not runs' | 'prints an empty list of lines' | 'prints the lines of another text' | 'prints more than the engine returns' | 'hangs until released'

/** What the engine stand-in saw: each text the worker was asked to colour, the pauses before a retry asked, the toasts shown and the debug log lines. */
type Seen = { runs: string[]; started: Array<{ script: string | undefined; cwd: string | undefined }>; waits: number[]; toasts: string[]; logs: string[]; releasePause: () => void; releaseWorkers: (count?: number) => void }

/** How the pause before a retry (`$.clock.sleep`) ends: at once, in a refusal, only when the test lets it, or so for the first pause asked and at once for the rest. */
type Pause = 'ends at once' | 'is refused' | 'is held' | 'is held for the first only'

/**
 * Stands in for Claude Code beneath the mod: draws any row it is asked for as one Text, and answers the colouring worker
 * (tokenize.mjs) as the test says for each attempt at a text, painting every line red when it works. A drawn row's wait
 * for its colours passes at once, as time would end it, and is not one of the pauses it counts or holds.
 *
 * @param on - The test's `on`, whose hooks sit beneath every plugin.
 * @param verdictFor - What the worker does, given the text it was asked to colour and which attempt at that text this is.
 * @param pause - How the pause before a retry ends.
 * @param toastsAreRefused - Whether a hook beneath the mod refuses every toast (it is still seen).
 * @returns what the stand-in saw, filled in as the test runs
 * @example
 * const seen = standInForWorker(on, (_, attempt) => (attempt === 1 ? 'is killed' : 'colours'))
 * // after a command row is drawn: seen.runs → ['ls', 'ls']
 */
const standInForWorker = (on: On, verdictFor: (text: string, attempt: number) => Verdict, pause: Pause = 'ends at once', toastsAreRefused = false): Seen => {
  const held: Array<() => void> = []
  const heldWorkers: Array<() => void> = []
  const seen: Seen = {
    runs: [],
    started: [],
    waits: [],
    toasts: [],
    logs: [],
    releasePause: () => held.splice(0).forEach(release => release()),
    releaseWorkers: count => heldWorkers.splice(0, count).forEach(release => release()),
  }
  const attempts = new Map<string, number>()
  let pausesAsked = 0
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>{CLAUDE_CODE_DRAWS}</Text>
  })
  on('process.run', (_, e) => {
    const asked = JSON.parse(String(e.init?.stdin ?? '{}')) as Record<string, unknown>
    const text = String(asked.output ?? asked.code ?? asked.command ?? '')
    const attempt = (attempts.get(text) ?? 0) + 1
    attempts.set(text, attempt)
    seen.runs.push(text)
    seen.started.push({ script: e.argv[1], cwd: e.init?.cwd })
    const done = (exitCode: number, stdout: string, stderr: string) => ({ value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } })
    switch (verdictFor(text, attempt)) {
      case 'cannot start':
        return { deny: NODE_MISSING }
      case 'cannot start, no permission':
        return { deny: NODE_NOT_PERMITTED }
      case 'cannot start, no process free':
        return { deny: NO_PROCESS_FREE }
      case 'cannot start, not allowed':
        return { deny: NOT_ALLOWED }
      case 'cannot start, odd code':
        return { deny: ODD_CODE }
      case 'prints lines that are not runs':
        return done(0, '{"lines":[null]}', '')
      case 'prints an empty list of lines':
        return done(0, '{"lines":[]}', '')
      case 'prints the lines of another text':
        return done(0, JSON.stringify({ lines: [[{ t: 'another text', fg: '#ff0000', b: false, i: false, u: false }]] }), '')
      case 'hangs until released':
        return new Promise<ReturnType<typeof done>>(resolve => heldWorkers.push(() => resolve(done(1, '', ''))))
      case 'prints no lines':
        return done(0, '{}', '')
      case 'prints more than the engine returns':
        return { value: { exitCode: 0, stdout: '{"lines":[[{"t":"ec', stderr: '', isStdoutTruncated: true, isStderrTruncated: false } }
      case 'times out':
        return { deny: WORKER_TIMEOUT }
      case 'is killed':
        return done(1, '', '')
      case 'crashes':
        return done(1, '', 'SyntaxError: boom')
      case 'prints garbage':
        return done(0, 'this is not JSON', '')
      case 'colours': {
        const lines = text.split('\n').map(t => (t === '' ? [] : [{ t, fg: '#ff0000', b: false, i: false, u: false }]))

        return done(0, JSON.stringify({ editor: 'test', theme: 'test', lines }), '')
      }
    }
  })
  on('clock.sleep', (_, e) => {
    // a row's wait for its colours is no pause before a retry: it passes at once, uncounted
    if (e.ms === ROW_WAIT_MS) return { value: undefined }
    seen.waits.push(e.ms)
    pausesAsked++
    if (pause === 'is refused') return { deny: 'the pause was refused' }
    if (pause === 'is held' || (pause === 'is held for the first only' && pausesAsked === 1)) return new Promise<{ value: undefined }>(resolve => held.push(() => resolve({ value: undefined })))

    return { value: undefined }
  })
  on('ui.log', (_, e, next) => {
    seen.logs.push(e.text)

    return next(e)
  })
  on('ui.toast', (_, e, next) => {
    seen.toasts.push(e.text)
    if (toastsAreRefused) return { deny: 'toasts are refused here' }

    return next(e)
  })

  return seen
}

/** The Bash call's own row. */
const commandRow = (id: string, command: string) =>
  ({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolUse',
    requestId: id,
    props: { tool_use_id: id, tool: 'Bash', input: { command }, isRunning: false, isErrored: false, isInterrupted: false, isExpanded: true },
  }) as const

/** The Bash call's Output block. */
const outputBlock = (id: string, output: Record<string, unknown>) =>
  ({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolResult',
    requestId: id,
    props: { tool_use_id: id, tool: 'Bash', output, isErrored: false, isExpanded: true },
  }) as const

/** The texts of every Text a mounted row drew. */
const textsOf = async (row: { findAll: (query: { type: 'Text' }) => Promise<Array<{ text: string }>> }) => (await row.findAll({ type: 'Text' })).map(t => t.text)

test('a worker killed once is run again after a pause, and the command row comes back coloured with no notice', async ($, on) => {
  // Arrange: the first run of this command's worker is killed (exit code 1, nothing on stderr), the second works
  const seen = standInForWorker(on, (_, attempt) => (attempt === 1 ? 'is killed' : 'colours'))

  // Act
  const row = await $.ui.mount(commandRow('worker-1', 'echo killed once'))
  await row.redraw()

  // Assert
  expect(seen.runs).toEqual(['echo killed once', 'echo killed once'])
  expect(seen.waits).toEqual([1000])
  const texts = await textsOf(row)
  expect(texts).toContain('echo killed once')
  expect(texts).not.toContain(CLAUDE_CODE_DRAWS)
  expect(seen.toasts).toEqual([])
  await row.unmount()
})

test('an Output block whose worker timed out once is coloured after the retry', async ($, on) => {
  // Arrange: the command's worker works at once; the block's overruns its 8 s limit the first time
  const seen = standInForWorker(on, (text, attempt) => (text === '# Retried notes' && attempt === 1 ? 'times out' : 'colours'))
  const row = await $.ui.mount(commandRow('worker-2', 'cat retried-notes.md'))

  // Act
  const block = await $.ui.mount(outputBlock('worker-2', { stdout: '# Retried notes\n', stderr: '', interrupted: false, isImage: false }))
  await block.redraw()

  // Assert
  expect(seen.runs.filter(text => text === '# Retried notes')).toHaveLength(2)
  const texts = await textsOf(block)
  expect(texts).toContain('# Retried notes')
  expect(texts).not.toContain(CLAUDE_CODE_DRAWS)
  expect(seen.toasts).toEqual([])
  await block.unmount()
  await row.unmount()
})

test('a worker that printed text that is not JSON is run again like any failed worker', async ($, on) => {
  // Arrange
  const seen = standInForWorker(on, (_, attempt) => (attempt === 1 ? 'prints garbage' : 'colours'))

  // Act
  const row = await $.ui.mount(commandRow('worker-3', 'echo garbled once'))
  await row.redraw()

  // Assert
  expect(seen.runs).toEqual(['echo garbled once', 'echo garbled once'])
  expect(await textsOf(row)).toContain('echo garbled once')
  await row.unmount()
})

test('a worker that fails again on its retry leaves the row to Claude Code and is not run a third time, however often the row is drawn', async ($, on) => {
  // Arrange: every run of this command's worker overruns its limit
  const seen = standInForWorker(on, () => 'times out')
  const row = await $.ui.mount(commandRow('worker-4', 'echo always slow'))
  await row.redraw()

  // Act: the row is drawn again, as a resize or a scroll back draws it
  await row.redraw()
  await row.redraw()

  // Assert: two runs, the first and its one retry; the failure stays cached and the row stays Claude Code's
  expect(seen.runs).toEqual(['echo always slow', 'echo always slow'])
  expect(await textsOf(row)).toEqual([CLAUDE_CODE_DRAWS])
  await row.unmount()
})

test('one command whose worker times out twice raises no toast', async ($, on) => {
  // Arrange: a single payload fails, as one killed worker does on a busy machine
  const seen = standInForWorker(on, text => (text === 'echo one slow command' ? 'times out' : 'colours'))

  // Act
  const slow = await $.ui.mount(commandRow('worker-5', 'echo one slow command'))
  await slow.redraw()
  const fine = await $.ui.mount(commandRow('worker-6', 'echo another command'))
  await fine.redraw()

  // Assert
  expect(await textsOf(slow)).toEqual([CLAUDE_CODE_DRAWS])
  expect(await textsOf(fine)).toContain('echo another command')
  expect(seen.toasts).toEqual([])
  await slow.unmount()
  await fine.unmount()
})

test('with node missing from the PATH the user gets one toast saying so, and the worker is not retried', async ($, on) => {
  // Arrange: the engine cannot start node
  const seen = standInForWorker(on, () => 'cannot start')

  // Act: three commands are drawn
  const rows = []
  for (const [n, command] of ['echo no node 1', 'echo no node 2', 'echo no node 3'].entries()) {
    const row = await $.ui.mount(commandRow(`worker-7-${n}`, command))
    await row.redraw()
    rows.push(row)
  }

  // Assert: one toast, naming the program, the cause and the way out; each command was tried once, with no pause
  expect(seen.toasts).toEqual([
    'cannot start node (ENOENT), so commands and their output stay uncoloured. Put node on your PATH, then restart Claude Code.',
  ])
  expect(seen.runs).toEqual(['echo no node 1', 'echo no node 2', 'echo no node 3'])
  expect(seen.waits).toEqual([])
  expect(await textsOf(rows[0]!)).toEqual([CLAUDE_CODE_DRAWS])
  for (const row of rows) await row.unmount()
})

test('three commands in a row whose worker fails twice raise one toast with a fixed reason, never what the worker printed, and later commands are not retried', async ($, on) => {
  // Arrange: every run of every worker crashes
  const seen = standInForWorker(on, () => 'crashes')
  const drawn = async (n: number) => {
    const row = await $.ui.mount(commandRow(`worker-8-${n}`, `echo crashing ${n}`))
    await row.redraw()
    await row.unmount()
  }

  // Act and Assert: two failed commands are no notice
  await drawn(1)
  await drawn(2)
  expect(seen.toasts).toEqual([])

  // the third raises it, naming how many failed and what the worker said
  await drawn(3)
  expect(seen.toasts).toEqual([
    'the colouring worker failed 3 times in a row (exit code 1), so commands and their output may stay uncoloured.',
  ])

  // a fourth is tried once, with no retry while the failures last, and raises no second toast
  const runsBefore = seen.runs.length
  await drawn(4)
  expect(seen.runs.slice(runsBefore)).toEqual(['echo crashing 4'])
  expect(seen.toasts).toHaveLength(1)
})

test('three commands in a row whose worker times out twice raise a toast that names the timeout', async ($, on) => {
  // Arrange: every run of every worker outruns its limit
  const seen = standInForWorker(on, () => 'times out')

  // Act
  for (const n of [1, 2, 3]) {
    const row = await $.ui.mount(commandRow(`worker-10-${n}`, `echo overrunning ${n}`))
    await row.redraw()
    await row.unmount()
  }

  // Assert
  expect(seen.toasts).toEqual(['the colouring worker failed 3 times in a row (timed out), so commands and their output may stay uncoloured.'])
})

test('a start that fails for want of a free process is run again and says nothing about node or the PATH', async ($, on) => {
  // Arrange: the engine cannot start node the first time (EAGAIN), and can the second
  const seen = standInForWorker(on, (_, attempt) => (attempt === 1 ? 'cannot start, no process free' : 'colours'))

  // Act
  const row = await $.ui.mount(commandRow('worker-11', 'echo no process free'))
  await row.redraw()

  // Assert
  expect(seen.runs).toEqual(['echo no process free', 'echo no process free'])
  expect(await textsOf(row)).toContain('echo no process free')
  expect(seen.toasts).toEqual([])
  await row.unmount()
})

test('a node that is not permitted to run is told like a node that is missing, once, and is not retried', async ($, on) => {
  // Arrange
  const seen = standInForWorker(on, () => 'cannot start, no permission')

  // Act
  const row = await $.ui.mount(commandRow('worker-12', 'echo no permission'))
  await row.redraw()

  // Assert
  expect(seen.runs).toEqual(['echo no permission'])
  expect(seen.toasts).toEqual(['cannot start node (EACCES), so commands and their output stay uncoloured. Put node on your PATH, then restart Claude Code.'])
  await row.unmount()
})

test('output the engine cut, or JSON with no lines, leaves the block to Claude Code with no retry and no toast however many blocks do it', async ($, on) => {
  // Arrange: four commands whose worker prints more than the engine hands back, then one whose worker prints {}
  const seen = standInForWorker(on, text => (text === 'echo prints no lines' ? 'prints no lines' : 'prints more than the engine returns'))

  // Act
  const drawn = []
  for (const [n, command] of ['echo too big 1', 'echo too big 2', 'echo too big 3', 'echo too big 4', 'echo prints no lines'].entries()) {
    const row = await $.ui.mount(commandRow(`worker-13-${n}`, command))
    await row.redraw()
    await row.redraw()
    drawn.push(row)
  }

  // Assert: each ran once, the rows are Claude Code's, nothing was retried, and a run of such blocks is no notice
  expect(seen.runs).toEqual(['echo too big 1', 'echo too big 2', 'echo too big 3', 'echo too big 4', 'echo prints no lines'])
  expect(seen.waits).toEqual([])
  expect(seen.toasts).toEqual([])
  // and each was settled as a failure, in the debug log, not left waiting for colours that will never come
  expect(seen.logs.filter(line => line.includes('the worker printed more than the engine hands back'))).toHaveLength(4)
  expect(seen.logs.filter(line => line.includes('the worker printed JSON that is not the coloured lines of its text'))).toHaveLength(1)
  for (const row of drawn) expect(await textsOf(row)).toEqual([CLAUDE_CODE_DRAWS])
  for (const row of drawn) await row.unmount()
})

test('lines that are not lists of runs leave a command row and an Output block to Claude Code, settled at once with no retry', async ($, on) => {
  // Arrange: the worker prints {"lines":[null]} for both
  const seen = standInForWorker(on, () => 'prints lines that are not runs')
  const row = await $.ui.mount(commandRow('worker-20', 'cat odd-lines.md'))
  await row.redraw()

  // Act: the call's Output block is drawn, and drawn again
  const block = await $.ui.mount(outputBlock('worker-20', { stdout: '# Odd lines\n', stderr: '', interrupted: false, isImage: false }))
  await block.redraw()
  await block.redraw()

  // Assert: one run each, no retry, no toast, both drawn by Claude Code, and the block is not left waiting for colours
  expect(seen.runs).toEqual(['cat odd-lines.md', '# Odd lines'])
  expect(seen.waits).toEqual([])
  expect(seen.toasts).toEqual([])
  // each was settled as a failure and logged, not left waiting for colours that will never come
  expect(seen.logs.filter(line => line.includes('the worker printed JSON that is not the coloured lines of its text'))).toHaveLength(2)
  expect(await textsOf(row)).toEqual([CLAUDE_CODE_DRAWS])
  expect(await textsOf(block)).toEqual([CLAUDE_CODE_DRAWS])
  await block.unmount()
  await row.unmount()
})

test('a worker that prints no lines, or the lines of another text, for a command leaves the row to Claude Code instead of drawing nothing or the wrong text', async ($, on) => {
  // Arrange: the worker answers one command with an empty list of lines and another with the lines of some other text
  const seen = standInForWorker(on, text => (text === 'echo empty list' ? 'prints an empty list of lines' : 'prints the lines of another text'))

  // Act
  const empty = await $.ui.mount(commandRow('worker-24-1', 'echo empty list'))
  await empty.redraw()
  await empty.redraw()
  const another = await $.ui.mount(commandRow('worker-24-2', 'echo another text'))
  await another.redraw()
  await another.redraw()

  // Assert: each ran once with no retry, was settled as a failure, and is Claude Code's
  expect(seen.runs).toEqual(['echo empty list', 'echo another text'])
  expect(seen.waits).toEqual([])
  expect(seen.logs.filter(line => line.includes('not the coloured lines of its text'))).toHaveLength(2)
  expect(await textsOf(empty)).toEqual([CLAUDE_CODE_DRAWS])
  expect(await textsOf(another)).toEqual([CLAUDE_CODE_DRAWS])
  await empty.unmount()
  await another.unmount()
})

test('the worker runs in the mod\'s own folder, not the session\'s, which may be gone', async ($, on) => {
  // Arrange
  const seen = standInForWorker(on, () => 'colours')

  // Act
  const row = await $.ui.mount(commandRow('worker-25', 'echo where it runs'))
  await row.redraw()

  // Assert: the folder the engine runs it in is the one the script is in
  expect(seen.started).toHaveLength(1)
  expect(seen.started[0]?.cwd).toBeDefined()
  expect(`${seen.started[0]?.cwd}/tokenize.mjs`).toBe(seen.started[0]?.script)
  await row.unmount()
})

test('a start refused for a reason that no retry changes is told once with its code, and is not retried', async ($, on) => {
  // Arrange: node cannot be started: the engine says EPERM
  const seen = standInForWorker(on, () => 'cannot start, not allowed')

  // Act
  const row = await $.ui.mount(commandRow('worker-21', 'echo not allowed'))
  await row.redraw()

  // Assert
  expect(seen.runs).toEqual(['echo not allowed'])
  expect(seen.toasts).toEqual(['cannot start node (EPERM), so commands and their output stay uncoloured. Put node on your PATH, then restart Claude Code.'])
  await row.unmount()
})

test('a start refused with a code the mod does not know is tried again, and a toast after three says nothing the engine wrote', async ($, on) => {
  // Arrange: every start fails with a made-up code and a path after it
  const seen = standInForWorker(on, () => 'cannot start, odd code')

  // Act
  for (const n of [1, 2, 3]) {
    const row = await $.ui.mount(commandRow(`worker-22-${n}`, `echo odd code ${n}`))
    await row.redraw()
    await row.unmount()
  }

  // Assert: each was tried twice, and the notice has a fixed reason: no code, no path
  expect(seen.runs).toHaveLength(6)
  expect(seen.toasts).toEqual(['the colouring worker failed 3 times in a row (could not start), so commands and their output may stay uncoloured.'])
})

test('a retry that waits for a worker slot starts no worker when the failures become lasting while it waits', async ($, on) => {
  // Arrange: four commands hold every slot with a worker that hangs on its first run, a command's first run is killed and its
  // pause is held, and three commands whose node cannot start queue for a slot
  const seen = standInForWorker(
    on,
    (text, attempt) => (text.startsWith('echo holding') && attempt === 1 ? 'hangs until released' : text.startsWith('echo failing') ? 'cannot start' : 'is killed'),
    'is held for the first only',
  )
  const retrying = await $.ui.mount(commandRow('worker-23-0', 'echo retrying'))
  await retrying.redraw()
  const others = []
  for (const n of [1, 2, 3, 4]) {
    const row = await $.ui.mount(commandRow(`worker-23-h${n}`, `echo holding ${n}`))
    await row.redraw()
    others.push(row)
  }
  // the pause ends: the retry now waits for a slot behind the four, and the three queue after it
  seen.releasePause()
  await retrying.redraw()
  for (const n of [1, 2, 3]) {
    const row = await $.ui.mount(commandRow(`worker-23-f${n}`, `echo failing ${n}`))
    await row.redraw()
    others.push(row)
  }

  // Act: one slot is given back; the three that queued after the retry take it in turn and fail, so the failures are lasting
  // by the time the retry's turn comes
  seen.releaseWorkers(1)
  await new Promise(resolve => setTimeout(() => resolve(undefined), 300))

  // Assert: the retry started no worker
  expect(seen.runs.filter(text => text.startsWith('echo failing'))).toHaveLength(3)
  expect(seen.runs.filter(text => text === 'echo retrying')).toEqual(['echo retrying'])
  seen.releaseWorkers()
  await retrying.unmount()
  for (const row of others) await row.unmount()
})

test('a pause before a retry that is refused does not stop the retry', async ($, on) => {
  // Arrange: the first run is killed and the pause is refused
  const seen = standInForWorker(on, (_, attempt) => (attempt === 1 ? 'is killed' : 'colours'), 'is refused')

  // Act
  const row = await $.ui.mount(commandRow('worker-14', 'echo refused pause'))
  await row.redraw()

  // Assert
  expect(seen.runs).toEqual(['echo refused pause', 'echo refused pause'])
  expect(await textsOf(row)).toContain('echo refused pause')
  await row.unmount()
})

test('drawing a row again while its worker waits to be retried starts no worker', async ($, on) => {
  // Arrange: the first run is killed, and the pause before the retry is held
  const seen = standInForWorker(on, (_, attempt) => (attempt === 1 ? 'is killed' : 'colours'), 'is held')
  const row = await $.ui.mount(commandRow('worker-15', 'echo drawn during the pause'))
  await row.redraw()

  // Act: the row is drawn again in the pause, as a resize draws it; then the pause ends
  await row.redraw()
  const runsInThePause = [...seen.runs]
  seen.releasePause()
  await row.redraw()

  // Assert: the pause held a single run; its retry came after, and the row is coloured
  expect(runsInThePause).toEqual(['echo drawn during the pause'])
  expect(seen.runs).toEqual(['echo drawn during the pause', 'echo drawn during the pause'])
  expect(await textsOf(row)).toContain('echo drawn during the pause')
  await row.unmount()
})

test('a retry waiting when the failures become lasting starts no worker', async ($, on) => {
  // Arrange: every worker run is killed; the first retry's pause is held, the pauses of the next three commands end at once
  const seen = standInForWorker(on, () => 'is killed', 'is held for the first only')
  const waiting = await $.ui.mount(commandRow('worker-17-0', 'echo waiting'))
  await waiting.redraw()
  for (const n of [1, 2, 3]) {
    const row = await $.ui.mount(commandRow(`worker-17-${n}`, `echo failing ${n}`))
    await row.redraw()
    await row.unmount()
  }
  expect(seen.toasts).toHaveLength(1)

  // Act: the pause of the first command ends, after three others failed twice each
  seen.releasePause()
  await waiting.redraw()

  // Assert: it was run once and not again
  expect(seen.runs.filter(text => text === 'echo waiting')).toEqual(['echo waiting'])
  await waiting.unmount()
})

test('a toast another mod refuses does not stop a failed row from settling, and the next failure is not retried', async ($, on) => {
  // Arrange: node is missing, and a hook beneath the mod refuses every toast
  const seen = standInForWorker(on, () => 'cannot start', 'ends at once', true)

  // Act
  const first = await $.ui.mount(commandRow('worker-18-1', 'echo refused toast'))
  await first.redraw()
  await first.redraw()
  const second = await $.ui.mount(commandRow('worker-18-2', 'echo after the refused toast'))
  await second.redraw()

  // Assert: each row was run once, left to Claude Code, and drawn again without a new run; the mod raised no error of its own
  expect(seen.runs).toEqual(['echo refused toast', 'echo after the refused toast'])
  expect(await textsOf(first)).toEqual([CLAUDE_CODE_DRAWS])
  expect(await textsOf(second)).toEqual([CLAUDE_CODE_DRAWS])
  await first.unmount()
  await second.unmount()
})

test('each failed attempt is written to the debug log, and the second is marked as such', async ($, on) => {
  // Arrange: both attempts crash
  const seen = standInForWorker(on, () => 'crashes')

  // Act
  const row = await $.ui.mount(commandRow('worker-16', 'echo logged failures'))
  await row.redraw()

  // Assert
  expect(seen.logs).toEqual(['syntax-highlight: Error: SyntaxError: boom', 'syntax-highlight: Error: SyntaxError: boom (second attempt)'])
  await row.unmount()
})

test('a worker that works, even on its retry, ends the run of failures before it reaches three', async ($, on) => {
  // Arrange: two commands whose worker always crashes, one whose worker is killed once and then works, then two more that crash
  const seen = standInForWorker(on, (text, attempt) => (text.startsWith('echo recovering') && attempt === 1 ? 'is killed' : text.startsWith('echo recovering') ? 'colours' : 'crashes'))
  const drawn = async (id: string, command: string) => {
    const row = await $.ui.mount(commandRow(id, command))
    await row.redraw()
    await row.unmount()
  }

  // Act
  await drawn('worker-9-1', 'echo crashing before 1')
  await drawn('worker-9-2', 'echo crashing before 2')
  await drawn('worker-9-3', 'echo recovering')
  await drawn('worker-9-4', 'echo crashing after 1')
  await drawn('worker-9-5', 'echo crashing after 2')

  // Assert: two and two failures with a success between them are not three in a row
  expect(seen.toasts).toEqual([])
})
