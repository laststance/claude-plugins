import type { EngineInterface } from 'claude-code'

import type { ChangesView } from '../../types'
import { getReading } from './diffState'
import { NOTHING_REMEMBERED } from './lineMemory'
import { topAfter } from './topAfter'
import { getView } from './viewState'

/**
 * Gives the view for the store, which keeps it past the session; the timer that keeps the panel calls it.
 *
 * The next session begins without the lines that were opened, wrapped or found for an enclosing function. So `diffTop` counts
 * the rows without them, or the person would come back to another line.
 *
 * @param $ - The engine interface.
 */
export async function viewToKeep($: EngineInterface): Promise<ChangesView> {
  const view = await getView($)
  const reading = getReading(view)
  return { ...view, diffTop: topAfter({ view, reading }, { view, reading: { ...reading, memories: NOTHING_REMEMBERED } }) }
}
