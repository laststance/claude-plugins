import type { EngineInterface } from 'claude-code'

import { changeView, getView } from './viewState'

/**
 * Has the filter field begin with the filter that is in force when it is drawn the next time. It runs when the field leaves
 * the screen with the tab or the panel, after Enter in it, and once after a reload of the mod; what opens the tree does the same
 * itself.
 *
 * It never runs for a letter: see `filterField` in `ChangesView`.
 *
 * @param $ - The engine interface.
 */
export async function giveFilterField($: EngineInterface): Promise<void> {
  const { filter, filterField } = await getView($)
  if (filter !== filterField) await changeView($, view => ({ ...view, filterField: view.filter }))
}
