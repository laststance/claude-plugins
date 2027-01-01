/** The pane's id: what `$.ui.open` opens, and the `requestId` its drawing is asked under. */
export const PANE_ID = 'sidepanel'

/**
 * What every `$.ui.open` of the panel asks for, since each one sets all of it anew. The panel has the ground of the chat beside
 * it, as in the recording: on Claude Code's own ground for panes a tab, a header or a question cannot be told apart in a light
 * theme.
 */
export const PANE = { id: PANE_ID, title: 'Side panel', backgroundColor: 'transparent' } as const

/** More columns than a dock can get, so Claude Code gives the most it has: 45% of the terminal. */
export const WIDEST_DOCK = 400

/** The rows the tab strip takes above a tool. */
export const TAB_ROWS = 1

/** What a tab without a tool is called. */
export const NEW_TAB_TITLE = 'New tab'

/** The cells a tab's title keeps when the tabs need more room than there is. */
export const SHORT_TITLE_CELLS = 8

/** What the button, the command and the chord say where nothing can be clicked. */
export const NEEDS_FULLSCREEN = 'The side panel needs fullscreen rendering. Run /tui fullscreen.'

/** How often a changed panel is kept, so that scrolling does not write for each row. */
export const KEEP_EVERY_MS = 1000

/** How many sessions keep their panel. */
export const MAX_KEPT_SESSIONS = 100

/**
 * `$.store` takes no write that brings it over 4 MiB, and counts its keys too, for which a little is left out of `full`. Once it
 * is full, the oldest sessions go until no more than `left` is there.
 */
export const STORE_BYTES = { full: 4 * 1024 * 1024 - 64 * 1024, left: 3 * 1024 * 1024 }

/** How long Claude Code has to give the whole window before the draft goes back into the prompt. */
export const WHOLE_WINDOW_TIMEOUT_MS = 2000
