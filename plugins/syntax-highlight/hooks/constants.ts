/** The tool this mod registers to show a snippet: its name as Claude Code gives it. Read by the hooks and by {@link isMcpTool}. */
export const SHOW_CODE = 'mcp__syntax-highlight__show_code'

/** The rows Claude Code keeps on the main screen below the transcript: the prompt box, its hints and the status line. */
export const PROMPT_ROWS = 8

/** The columns the indent of a result's rows (the `⎿`) takes from the screen's width, as Claude Code draws it. */
export const FOLD_INDENT = 10

/**
 * The cells `⏺ Bash` takes before a Command row's column of lines: every line, and every row a long one wraps into, starts
 * after them.
 */
export const COMMAND_INDENT = 6
