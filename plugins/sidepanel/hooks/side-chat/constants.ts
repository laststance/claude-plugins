/** What Claude Code calls a side agent where it lists agents. */
export const AGENT_DESCRIPTION = 'Side chat'

/** How long a stop waits for a question on its way, which takes some 10 milliseconds; a later one is stopped when it arrives. */
export const DELIVERY_MS = 1000

/** What Retry sends when the question is in the side agent's conversation already. */
export const RETRY_TEXT = 'Answer my last question.'

/**
 * How much of the answers the store keeps for one session, which takes 4 MiB for all of them. Only answers that a side agent's record
 * no longer has are kept.
 */
export const KEPT_ANSWER_BYTES = 1024 * 1024

/** How often an answer that arrives is drawn at most. */
export const LIVE_EVERY_MS = 100

/** The characters of a block. Two are drawn at once, and Claude Code draws at most 100,000 characters in a pane. */
export const BLOCK_CHARACTERS = 40_000

/** The characters that are kept of the line that opens a code block, when the block is cut; its language stands first. */
export const FENCE_CHARACTERS = 100

/** The characters of a question that are drawn; a whole pasted file must leave room for the rest. */
export const QUESTION_CHARACTERS = 5_000

/** The steps of one answer that are drawn, the newest; with the longest summaries they still fit into a block. */
export const DRAWN_STEPS = 150

/** The characters of a tool call's summary that are kept; a command can be a whole script. */
export const SUMMARY_CHARACTERS = 200

/** The cells of a tab title made from a question. */
export const TITLE_CELLS = 24

/** How long a title may take to come, in milliseconds. */
export const TITLE_TIMEOUT_MS = 20_000

/** How long the field gets to take a text before it is given the next one; two in one drawing would count as one. */
export const FIELD_MS = 50
