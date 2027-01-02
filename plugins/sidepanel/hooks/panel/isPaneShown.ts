import type { EngineInterface } from 'claude-code'

import { PANE_ID } from './constants'

/**
 * Asks Claude Code whether a person sees the panel. The tab of another plugin's pane can stand before it, and it stays open then.
 * Changes asks before it reads Git and before it takes an Esc.
 *
 * @param $ - The engine interface.
 * @returns False also while the panel is closed.
 * @example
 * await isPaneShown($) // => false, after `/diff` has put its own pane before the panel
 */
export async function isPaneShown($: EngineInterface): Promise<boolean> {
  return (await $.ui.panes()).some(pane => pane.id === PANE_ID && pane.isShown)
}
