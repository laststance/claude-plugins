import { cellsOf } from './cellsOf'

/**
 * How many terminal rows lines of text take once wrapped, counted up to a limit.
 *
 * Called by {@link isCommandTooTallToRedraw}, {@link isMcpRowTooTallToRedraw} and the drawing of a grouped row, to tell
 * whether a whole row passes the main screen's height.
 *
 * @param lines - The lines of text.
 * @param width - The cells a row holds.
 * @param limit - Counting stops once the rows pass this many.
 * @returns the rows the lines take, or a number past `limit` once they pass it
 * @example
 * wrappedRows(['abcdef', ''], 4, 100) // => 3
 */
export const wrappedRows = (lines: string[], width: number, limit: number) => {
  let rows = 0
  // each line takes at least one row, and one more for every `width` cells past the first (two cells for a wide character)
  for (const line of lines) {
    let cells = 0
    for (const character of line) cells += cellsOf(character)
    rows += Math.max(1, Math.ceil(cells / width))
    if (rows > limit) break
  }
  return rows
}
