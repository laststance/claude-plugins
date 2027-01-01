/** How much of a line is kept: more never fits on the screen, and one line can be megabytes long. */
const MAX_LINE_LENGTH = 10_000

/**
 * Makes a line of a file what a row can hold; the lines of a diff and the unmodified ones between them go through it.
 *
 * @param text - The line without its line feed.
 * @returns The line without a `\r` at its end, cut after 10,000 characters.
 */
export function cleanLine(text: string): string {
  return (text.endsWith('\r') ? text.slice(0, -1) : text).slice(0, MAX_LINE_LENGTH)
}
