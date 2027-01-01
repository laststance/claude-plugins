import type { ChangesLayout, ChangesView } from '../../../types'

/** From this width on the tree stands beside the diff, and a split diff fits. */
const WIDE_COLUMNS = 84

/** A layout that was reached at {@link WIDE_COLUMNS} stays down to this width, so that dragging the border does not flicker. */
const STILL_WIDE_COLUMNS = 80

/** The cells of the tree beside the diff, its border included. */
export const TREE_COLUMNS = 28

/**
 * Decides at a width between the tree beside the diff and over it, and between a unified and a split diff. Each change of the
 * width and each press that changes the rows call it.
 *
 * @param columns - The cells inside the panel.
 * @param view - What the person chose, and the layout until now: what it has is given up later than it is reached.
 * @returns The layout; a split diff the person picked waits until there is room.
 * @example
 * layoutWidth(200, FIRST_VIEW) // => { columns: 200, isWide: true, isSplit: true }
 */
export function layoutWidth(columns: number, view: Pick<ChangesView, 'style' | 'isTreeShown' | 'layout'>): ChangesLayout {
  const isWide = columns >= (view.layout.isWide ? STILL_WIDE_COLUMNS : WIDE_COLUMNS)
  const left = columns - (isWide && view.isTreeShown ? TREE_COLUMNS : 0)
  const isSplit = isWide && view.style !== 'unified' && left >= (view.layout.isSplit ? STILL_WIDE_COLUMNS : WIDE_COLUMNS)
  return { columns, isWide, isSplit }
}

/** The cells of the parts of Changes. */
export type Parts = {
  /** The cells left of the code in a wide panel. */
  margin: number
  diffColumns: number
  /** The tree beside the diff, 0 without one. */
  treeColumns: number
}

/**
 * Gives the cells of the diff and the tree.
 *
 * @param view - The layout, and whether the tree shows.
 * @example
 * partsOf({ isTreeShown: true, layout: { columns: 89, isWide: true, isSplit: false } })
 * // => { margin: 1, diffColumns: 60, treeColumns: 28 }
 */
export function partsOf({ isTreeShown, layout }: Pick<ChangesView, 'isTreeShown' | 'layout'>): Parts {
  const treeColumns = layout.isWide && isTreeShown ? TREE_COLUMNS : 0
  const margin = layout.isWide ? 1 : 0
  return { margin, diffColumns: layout.columns - treeColumns - margin, treeColumns }
}
