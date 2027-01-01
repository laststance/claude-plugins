import { charactersOf } from './charactersOf'

/** Most lines of code; each of these takes one cell. */
const PLAIN = /^[ -~]*$/

/**
 * Code points that take two cells: emoji, and the wide ones of East Asia. In escapes, because an editor can replace such a letter
 * by another one that looks the same.
 */
const WIDE =
  /[\p{Emoji_Presentation}\p{Emoji_Modifier_Base}\u1100-\u115f\u2329\u232a\u2630-\u2637\u268a-\u268f\u2e3a\u2e3b\u2e80-\u303e\u3041-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{16fe0}-\u{1b2ff}\u{1d300}-\u{1d376}\u{1f200}-\u{1f265}\u{20000}-\u{3fffd}]/u

/** Code points without a cell of their own: combining marks, joiners, and the letters of a Korean syllable after its first. */
const ZERO = /[\p{Mn}\p{Me}\p{Cf}\u1160-\u11ff\ud7b0-\ud7ff]/u

/**
 * Counts the terminal cells a text takes, as Claude Code does: a row that is wider than it was counted loses its end or its `…`.
 * Everything that cuts or lines up text in the panel calls it.
 *
 * @param text - One line.
 * @returns The number of cells.
 * @example
 * cellsOf('menu.rs') // => 7
 * cellsOf('構成 ✅') // => 7
 */
export function cellsOf(text: string): number {
  if (PLAIN.test(text)) return text.length
  let cells = 0
  for (const character of charactersOf(text)) cells += widthOf(character)
  return cells
}

/** Counts the cells of one character from {@link charactersOf}. */
function widthOf(character: string): number {
  // Several code points in one are an emoji
  if (character !== String.fromCodePoint(character.codePointAt(0) ?? 0)) return 2
  return ZERO.test(character) ? 0 : WIDE.test(character) ? 2 : 1
}
