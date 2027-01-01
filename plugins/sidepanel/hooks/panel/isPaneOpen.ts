import type { EngineInterface } from 'claude-code'

import { PANE_ID } from './constants'

/**
 * Asks Claude Code whether the panel is there. It outlives `/clear` and a reload of the mod, which `$.state` does not both, and
 * it goes when the plugin is turned off, which `$.state` outlives.
 *
 * @param $ - The engine interface.
 */
export async function isPaneOpen($: EngineInterface): Promise<boolean> {
  return (await $.ui.panes()).some(pane => pane.id === PANE_ID)
}
