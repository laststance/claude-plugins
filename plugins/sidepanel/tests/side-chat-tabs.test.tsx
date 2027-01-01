import { expect, test } from 'claude-code/testing'
import type { Mounted } from 'claude-code/testing'

import { ask, chatWorld, openChat } from './side-chat-world'

test('the panel keeps the ground of the chat beside it, or a question and the active tab could not be seen in a light theme', async ($, on) => {
  // Arrange
  const engine = chatWorld($, on)

  // Act: each opening sets it anew
  const panel = await openChat($)
  await panel.press({ key: 'whole' })

  // Assert: shown, given the keys for the new chat, and the whole window
  expect(engine.grounds).toEqual(['transparent', 'transparent', 'transparent'])
})

test('a click on the spinner of a busy tab shows the tab, since in a full strip the spinner is all there is of it', async ($, on) => {
  // Arrange
  const engine = chatWorld($, on)
  const panel = await openChat($)
  await ask(panel, 'Why Tauri?')
  await panel.press({ key: 'add' })
  expect(engine.panel().activeId).toBe('tab-2')

  // Act
  const spinner = panel as unknown as Mounted<'terminal', 'Pane'>
  await spinner.pointer({ in: 'spinner-tab-1', type: 'down', x: 0, y: 0, button: 'left' })

  // Assert
  expect(engine.panel().activeId).toBe('tab-1')
})
