import type { ChangesView } from '../../types'
import { getReading } from './diffState'
import { layoutWidth } from './layout/layoutWidth'
import { topAfter } from './topAfter'

/**
 * Fits the view to another width of the panel: the border was dragged, or the panel went to the whole window and back. The
 * line the person reads stays at its height. The drawing draws the result at once and then has it written.
 *
 * @param view - The view as it is in `$.state`.
 * @param columns - The cells inside the panel now.
 * @returns The view for this width; the same object when it fits already.
 */
export function fitWidth(view: ChangesView, columns: number): ChangesView {
  if (view.layout.columns === columns) return view
  const reading = getReading(view)
  const next: ChangesView = {
    ...view,
    layout: layoutWidth(columns, view),
    // Esc in the whole window goes back to the dock without a key event, and takes an open menu with it
    menu: null,
    // The filter field can be a new one: it stands elsewhere in a wide panel
    filterField: view.filter,
  }
  return { ...next, diffTop: topAfter({ view, reading }, { view: next, reading }) }
}
