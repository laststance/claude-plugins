import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { BASH_RESULT_FIELDS, roleOf } from '../bash-result-fields.mjs'

const PLUGIN = 'syntax-highlight'
const CLAUDE_CODE_DRAWS = 'claude code draws this row'

// One value of each field that has a role the hook acts on, as Claude Code's records hold it. A field added to a role in
// bash-result-fields.mjs needs its sample here, and the test of its role then draws it
const SAMPLES: Record<string, unknown> = {
  stderr: 'warning: notes.md is not tracked',
  bashEditDiff: { files: [{ filePath: '/repo/notes.md', hunks: [] }], moreFiles: 0 },
  viewedImagePaths: ['/repo/shot.png'],
  interrupted: true,
  isImage: true,
  backgroundTaskId: 'b1',
  returnCodeInterpretation: 'Files differ',
  noOutputExpected: true,
  persistedOutputPath: '/tmp/out.txt',
  persistedOutputSize: 90000,
}

/** What the engine stand-in saw: each result Claude Code was asked to draw. */
type Seen = { drawnByClaudeCode: Record<string, unknown>[] }

/**
 * Stands in for Claude Code beneath the mod: draws any row it is asked for as one Text, and answers the worker
 * (tokenize.mjs) with every line coloured red.
 *
 * @param on - The test's `on`, whose hooks sit beneath every plugin.
 * @returns what the stand-in saw, filled in as the test runs
 */
const standInForClaudeCode = (on: On): Seen => {
  const seen: Seen = { drawnByClaudeCode: [] }
  on('ui.render', ($, e) => {
    if (e.component === 'ToolResult') seen.drawnByClaudeCode.push(e.props.output as Record<string, unknown>)
    const { Text } = $.ui.resolve(e)

    return <Text>{CLAUDE_CODE_DRAWS}</Text>
  })
  on('process.run', (_, e) => {
    const asked = JSON.parse(String(e.init?.stdin ?? '{}')) as Record<string, unknown>
    const text = String(asked.output ?? asked.code ?? asked.command ?? '')
    const lines = text.split('\n').map(t => (t === '' ? [] : [{ t, fg: '#ff0000', b: false, i: false, u: false }]))

    return { value: { exitCode: 0, stdout: JSON.stringify({ editor: 'test', theme: 'test', lines }), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('clock.sleep', () => ({ value: undefined }))

  return seen
}

/** The Bash call's own row, which tells the mod the command. */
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

/** A result with nothing but a stdout, to which the field under test is added. */
const PLAIN_RESULT = { stdout: '# Notes\n', stderr: '', interrupted: false, isImage: false }

test('the table lists no field twice, so a field has one role', () => {
  // Arrange
  const listed = Object.values(BASH_RESULT_FIELDS).flat()

  // Act
  const withoutRepeats = new Set(listed)

  // Assert
  expect(withoutRepeats.size).toBe(listed.length)
  expect(roleOf('bashEditDiff')).toBe('siblingRow')
  expect(roleOf('hiddenRunFailure')).toBe('notRead')
  expect(roleOf('aFieldNoOneListed')).toBeUndefined()
})

test('each field the table lists as drawn whole or as read with no row has a sample here, so its test draws a value', () => {
  // Arrange
  const listed = [...BASH_RESULT_FIELDS.drawnWhole, ...BASH_RESULT_FIELDS.noRow]

  // Act
  const withoutSample = listed.filter(field => !(field in SAMPLES))

  // Assert
  expect(withoutSample).toEqual([])
})

test('each field the table lists as a sibling row has a sample here, and no other field has one that draws a sibling row', () => {
  // Arrange
  const sampled = Object.keys(SAMPLES).filter(field => roleOf(field) === 'siblingRow')

  // Act and Assert: the same three fields, so the sibling-row test below draws every one of them
  expect(sampled.sort()).toEqual(['bashEditDiff', 'stderr', 'viewedImagePaths'])
  expect([...BASH_RESULT_FIELDS.siblingRow].sort()).toEqual(['bashEditDiff', 'stderr', 'viewedImagePaths'])
})

test('a field the table lists as a sibling row stays Claude Code\'s: its row is drawn by Claude Code under the coloured stdout', async ($, on) => {
  const seen = standInForClaudeCode(on)
  for (const field of BASH_RESULT_FIELDS.siblingRow) {
    // Arrange
    seen.drawnByClaudeCode.length = 0
    const record = { ...PLAIN_RESULT, [field]: SAMPLES[field] }
    const row = await $.ui.mount(commandRow(`sibling-${field}`, 'cat notes.md'))

    // Act
    const block = await $.ui.mount(outputBlock(`sibling-${field}`, record))
    await block.redraw()

    // Assert: the stdout is the mod's coloured row, and Claude Code was asked for the rest once, with the stdout taken out
    const texts = (await block.findAll({ type: 'Text' })).map(t => t.text)
    expect(texts, field).toContain('# Notes')
    expect(texts.filter(text => text === CLAUDE_CODE_DRAWS), field).toHaveLength(1)
    expect(seen.drawnByClaudeCode.at(-1), field).toEqual({ ...record, stdout: '' })
    await block.unmount()
    await row.unmount()
  }
})

test('a field the table lists as drawn whole makes the mod hand the result back to Claude Code untouched', async ($, on) => {
  const seen = standInForClaudeCode(on)
  for (const field of BASH_RESULT_FIELDS.drawnWhole) {
    // Arrange
    seen.drawnByClaudeCode.length = 0
    const record = { ...PLAIN_RESULT, [field]: SAMPLES[field] }
    const row = await $.ui.mount(commandRow(`whole-${field}`, 'cat notes.md'))

    // Act
    const block = await $.ui.mount(outputBlock(`whole-${field}`, record))
    await block.redraw()

    // Assert: only Claude Code's drawing, given the result as it was
    expect((await block.findAll({ type: 'Text' })).map(t => t.text), field).toEqual([CLAUDE_CODE_DRAWS])
    expect(seen.drawnByClaudeCode.at(-1), field).toEqual(record)
    await block.unmount()
    await row.unmount()
  }
})

test('a field the table lists as read with no row under a stdout leaves the block coloured, with no row of Claude Code\'s', async ($, on) => {
  const seen = standInForClaudeCode(on)
  for (const field of BASH_RESULT_FIELDS.noRow) {
    // Arrange
    seen.drawnByClaudeCode.length = 0
    const record = { ...PLAIN_RESULT, [field]: SAMPLES[field] }
    const row = await $.ui.mount(commandRow(`no-row-${field}`, 'cat notes.md'))

    // Act
    const block = await $.ui.mount(outputBlock(`no-row-${field}`, record))
    await block.redraw()

    // Assert: coloured, and Claude Code was never asked to draw an emptied result (it would draw "(No output)")
    const texts = (await block.findAll({ type: 'Text' })).map(t => t.text)
    expect(texts, field).toContain('# Notes')
    expect(texts, field).not.toContain(CLAUDE_CODE_DRAWS)
    expect(seen.drawnByClaudeCode.filter(drawn => drawn.stdout === ''), field).toEqual([])
    await block.unmount()
    await row.unmount()
  }
})

test('a field the table lists as not read by the renderer never changes the block: it stays coloured, with no row of Claude Code\'s', async ($, on) => {
  const seen = standInForClaudeCode(on)
  for (const field of BASH_RESULT_FIELDS.notRead) {
    // Arrange: whatever the field holds, Claude Code draws nothing from it
    seen.drawnByClaudeCode.length = 0
    const record = { ...PLAIN_RESULT, [field]: 'a value of its own' }
    const row = await $.ui.mount(commandRow(`not-read-${field}`, 'cat notes.md'))

    // Act
    const block = await $.ui.mount(outputBlock(`not-read-${field}`, record))
    await block.redraw()

    // Assert
    const texts = (await block.findAll({ type: 'Text' })).map(t => t.text)
    expect(texts, field).toContain('# Notes')
    expect(texts, field).not.toContain(CLAUDE_CODE_DRAWS)
    expect(seen.drawnByClaudeCode.filter(drawn => drawn.stdout === ''), field).toEqual([])
    await block.unmount()
    await row.unmount()
  }
})
