import { COMMAND_INDENT, PROMPT_ROWS } from '../constants'
import { wrappedRows } from './wrappedRows'

/**
 * Whether an expanded Command row and the prompt below it take more rows than the screen has, so the terminal's main
 * screen could not redraw the row whole.
 *
 * The main screen cannot rewrite rows that have scrolled off it, so a row Claude Code drew there while its colours were
 * not back (a slow worker, a resumed session) and then redrawn in colour would leave the scrolled-off rows of the first
 * drawing above the new one. The row is counted as Claude Code lays it out: the blank row above it, the command with its
 * brackets wrapped in the column {@link COMMAND_INDENT} cells in, and the prompt below it. Collapsed, a row takes a few
 * rows. Called by the `ToolUse` hook on the main screen, once the colours of a row it left to Claude Code are back.
 *
 * @param command - The row's command, its trailing blank space cut.
 * @param isExpanded - Whether every line of the command is drawn (ctrl+o, verbose), not the fold.
 * @param viewport - The render event's screen size; absent where no surface has measured.
 * @returns true when the expanded row and the prompt below it pass the screen's height
 * @example
 * isCommandTooTallToRedraw(fortyLines, true, { columns: 80, rows: 24 }) // => true
 * isCommandTooTallToRedraw('cd /tmp/site &&\n  cat notes.md', true, { columns: 80, rows: 24 }) // => false
 */
export const isCommandTooTallToRedraw = (command: string, isExpanded: boolean, viewport: { columns: number; rows: number } | undefined) => {
  if (!isExpanded || viewport === undefined) return false
  const width = Math.max(viewport.columns - COMMAND_INDENT, 10)
  return 1 + wrappedRows(`(${command})`.split('\n'), width, viewport.rows) + PROMPT_ROWS > viewport.rows
}
