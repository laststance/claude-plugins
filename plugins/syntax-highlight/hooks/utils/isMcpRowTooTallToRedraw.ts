import { FOLD_INDENT, PROMPT_ROWS } from '../constants'
import { wrappedRows } from './wrappedRows'

/**
 * Whether an MCP row with the text it shows, and the prompt below it, take more rows than the screen has, so the
 * terminal's main screen could not redraw the row whole.
 *
 * The reason is the one {@link isCommandTooTallToRedraw} gives: rows that scrolled off the main screen cannot be rewritten,
 * so a row Claude Code drew first and then redrawn in colour would leave the scrolled-off rows of the first drawing above
 * the new one. The row is counted as Claude Code lays it out: the blank row above it, its title, every line of the text
 * (blank ones too) wrapped in the width the `⎿` leaves, and the prompt below. Called by `mcpRow` for a row Claude
 * Code painted before the mod could answer.
 *
 * @param text - The MCP result's text, whole and untrimmed.
 * @param viewport - The render event's screen size.
 * @returns true when the row and the prompt below it pass the screen's height
 * @example
 * isMcpRowTooTallToRedraw(fortyLines, { columns: 80, rows: 24 }) // => true
 * isMcpRowTooTallToRedraw('## Status\n- item\n', { columns: 80, rows: 24 }) // => false
 */
export const isMcpRowTooTallToRedraw = (text: string, viewport: { columns: number; rows: number }) => {
  const width = Math.max(viewport.columns - FOLD_INDENT, 10)
  return 2 + wrappedRows(text.split('\n'), width, viewport.rows) + PROMPT_ROWS > viewport.rows
}
