/** What the last drawing looked like, for the wheel and the keys, which come without it. */
export type Place = {
  /** The rows of the scope row and the words under it, above the diff. */
  bodyTop: number
  /** The rows the diff has. */
  bodyRows: number
  /** The rows the tree shows beside the diff, or over it. */
  treeRows: number
  /** The rows of the tree that lies over the diff, its border and the filter field included; 0 without it. */
  coverRows: number
  /** Where the open menu stands and how many entries it shows. */
  menu: { left: number; columns: number; top: number; rows: number } | null
}

/** It is written by the drawing, which may not write to `$.state`. */
let place: Place | null = null

/**
 * Gives what the last drawing looked like.
 *
 * @returns `null` before the first drawing, and after a reload of the mod until it draws again.
 */
export function getPlace(): Place | null {
  return place
}

/**
 * Notes what is drawn now; `drawChanges` calls it.
 *
 * @param next - The sizes of this drawing.
 */
export function setPlace(next: Place): void {
  place = next
}
