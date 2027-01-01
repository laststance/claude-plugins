/** From two rows on a field takes more than one line; above six it would take the chat's room. */
const ROWS = { least: 2, most: 6 }

/**
 * Tells how tall the field is for what stands in it. Claude Code moves a long line sideways and does not wrap it, so only the
 * lines count.
 *
 * @param draft - The text in the field.
 * @returns Two rows to six.
 * @example
 * rowsOfField('Why Tauri?') // => 2
 */
export function rowsOfField(draft: string): number {
  return Math.min(ROWS.most, Math.max(ROWS.least, draft.split('\n').length))
}
