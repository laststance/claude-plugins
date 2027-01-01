import type { EngineInterface, UiScrollTarget } from 'claude-code'

import { PANE_ID } from '../panel/constants'

/**
 * Moves the view of the panel. A view that does not move must never keep a question from going out, so a refusal is an answer
 * and no error.
 *
 * @param $ - The engine interface.
 * @param to - `end`, which Claude Code keeps up with while the chat grows, or a drawn element, which comes to the top.
 * @returns Whether the view moves; false while the panel is not on the screen.
 */
export async function scrollPanel($: EngineInterface, to: UiScrollTarget): Promise<boolean> {
  const { deny } = await $.ui.scroll({ in: PANE_ID, to, block: 'start' }).catch(error => ({ deny: String(error) }))
  return deny === undefined
}
