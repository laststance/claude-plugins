import { cellsOf } from '../../utils/cellsOf'
import { charactersOf } from '../../utils/charactersOf'

/** A part of a line, by the offsets of its characters. */
export type Range = { start: number; end: number }

/**
 * Cuts a line into pieces that fit a width, for a line the person wrapped.
 *
 * @param text - One line as it is drawn, so without tabs.
 * @param cells - The cells of one row.
 * @returns At least one piece; a Japanese letter that would stand over the edge starts the next one.
 * @example
 * splitLine('abcdef', 4) // => [{ start: 0, end: 4 }, { start: 4, end: 6 }]
 */
export function splitLine(text: string, cells: number): Range[] {
  const pieces: Range[] = []
  let start = 0
  let end = 0
  let used = 0
  for (const character of charactersOf(text)) {
    const width = cellsOf(character)
    // A row takes at least one character, or a width of one cell would never end
    if (used + width > cells && end > start) {
      pieces.push({ start, end })
      start = end
      used = 0
    }
    end += character.length
    used += width
  }
  pieces.push({ start, end })
  return pieces
}
