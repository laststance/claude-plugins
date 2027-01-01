import { cellsOf } from './cellsOf'

/** Columns from one tab stop to the next. */
const TAB_STOP = 4

/** What the engine refuses a whole drawing over, the tab, whose width it does not tell, and letters that turn the reading direction. */
const CONTROL = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u

/** A combining mark without a letter before it. The engine refuses a drawing over some of them, since its images use them. */
const LONE_MARK = /^(?=\p{M})/gmu

/** What stands under a combining mark that has no letter, as in Unicode's own tables. */
const DOTTED_CIRCLE = '\u25cc'

/**
 * Makes a text from outside drawable: code, file and branch names, answers, commands and error messages all go through it.
 *
 * Claude Code refuses the whole panel over one control character, so a colour code in one line of a diff would leave it
 * empty.
 *
 * @param text - Any text.
 * @returns The text with tabs as spaces up to the next stop, every other control character as its symbol, and a dotted circle
 * under a combining mark that begins a line. Line feeds stay.
 * @example
 * visibleText('\tred \u001b[31m') // => '    red ␛[31m'
 */
export function visibleText(text: string): string {
  // Most texts hold none, and a diff has many lines
  const drawable = CONTROL.test(text) ? text.split('\n').map(visibleLine).join('\n') : text
  return drawable.replace(LONE_MARK, DOTTED_CIRCLE)
}

/**
 * Does the work of {@link visibleText} for one line, where tab stops count from the line's start.
 *
 * @param line - A text without a line feed.
 * @returns The line as it can be drawn.
 */
function visibleLine(line: string): string {
  let drawn = ''
  let cells = 0
  for (const character of line) {
    const shown = character === '\t' ? ' '.repeat(TAB_STOP - (cells % TAB_STOP)) : symbolOf(character)
    drawn += shown
    cells += cellsOf(shown)
  }
  return drawn
}

/**
 * Gives a control character a symbol that stands for it.
 *
 * @param character - One code point.
 * @returns `␛` for the escape character and so on, U+FFFD for the ones without a symbol, and any other character as it is.
 */
function symbolOf(character: string): string {
  const code = character.codePointAt(0) ?? 0
  // U+2400 to U+241F picture U+0000 to U+001F in the same order
  if (code < 0x20) return String.fromCodePoint(0x2400 + code)
  if (code === 0x7f) return '␡'
  return CONTROL.test(character) ? '\ufffd' : character
}
