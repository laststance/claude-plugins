import { describe, expect, test } from 'claude-code/testing'

import { duration } from '../hooks/side-chat/duration'
import { rowsOfField } from '../hooks/side-chat/rowsOfField'
import { modeName, modelName } from '../hooks/side-chat/settingsLine'
import { summarizeTool } from '../hooks/side-chat/summarizeTool'

describe('the line under the field', () => {
  for (const [id, name] of [
    ['claude-opus-5-6', 'Opus 5.6'],
    ['claude-sonnet-4-5-20250929', 'Sonnet 4.5'],
    ['claude-haiku-5-5[1m]', 'Haiku 5.5'],
    ['claude-opus-6', 'Opus 6'],
    ['claude-opus-6-20270101', 'Opus 6'],
    ['us.anthropic.claude-opus-5-6-v1:0', 'us.anthropic.claude-opus-5-6-v1:0'],
  ] as const) {
    test(`calls the model ${id} ${name}`, () => {
      // Act, Assert
      expect(modelName(id)).toBe(name)
    })
  }

  test('names each permission mode as the main prompt does, and a new one as it is spelled', () => {
    // Act, Assert
    const modes = ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions', 'dontAsk', 'somethingNew']
    expect(modes.map(modeName)).toEqual(['manual mode', 'accept edits', 'plan mode', 'auto mode', 'bypass permissions', "don't ask", 'somethingNew'])
  })
})

test('a length of time shows minutes only from a minute on', () => {
  // Act, Assert
  expect([0, 999, 8400, 59_999, 60_000, 68_000, 3_661_000].map(duration)).toEqual(['0s', '0s', '8s', '59s', '1m 0s', '1m 8s', '61m 1s'])
})

test('a tool call shows the argument that says most, on one line', () => {
  // Act, Assert
  expect(summarizeTool({ description: 'Search', command: 'rg -n "tauri"\necho done' })).toBe('rg -n "tauri"')
  expect(summarizeTool({ file_path: '/work/app/a.ts', old_string: 'x' })).toBe('/work/app/a.ts')
  expect(summarizeTool({ limit: 5, title: 'My chart' })).toBe('My chart')
  expect(summarizeTool({ limit: 5 })).toBe('')
})

test('the field is two rows tall, grows with each new line, and stops at six rows', () => {
  // Act, Assert
  expect(rowsOfField('')).toBe(2)
  expect(rowsOfField('one\ntwo\nthree')).toBe(3)
  // Claude Code moves a long line sideways
  expect(rowsOfField('構'.repeat(300))).toBe(2)
  expect(rowsOfField('\n'.repeat(40))).toBe(6)
})
