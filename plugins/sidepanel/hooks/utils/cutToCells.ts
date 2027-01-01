import { cellsOf } from './cellsOf'
import { charactersOf } from './charactersOf'

/**
 * Cuts a text to a width, so that a row never wraps. Tab titles, file names and lines of code go through it.
 *
 * @param text - One line.
 * @param cells - The cells it may take.
 * @param side - Which part is lost: the `end`, the `start` of a path, or the `middle` of a file name.
 * @returns The text as it is when it fits, else the rest of it around `…`; empty without a cell.
 * @example
 * cutToCells('SettingsPage.test.tsx', 12, 'middle') // => 'Settin….tsx'
 * cutToCells('アプリの技術構成', 8) // => 'アプリ…'
 */
export function cutToCells(text: string, cells: number, side: 'end' | 'start' | 'middle' = 'end'): string {
  if (cells <= 0) return ''
  if (cellsOf(text) <= cells) return text
  // One cell is the ellipsis
  const room = cells - 1
  const characters = charactersOf(text)
  if (side === 'end') return `${takeCells(characters, room).join('')}…`
  if (side === 'start') return `…${takeCells(characters.reverse(), room).reverse().join('')}`
  const head = takeCells(characters, Math.ceil(room / 2))
  const tail = takeCells([...characters].reverse(), room - cellsOf(head.join(''))).reverse()
  return `${head.join('')}…${tail.join('')}`
}

/**
 * Takes characters from the front until the width is used up; {@link cutToCells} calls it for each side.
 *
 * @param characters - From {@link charactersOf}.
 * @param cells - The cells there are.
 * @returns The characters that fit.
 */
function takeCells(characters: readonly string[], cells: number): string[] {
  const taken: string[] = []
  let used = 0
  for (const character of characters) {
    used += cellsOf(character)
    // The next one would stand past the edge
    if (used > cells) break
    taken.push(character)
  }
  return taken
}
