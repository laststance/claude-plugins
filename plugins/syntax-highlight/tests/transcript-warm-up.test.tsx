import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, SessionMessage } from 'claude-code'

// the test kit runs on a runtime with timers; Claude Code's types leave them out, as a mod has none of its own
declare function setTimeout(callback: () => void, ms: number): unknown

const PLUGIN = 'syntax-highlight'
const CLAUDE_CODE_DRAWS = 'claude code draws this row'
const MAIN_SCREEN = { columns: 80, rows: 24, isFullscreen: false }

/** One Bash call of a stored conversation, as `$.session.messages` reports it. */
type StoredCall = { id: string; command: string; stdout: string; isError?: true; record?: Record<string, unknown> }

/** What a read of the conversation is answered with: its rows, a refusal as a value, or the hook's own refusal. */
type ReadAnswer = { value: SessionMessage[] | { deny: string } } | { deny: string } | Promise<never>

/**
 * What the engine stand-in saw: each result Claude Code was asked to draw, each text the worker was asked to colour, each
 * read of the conversation, and how many colourings have finished (each ends by asking for a redraw).
 */
type Seen = { drawnByClaudeCode: Record<string, unknown>[]; workerTexts: string[]; workerAsked: Record<string, unknown>[]; reads: unknown[]; colouringsFinished: number }

/**
 * A conversation's rows for a list of Bash calls: each call is the assistant's tool use, carrying the result the
 * transcript stored for it, then the user's tool result.
 *
 * @param calls - The calls, oldest first.
 * @returns the rows, oldest first, as `$.session.messages` returns them
 */
const conversationOf = (calls: StoredCall[]): SessionMessage[] =>
  calls.flatMap(call => [
    {
      role: 'assistant' as const,
      text: '',
      toolUses: [
        {
          tool_use_id: call.id,
          tool: 'Bash',
          input: { command: call.command },
          result: call.record ?? { stdout: call.stdout, stderr: '', interrupted: false, isImage: false, noOutputExpected: false },
          text: call.stdout,
          ...(call.isError === true ? { isError: true as const } : {}),
        },
      ],
    },
    { role: 'user' as const, text: '', toolUses: [], toolResults: [{ tool_use_id: call.id, text: call.stdout, isError: call.isError === true }] },
  ])

/**
 * Stands in for Claude Code beneath the mod: draws any row it is asked for as one Text, answers the colouring worker
 * (tokenize.mjs) with every line red, answers each read of the conversation as the test says, and answers the events the
 * plugin passes on at session start.
 *
 * @param on - The test's `on`, whose hooks sit beneath every plugin.
 * @param answerRead - What a read of the conversation (`$.session.messages(args)`) is answered with.
 * @param isWorkerStuck - Whether the worker never answers.
 * @returns what the stand-in saw, filled in as the test runs
 */
const standInForClaudeCode = (on: On, answerRead: (args: { id?: string; last?: number }) => ReadAnswer, isWorkerStuck = false): Seen => {
  const seen: Seen = { drawnByClaudeCode: [], workerTexts: [], workerAsked: [], reads: [], colouringsFinished: 0 }
  on('ui.render', ($, e) => {
    if (e.component === 'ToolResult') seen.drawnByClaudeCode.push(e.props.output as Record<string, unknown>)
    const { Text } = $.ui.resolve(e)

    return <Text>{CLAUDE_CODE_DRAWS}</Text>
  })
  on('process.run', (_, e) => {
    const asked = JSON.parse(String(e.init?.stdin ?? '{}')) as Record<string, unknown>
    const text = String(asked.output ?? asked.code ?? asked.command ?? '')
    seen.workerTexts.push(text)
    seen.workerAsked.push(asked)
    if (isWorkerStuck) return new Promise<never>(() => {})
    const lines = text.split('\n').map(t => (t === '' ? [] : [{ t, fg: '#ff0000', b: false, i: false, u: false }]))

    return { value: { exitCode: 0, stdout: JSON.stringify({ editor: 'test', theme: 'test', lines }), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('session.messages', (_, e) => {
    seen.reads.push(e)

    return answerRead(e)
  })
  on('ui.invalidate', (_, e, next) => {
    seen.colouringsFinished++

    return next(e)
  })
  on('tool.register', (_, e) => ({ value: { tool: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  return seen
}

/**
 * Waits until the colourings the session start began have finished: the session start does not hold itself up for them.
 *
 * @param seen - What the stand-in saw.
 * @param count - How many colourings (a command or an Output block each) the test expects.
 * @throws when they have not finished after a second
 */
const untilColoured = async (seen: Seen, count: number) => {
  for (let tries = 0; seen.colouringsFinished < count; tries++) {
    if (tries > 200) throw new Error(`only ${seen.colouringsFinished} of ${count} colourings finished`)
    await new Promise(resolve => setTimeout(() => resolve(undefined), 5))
  }
}

/** The Bash call's own row. */
const commandRow = (id: string, command: string) =>
  ({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolUse',
    requestId: id,
    viewport: MAIN_SCREEN,
    props: { tool_use_id: id, tool: 'Bash', input: { command }, isRunning: false, isErrored: false, isInterrupted: false, isExpanded: true },
  }) as const

/** The Bash call's Output block. */
const outputBlock = (id: string, stdout: string, isExpanded = true, viewport: { columns: number; rows: number; isFullscreen: boolean } = MAIN_SCREEN) =>
  ({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolResult',
    requestId: id,
    viewport,
    props: { tool_use_id: id, tool: 'Bash', output: { stdout, stderr: '', interrupted: false, isImage: false, noOutputExpected: false }, isErrored: false, isExpanded },
  }) as const

/** A run of Bash calls as Claude Code asks a ToolGroup hook to draw it, expanded as ctrl+o and verbose draw it. */
const expandedGroup = (requestId: string, ids: string[], isExpanded = true) =>
  ({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolGroup',
    requestId,
    viewport: MAIN_SCREEN,
    props: {
      calls: ids.map(id => ({ tool_use_id: id, tool: 'Bash', input: { command: 'cat notes.md' }, isRunning: false, isErrored: false, isInterrupted: false })),
      isActive: false,
      isExpanded,
    },
  }) as const

/** A Bash call's row as a group's row is drawn: expanded, with its result in `output`. */
const groupedRow = (id: string, command: string, stdout: string) =>
  ({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolUse',
    requestId: id,
    viewport: MAIN_SCREEN,
    props: {
      tool_use_id: id,
      tool: 'Bash',
      input: { command },
      isRunning: false,
      isErrored: false,
      isInterrupted: false,
      isExpanded: true,
      output: { stdout, stderr: '', interrupted: false, isImage: false, noOutputExpected: false },
    },
  }) as const

/** A Markdown list of `count` items, one a line. */
const listOf = (count: number) => `${Array.from({ length: count }, (_, n) => `- item ${n}`).join('\n')}\n`

/** The start of a session, as the engine raises it once a conversation is loaded. */
const startSession = ($: Engine, isInteractive = true) => $.session.start({ cwd: '/Users/me/project', surface: 'terminal', isInteractive })

test('an expanded block taller than the main screen stays as Claude Code drew it in a resumed session, even when the session start had its colours ready', async ($, on) => {
  // Arrange: the resumed conversation holds a 40-line `cat`, and the session start has coloured it before anything asks for it
  const stdout = listOf(40)
  const rows = conversationOf([{ id: 'resumed-1', command: 'cat resumed-list.md', stdout }])
  const seen = standInForClaudeCode(on, () => ({ value: rows }))
  await startSession($)
  await untilColoured(seen, 2)

  // Act: the result is drawn expanded, taller than 24 rows. Claude Code drew it before this mod was loaded, so rows of that
  // drawing may have scrolled off the main screen, and a coloured drawing now would double them
  const block = await $.ui.mount(outputBlock('resumed-1', stdout))

  // Assert: the block is Claude Code's, given the result as it was
  expect((await block.findAll({ type: 'Text' })).map(t => t.text)).toEqual([CLAUDE_CODE_DRAWS])
  expect(seen.drawnByClaudeCode.at(-1)?.stdout).toBe(stdout)
  await block.unmount()
})

test('an expanded block that fits the main screen is coloured on its first draw in a resumed session when the session start had its colours ready', async ($, on) => {
  // Arrange: a 5-line `cat`, coloured by the session start
  const stdout = listOf(5)
  const rows = conversationOf([{ id: 'resumed-short', command: 'cat resumed-short.md', stdout }])
  const seen = standInForClaudeCode(on, () => ({ value: rows }))
  await startSession($)
  await untilColoured(seen, 2)

  // Act
  const block = await $.ui.mount(outputBlock('resumed-short', stdout))

  // Assert: the mod's coloured block, and Claude Code never drew a plain one first
  const texts = (await block.findAll({ type: 'Text' })).map(t => t.text)
  expect(texts).toContain('- item 0')
  expect(texts).not.toContain(CLAUDE_CODE_DRAWS)
  expect(seen.drawnByClaudeCode).toEqual([])
  await block.unmount()
})

test('the command row of a resumed call is coloured on its first draw, with no worker started when it is drawn', async ($, on) => {
  // Arrange
  const rows = conversationOf([{ id: 'resumed-2', command: 'echo resumed command', stdout: 'resumed command\n' }])
  const seen = standInForClaudeCode(on, () => ({ value: rows }))
  await startSession($)
  // only the command has anything to colour: what an `echo` prints is plain text
  await untilColoured(seen, 1)
  const workersAtStart = seen.workerTexts.length

  // Act
  const row = await $.ui.mount(commandRow('resumed-2', 'echo resumed command'))

  // Assert
  const texts = (await row.findAll({ type: 'Text' })).map(t => t.text)
  expect(texts).toContain('echo resumed command')
  expect(texts).not.toContain(CLAUDE_CODE_DRAWS)
  expect(seen.workerTexts.length).toBe(workersAtStart)
  await row.unmount()
})

test('a session start is not held up by workers that never answer', async ($, on) => {
  // Arrange: the resumed conversation holds a call, and every colouring worker hangs
  const rows = conversationOf([{ id: 'resumed-stuck', command: 'cat stuck.md', stdout: '# Stuck\n' }])
  const seen = standInForClaudeCode(on, () => ({ value: rows }), true)

  // Act
  const started = await startSession($)

  // Assert: the start went on with its colours still being made
  expect(started).toEqual({ cwd: '/Users/me/project' })
  expect(seen.workerTexts).toEqual(expect.arrayContaining(['# Stuck', 'cat stuck.md']))
})

test('a block of a resumed call that fitted the screen and was coloured stays coloured when the terminal shrinks below its height', async ($, on) => {
  // Arrange: a 30-line `cat`, coloured by the session start; the screen is 60 rows high when the block is first drawn
  const stdout = listOf(30)
  const rows = conversationOf([{ id: 'resumed-resize', command: 'cat resize.md', stdout }])
  const seen = standInForClaudeCode(on, () => ({ value: rows }))
  await startSession($)
  await untilColoured(seen, 2)
  const tallScreen = { columns: 80, rows: 60, isFullscreen: false }
  const first = await $.ui.mount(outputBlock('resumed-resize', stdout, true, tallScreen))
  expect((await first.findAll({ type: 'Text' })).map(t => t.text)).toContain('- item 0')
  await first.unmount()

  // Act: the terminal shrinks to 24 rows, below the block's height, and the block is drawn again
  const shrunk = await $.ui.mount(outputBlock('resumed-resize', stdout))

  // Assert: the first drawing decided; the block is not taken back to Claude Code's
  const texts = (await shrunk.findAll({ type: 'Text' })).map(t => t.text)
  expect(texts).toContain('- item 0')
  expect(texts).not.toContain(CLAUDE_CODE_DRAWS)
  await shrunk.unmount()
})

test('a block of a resumed call first drawn folded is coloured when it is expanded later, however tall, as 0.1.3 coloured it', async ($, on) => {
  // Arrange: a 40-line `cat` coloured by the session start, drawn folded first (Claude Code drew it folded too, so no tall
  // expanded drawing of it stands above)
  const stdout = listOf(40)
  const rows = conversationOf([{ id: 'resumed-folded-first', command: 'cat folded-first.md', stdout }])
  const seen = standInForClaudeCode(on, () => ({ value: rows }))
  await startSession($)
  await untilColoured(seen, 2)
  const folded = await $.ui.mount(outputBlock('resumed-folded-first', stdout, false))
  await folded.unmount()

  // Act: expanded by ctrl+o
  const expanded = await $.ui.mount(outputBlock('resumed-folded-first', stdout))

  // Assert
  const texts = (await expanded.findAll({ type: 'Text' })).map(t => t.text)
  expect(texts).toContain('- item 0')
  expect(texts).not.toContain(CLAUDE_CODE_DRAWS)
  await expanded.unmount()
})

test('a first drawing on the fullscreen screen decides nothing: the first on the main screen does', async ($, on) => {
  // Arrange: a 40-line `cat` coloured by the session start, drawn on the fullscreen screen first, where scrollback is no worry
  const stdout = listOf(40)
  const rows = conversationOf([{ id: 'resumed-fullscreen-first', command: 'cat fullscreen-first.md', stdout }])
  const seen = standInForClaudeCode(on, () => ({ value: rows }))
  await startSession($)
  await untilColoured(seen, 2)
  const fullscreen = await $.ui.mount(outputBlock('resumed-fullscreen-first', stdout, true, { columns: 80, rows: 24, isFullscreen: true }))
  expect((await fullscreen.findAll({ type: 'Text' })).map(t => t.text)).toContain('- item 0')
  await fullscreen.unmount()

  // Act: the block is drawn expanded on the main screen, taller than it
  const mainScreen = await $.ui.mount(outputBlock('resumed-fullscreen-first', stdout))

  // Assert: Claude Code drew it there before the mod was loaded, so it stays as Claude Code drew it
  expect((await mainScreen.findAll({ type: 'Text' })).map(t => t.text)).toEqual([CLAUDE_CODE_DRAWS])
  await mainScreen.unmount()
})

test('a grouped row of a resumed call first drawn folded is coloured when its group is unfolded, however tall', async ($, on) => {
  // Arrange: a 40-line `cat` coloured by the session start; its group is folded when the row is first drawn
  const tall = listOf(40)
  const rows = conversationOf([{ id: 'resumed-group-folded-first', command: 'cat tall.md', stdout: tall }])
  const seen = standInForClaudeCode(on, () => ({ value: rows }))
  await startSession($)
  await untilColoured(seen, 2)
  const foldedGroup = await $.ui.mount(expandedGroup('group-folded-first', ['resumed-group-folded-first'], false))
  const foldedRow = await $.ui.mount(groupedRow('resumed-group-folded-first', 'cat tall.md', tall))
  await foldedRow.unmount()
  await foldedGroup.unmount()

  // Act: the group is unfolded, and the row drawn in full
  const group = await $.ui.mount(expandedGroup('group-unfolded-later', ['resumed-group-folded-first'], true))
  const row = await $.ui.mount(groupedRow('resumed-group-folded-first', 'cat tall.md', tall))

  // Assert: its colours are drawn (the dark red of the stand-in's `fg`)
  const colours = (await row.findAll({ type: 'Text' })).filter(t => t.text === '- item 0').map(t => t.props.color)
  expect(colours).toContain('#e62626')
  await row.unmount()
  await group.unmount()
})

test('one malformed row of the conversation does not stop the rows after it from being coloured', async ($, on) => {
  // Arrange: a row with no tool uses, and one whose use has no input, before a valid call
  const valid = conversationOf([{ id: 'resumed-after-malformed', command: 'cat after-malformed.md', stdout: '# After malformed\n' }])
  const malformed: SessionMessage[] = [JSON.parse('{"toolUses":null}'), JSON.parse('{"toolUses":[{"tool":"Bash","tool_use_id":"toolu_x"}]}')]
  const seen = standInForClaudeCode(on, () => ({ value: [...valid, ...malformed] }))

  // Act
  await startSession($)
  await untilColoured(seen, 2)

  // Assert: the valid call's command and Output block were coloured
  expect(seen.workerTexts.sort()).toEqual(['# After malformed', 'cat after-malformed.md'])
})

test('the newest calls of a resumed conversation are coloured first, the first few at once and the rest as the queue serves them', async ($, on) => {
  // Arrange: six calls, oldest first, each with a command and an Output block: twelve colourings
  const calls = Array.from({ length: 6 }, (_, n) => ({ id: `resumed-order-${n + 1}`, command: `cat c${n + 1}.md`, stdout: `# Output ${n + 1}\n` }))
  const rows = conversationOf(calls)
  const seen = standInForClaudeCode(on, () => ({ value: rows }))

  // Act
  await startSession($)
  await untilColoured(seen, 12)

  // Assert: the newest call's command and block first, the oldest call's last
  expect(seen.workerTexts).toEqual([
    'cat c6.md', '# Output 6', 'cat c5.md', '# Output 5',
    'cat c4.md', '# Output 4', 'cat c3.md', '# Output 3', 'cat c2.md', '# Output 2', 'cat c1.md', '# Output 1',
  ])
})

test('a grouped row of a resumed call taller than the main screen is drawn plain from its first drawing, and one that fits is coloured, though the session start coloured both', async ($, on) => {
  // Arrange: a 40-line and a 5-line `cat`, both coloured by the session start, and the group expanded as verbose draws it
  const tall = listOf(40)
  const short = listOf(5)
  const rows = conversationOf([
    { id: 'resumed-group-tall', command: 'cat tall.md', stdout: tall },
    { id: 'resumed-group-short', command: 'cat short.md', stdout: short },
  ])
  const seen = standInForClaudeCode(on, () => ({ value: rows }))
  await startSession($)
  await untilColoured(seen, 4)
  const group = await $.ui.mount(expandedGroup('group-resumed', ['resumed-group-tall', 'resumed-group-short']))

  // Act: Claude Code drew both rows before this mod was loaded; the rows are asked for now
  const tallRow = await $.ui.mount(groupedRow('resumed-group-tall', 'cat tall.md', tall))
  const shortRow = await $.ui.mount(groupedRow('resumed-group-short', 'cat short.md', short))

  // Assert: the tall row would double the rows that scrolled off, so it stays plain; the short one takes its colours
  const coloursOfItemZero = async (drawing: { findAll: (query: { type: 'Text' }) => Promise<Array<{ text: string; props: Record<string, unknown> }>> }) =>
    (await drawing.findAll({ type: 'Text' })).filter(t => t.text === '- item 0').map(t => t.props.color)
  expect(await coloursOfItemZero(tallRow)).not.toContain('#e62626')
  expect(await coloursOfItemZero(shortRow)).toContain('#e62626')
  for (const handle of [shortRow, tallRow, group]) await handle.unmount()
})

test('a session start is not held up by a read of the conversation that never answers', async ($, on) => {
  // Arrange
  const seen = standInForClaudeCode(on, () => new Promise<never>(() => {}))

  // Act
  const started = await startSession($)

  // Assert: the start went on while the read was still waiting
  expect(started).toEqual({ cwd: '/Users/me/project' })
  expect(seen.reads).toEqual([{ last: 200 }])
  expect(seen.workerTexts).toEqual([])
})

test('a second session start over the same conversation starts no colouring that was made already', async ($, on) => {
  // Arrange
  const rows = conversationOf([{ id: 'resumed-twice', command: 'cat twice.md', stdout: '# Twice\n' }])
  const seen = standInForClaudeCode(on, () => ({ value: rows }))
  await startSession($)
  await untilColoured(seen, 2)
  const textsAfterTheFirst = [...seen.workerTexts]

  // Act: the mod is loaded again over the same session (a reload), and its start reads the conversation again
  await startSession($)
  await new Promise(resolve => setTimeout(() => resolve(undefined), 30))

  // Assert
  expect(seen.workerTexts).toEqual(textsAfterTheFirst)
})

test('a session with nobody at the prompt (a -p run) reads no conversation and starts no worker', async ($, on) => {
  // Arrange
  const rows = conversationOf([{ id: 'resumed-3', command: 'cat headless.md', stdout: '# Headless\n' }])
  const seen = standInForClaudeCode(on, () => ({ value: rows }))

  // Act
  await startSession($, false)

  // Assert
  expect(seen.reads).toEqual([])
  expect(seen.workerTexts).toEqual([])
})

test('only the newest twelve Bash calls of a long conversation are coloured at the session start', async ($, on) => {
  // Arrange: fifteen calls, each printing a Markdown heading of its own
  const calls = Array.from({ length: 15 }, (_, n) => ({ id: `resumed-long-${n + 1}`, command: `cat long-${n + 1}.md`, stdout: `# Long ${n + 1}\n` }))
  const rows = conversationOf(calls)
  const seen = standInForClaudeCode(on, () => ({ value: rows }))

  // Act
  await startSession($)
  await untilColoured(seen, 24)

  // Assert: the blocks of calls 4 to 15 and their commands, and nothing of the three oldest
  expect(seen.workerTexts.filter(text => text.startsWith('# Long')).sort()).toEqual([
    '# Long 10',
    '# Long 11',
    '# Long 12',
    '# Long 13',
    '# Long 14',
    '# Long 15',
    '# Long 4',
    '# Long 5',
    '# Long 6',
    '# Long 7',
    '# Long 8',
    '# Long 9',
  ])
  expect(seen.workerTexts.filter(text => text.startsWith('cat long-'))).toHaveLength(12)
  expect(seen.workerTexts).not.toContain('# Long 1')
  expect(seen.workerTexts).not.toContain('cat long-3.md')
})

test('a result of a call older than the twelve coloured at the session start is planned from its command when it is drawn before its command row', async ($, on) => {
  // Arrange: fifteen calls; the oldest is past the twelve whose colours the session start made
  const calls = Array.from({ length: 15 }, (_, n) => ({ id: `resumed-old-${n + 1}`, command: `cat old-${n + 1}.md`, stdout: `# Old ${n + 1}\n` }))
  const rows = conversationOf(calls)
  const seen = standInForClaudeCode(on, () => ({ value: rows }))
  await startSession($)
  await untilColoured(seen, 24)

  // Act: the oldest call's result is drawn with no command row drawn before it, as a resumed session draws results
  const block = await $.ui.mount(outputBlock('resumed-old-1', '# Old 1\n', false))
  await block.redraw()

  // Assert: the worker was asked for its block with the command the conversation held, not with none
  expect(seen.workerAsked.filter(asked => asked.output === '# Old 1').map(asked => asked.command)).toEqual(['cat old-1.md'])
  await block.unmount()
})

test('an errored Bash call, one Claude Code draws whole (an interrupt, an image), a call of another tool and a call with no stored result are not coloured at the session start', async ($, on) => {
  // Arrange: an errored call, an interrupted one, one that viewed an image, a Read call, a Bash call still running (no result yet) and one that finished
  const finished = conversationOf([{ id: 'resumed-ok', command: 'cat finished.md', stdout: '# Finished\n' }])
  const errored = conversationOf([{ id: 'resumed-error', command: 'cat missing.md', stdout: '# Never drawn as a block\n', isError: true }])
  const interrupted = conversationOf([{ id: 'resumed-interrupted', command: 'cat stopped.md', stdout: '# Stopped\n', record: { stdout: '# Stopped\n', stderr: '', interrupted: true, isImage: false } }])
  const image = conversationOf([{ id: 'resumed-image', command: 'cat shot.md', stdout: '# Shot\n', record: { stdout: '# Shot\n', stderr: '', interrupted: false, isImage: true } }])
  const read: SessionMessage = {
    role: 'assistant',
    text: '',
    toolUses: [{ tool_use_id: 'resumed-read', tool: 'Read', input: { file_path: '/tmp/read.md' }, result: { stdout: '# Read\n' }, text: '# Read\n' }],
  }
  const running: SessionMessage = { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'resumed-running', tool: 'Bash', input: { command: 'sleep 99' } }] }
  const rows = [...errored, ...interrupted, ...image, read, running, ...finished]
  const seen = standInForClaudeCode(on, () => ({ value: rows }))

  // Act
  await startSession($)
  await untilColoured(seen, 2)

  // Assert: only the finished call's command and block were sent to a worker
  expect(seen.workerTexts.sort()).toEqual(['# Finished', 'cat finished.md'])
})

test('a conversation that cannot be read leaves the session start as it was', async ($, on) => {
  // Arrange: the read is refused as a value for one start, and rejected by a hook for the other
  const refusedAsValue = standInForClaudeCode(on, () => ({ value: { deny: 'not a session of this project' } }))

  // Act
  const started = await startSession($)

  // Assert: the start went on, and no worker was asked
  expect(started).toEqual({ cwd: '/Users/me/project' })
  expect(refusedAsValue.reads).toEqual([{ last: 200 }])
  expect(refusedAsValue.workerTexts).toEqual([])
})

test('a read of the conversation that is rejected leaves the session start as it was', async ($, on) => {
  // Arrange: a hook refuses the read outright, so `$.session.messages` rejects
  const seen = standInForClaudeCode(on, () => ({ deny: 'rows are not for this plugin' }))

  // Act
  const started = await startSession($)

  // Assert
  expect(started).toEqual({ cwd: '/Users/me/project' })
  expect(seen.workerTexts).toEqual([])
})
