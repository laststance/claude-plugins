import type { ChangesView } from '../../types'
import { clampTop } from './clampTop'
import { diffIn } from './diffState'
import type { Reading } from './diffState'
import { keepPlace } from './layout/keepPlace'
import type { DiffRow } from './layout/layoutFile'
import { getPlace } from './placeState'
import { rowsOf } from './rowsOf'

/** What the rows of the diff are made from. */
type Shown = { view: ChangesView; reading: Reading }

/**
 * Finds the first row of the diff after a change, so that the line the person reads stays at its height. Every change of the
 * view, of the reading or of the width asks for it.
 *
 * @param before - What shows.
 * @param after - What will show.
 * @returns The new `diffTop`.
 */
export function topAfter(before: Shown, after: Shown): number {
  if (isOtherChange(before, after)) return 0
  const rows = rowsOf(before.view, before.reading)
  return keepPlace(rows, drawnTop(before, rows), rowsOf(after.view, after.reading))
}

/** Whether another commit or turn shows now. It has files of its own, and a file both have is no place to begin. */
function isOtherChange(before: Shown, after: Shown): boolean {
  const [left, right] = [diffIn(before.reading), diffIn(after.reading)]
  if (left === null || right === null || left.comparison === right.comparison) return false
  return [left.scope, right.scope].some(scope => scope === 'commit' || scope === 'last-turn')
}

/** Gives the first row as it is drawn, which is another one than `diffTop` where the list has too few rows below that. */
function drawnTop({ view, reading }: Shown, rows: readonly DiffRow[]): number {
  // Before the first reading it is the row of the last session
  if (rows.length === 0) return view.diffTop
  // While code is on its way there are too few rows for now, and the file that was asked for comes to the top later
  const isWaiting = diffIn(reading)?.files.some(file => file.body.kind === 'waiting') === true
  if (isWaiting && view.diffTop < rows.length) return view.diffTop
  return clampTop(view.diffTop, rows.length, getPlace()?.bodyRows ?? 1)
}
