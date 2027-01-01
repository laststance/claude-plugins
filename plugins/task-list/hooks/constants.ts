/** The name Claude calls the tool by: `mcp__<plugin>__<tool>`. */
export const UPDATE_PLAN = 'mcp__task-list__update_plan'

/** More steps than this are cut, so that the task list stays readable. */
export const MAX_STEPS = 12

/** A longer step or intro is cut: one row of a wide terminal. */
export const MAX_CHARACTERS = 160

/** Columns left free before the task list, so that it starts where the text after `●` and `✽` does. */
export const LEFT_MARGIN = 2

/** Rows left free above the task list, so that it stands apart from the row that says what Claude does. */
export const TOP_MARGIN = 1

/** Rows a task list that does not fit keeps for the intro and the two "more" lines. */
export const RESERVED_ROWS = 3

/** What Claude reads about the tool: how to call it. Terse on purpose, because it stands in every request. */
export const TOOL_DESCRIPTION = `Task list person sees above prompt. Send beside another tool call, not alone.
- Start: {"intro": "...", "items": [...]}, whole plan in order, first step "in_progress", others "pending". Plan changed or new request: send again, whole.
- Next step: {"advance": true} beside its first call. Leave last step in progress: checked off when turn ends.
- Several steps at once, or out of order: {"done": [2, 3], "start": 4}, counted from 1.
- Step runs on in background, such as subagent: {"start": 2} for next one. Once it ended: {"done": [1]}, alone if no other call is left.
Steps: tool work only, never your answer or report. At most 7 words, no number, person's language.`

/** What the system prompt says, so that Claude keeps the list without being asked: when to call the tool. Terse for the same reason. */
export const SYSTEM_PROMPT = `# Task list
Person follows work on task list above prompt, not by reading messages. Request edits files or needs more than one tool call: send whole plan with \`${UPDATE_PLAN}\` beside first tool call, even one that only reads, then update beside first call of each next step. List follows work, never shapes it: put as much into one message as without list. Single quick call or plain conversation: no list. Do not repeat plan as list in text.`
