import type { ChangesView } from '../../types'
import { diffIn } from './diffState'
import type { Reading } from './diffState'
import { layoutDiff } from './layout/layoutDiff'
import type { DiffRow } from './layout/layoutFile'
import { partsOf } from './layout/layoutWidth'

/**
 * Gives the rows of the diff as the drawing has them. The drawing, the wheel and each press that changes the rows call it.
 *
 * @param view - What the person chose, with the layout.
 * @param reading - Which reading of Git.
 * @returns The rows; none before the first reading.
 */
export function rowsOf(view: ChangesView, reading: Reading): readonly DiffRow[] {
  const diff = diffIn(reading)
  return diff === null ? [] : layoutDiff(diff, view, { isSplit: view.layout.isSplit, columns: partsOf(view).diffColumns }, reading.memories)
}
