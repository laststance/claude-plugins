/** The name Claude calls the tool by: `mcp__<plugin>__<tool>`. */
export const UPDATE_PLAN = 'mcp__task-list__update_plan'

/** More steps than this are cut, so that the task list stays readable. */
export const MAX_STEPS = 12

/** A longer step or intro is cut: one row of a wide terminal. */
export const MAX_CHARACTERS = 160

/** Rows a task list that does not fit keeps for the intro and the two "more" lines. */
export const RESERVED_ROWS = 3

/** What Claude reads about the tool. */
export const TOOL_DESCRIPTION = `Shows the person your task list above their prompt while you work.

Always send it in the same message as another tool call, never alone, so that it costs no extra round trip.
- First call, beside the first tool call of the request: {"intro": "...", "items": [...]} with the whole plan in order. The step you start is "in_progress", the others "pending". Need to look around first? Make that step one and send a better list once you know.
- Next step: {"advance": true} beside the call that begins it. It completes the step in progress and starts the next. Leave the last step in progress: it is checked off when your turn ends.
- One message does several steps, or steps out of order: {"done": [2, 3], "start": 4}, counted from 1.
- A step goes on in the background, such as a subagent: {"start": 2} for the next one. Send it in done once it has ended.
- The plan changed, or the person asked for something else: {"intro": "...", "items": [...]} again, the whole new list.
Write each step as a short phrase of at most 7 words, without a number, in the person's language.`

/** What the system prompt says, so that Claude keeps the list without being asked. */
export const SYSTEM_PROMPT = `# Task list
The person follows your work on a task list above their prompt, not by reading your messages, so keeping it is part of the task. \`${UPDATE_PLAN}\` is that list. For every request that edits files or needs more than one tool call, send the whole plan in the same message as your first tool call, even when that call only reads. Each time you begin the next step, send {"advance": true} in the same message as that step's first call. The list follows the work and never shapes it: put as much into one message as you would without a list, and check off several steps at once with {"done": [2, 3], "start": 4}. A single quick call or plain conversation needs no list. Do not write the plan as a list in your text too.`
