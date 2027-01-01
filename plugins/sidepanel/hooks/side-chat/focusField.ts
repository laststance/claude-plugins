import type { EngineInterface } from 'claude-code'

import { PANE, PANE_ID, WIDEST_DOCK } from '../panel/constants'

/**
 * Names the field of a chat in the drawing. Each chat has its own, so that none starts with what was typed in another: Claude
 * Code keeps the text of a field by its key, and the tabs of each session count from `tab-1`.
 *
 * @param $ - The engine interface.
 * @param tabId - Which chat of the session that runs now.
 */
export async function fieldKey($: EngineInterface, tabId: string): Promise<string> {
  return `field-${await $.session.id()}-${tabId}`
}

/**
 * Gives the keys to the field of a chat that was just opened, so that a question can be typed at once. A press in the panel
 * leaves the keys with the main prompt, and the question would go to the main chat.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param tabId - Which chat.
 */
export async function focusField($: EngineInterface, tabId: string): Promise<void> {
  const field = { requestId: PANE_ID, key: await fieldKey($, tabId) }
  // The whole window has the keys already, and opening the pane again would dock it
  if ((await $.ui.focus(field)).deny === undefined) return
  await $.ui.open({ ...PANE, columns: WIDEST_DOCK, focus: true })
  await $.ui.focus(field)
}
