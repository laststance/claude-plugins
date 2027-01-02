import type { EngineInterface } from 'claude-code'

import type { ChangesView } from '../../types'
import { TAB_ROWS } from '../panel/constants'
import { clampTop } from './clampTop'
import { getReading } from './diffState'
import { getLists } from './folderState'
import { partsOf } from './layout/layoutWidth'
import { SCOPES } from './layout/scopeNames'
import { getPlace } from './placeState'
import type { Place } from './placeState'
import { rowsOf } from './rowsOf'
import { treeOf } from './treeOf'
import { changeView } from './viewState'

/**
 * Moves the part of Changes that the pointer is over. Claude Code scrolls a pane as a whole, so Changes keeps its own first
 * rows and draws only what shows.
 *
 * @param $ - The engine interface.
 * @param scroll - The rows to move by, and the cell under the pointer. A scroll key has none and moves the diff.
 */
export async function scrollChanges($: EngineInterface, { by, pointer }: { by: number; pointer?: { column: number; row: number } }): Promise<void> {
  const place = getPlace()
  if (place === null) return
  // PageDown asks for the rows of the whole pane. The diff has fewer, one of them under a header; one more stays to read on
  const page = Math.max(1, place.bodyRows - 2)
  const rowsBy = pointer === undefined ? Math.max(-page, Math.min(page, by)) : by
  await changeView($, view => {
    const part = pointer === undefined ? 'diff' : partAt(view, place, pointer.column, pointer.row - TAB_ROWS)
    // The kept row can be past the end, when the list became shorter since
    const move = (top: number, rows: number, height: number) => clampTop(clampTop(top, rows, height) + rowsBy, rows, height)
    if (part === 'menu') {
      const { bases, commits } = getLists()
      const list = view.menu === 'scope' ? SCOPES : view.menu === 'commit' ? commits : bases
      // The words in the place of a list do not scroll
      return { ...view, menuTop: move(view.menuTop, list === null || 'reason' in list ? 0 : list.length, place.menu?.rows ?? 0) }
    }
    if (part === 'tree') return { ...view, treeTop: move(view.treeTop, treeOf(view).length, place.treeRows) }
    const rows = rowsOf(view, getReading(view)).length
    // Before the first reading the row of the last session waits for its diff
    return rows === 0 ? view : { ...view, diffTop: move(view.diffTop, rows, place.bodyRows) }
  })
}

/** Tells which part is drawn at a cell of Changes. */
function partAt(view: ChangesView, { bodyTop, coverRows, menu }: Place, column: number, row: number): 'menu' | 'tree' | 'diff' {
  if (menu !== null && column >= menu.left && column < menu.left + menu.columns && row >= menu.top) return 'menu'
  if (row >= bodyTop && row < bodyTop + coverRows) return 'tree'
  const { margin, diffColumns, treeColumns } = partsOf(view)
  return treeColumns > 0 && column >= margin + diffColumns && row >= bodyTop ? 'tree' : 'diff'
}
