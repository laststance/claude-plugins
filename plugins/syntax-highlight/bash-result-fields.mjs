// How this mod treats each field of a Bash result record: the `toolUseResult` of a transcript row, and the `output` of a
// `ToolUse` or `ToolResult` render event. Read from Claude Code 2.1.335's Bash result renderer and from the records of
// its sessions; the last four of `notRead` came later and were seen by having 2.1.358 draw them (docs/adr/0002).
//
// Two readers keep it true:
// - tests/bash-result-fields.test.tsx draws a record holding each field and checks the ToolResult hook acts as the field's
//   role says (`colourableResult` in hooks/register.tsx), so a role moved here without the code, or the code changed
//   without here, fails a test.
// - scripts/check-claude-code.mjs compares the fields the installed Claude Code's renderer reads (or, when its code cannot
//   be read, the rows it draws from each field), and the keys of recent records, with this table after an upgrade
//   (docs/adr/0002, README "After a Claude Code upgrade").

/**
 * The roles a field of a Bash result can have, each with the fields that have it.
 *
 * - `colours`: the text this mod colours.
 * - `siblingRow`: Claude Code draws a row from it under the stdout. The ToolResult hook draws the stdout itself and asks
 *   Claude Code to draw these rows beneath it (docs/adr/0002).
 * - `drawnWhole`: Claude Code draws the whole result itself when it is set (an interrupt, an image, a background task), so
 *   the hook hands the result back.
 * - `noRow`: the renderer reads it, but it adds no row under a non-empty stdout, so it needs no sibling row: the exit
 *   code's explanation and "Done" stand in for an empty stdout only, and the persisted-output note shows in verbose mode
 *   alone (docs/adr/0002).
 * - `notRead`: records hold it, the renderer never reads it: nothing is drawn from it. Embedding Claude Code's drawing
 *   for such a field alone would make it draw "(No output)".
 */
export const BASH_RESULT_FIELDS = {
  colours: ['stdout'],
  siblingRow: ['stderr', 'bashEditDiff', 'viewedImagePaths'],
  drawnWhole: ['interrupted', 'isImage', 'backgroundTaskId'],
  noRow: ['returnCodeInterpretation', 'noOutputExpected', 'persistedOutputPath', 'persistedOutputSize'],
  notRead: [
    'rawOutputPath',
    'backgroundOutputPath',
    'backgroundedByUser',
    'backgroundedByTurnAbort',
    'backgroundedByPlugin',
    'backgroundedToDeliverMessage',
    'backgroundedForAgentReport',
    'timedOutAfterMs',
    'subagentCapApplied',
    'backgroundCwdHint',
    'backgroundEndsWithFinalResponse',
    'backgroundWakesOwner',
    'dangerouslyDisableSandbox',
    'structuredContent',
    'stdoutHoldsOutputEnd',
    'memoryLimitNote',
    'triggeredNote',
    'staleReadFileStateHint',
    'ghRateLimitHint',
    'gitOperation',
    'hiddenRunFailure',
    'backgroundLimitMs',
    'backgroundedAfterJob',
    'exitMeaning',
    'savedMemories',
  ],
}

/**
 * The role of a field of a Bash result record.
 *
 * Called by scripts/check-claude-code.mjs, for each field the renderer reads and each key a record holds.
 *
 * @param {string} field - A key of a Bash result record.
 * @returns {'colours' | 'siblingRow' | 'drawnWhole' | 'noRow' | 'notRead' | undefined} the role, or undefined for a field this table does not know
 * @example
 * roleOf('bashEditDiff') // => 'siblingRow'
 * roleOf('someNewField') // => undefined
 */
export const roleOf = field => {
  for (const [role, fields] of Object.entries(BASH_RESULT_FIELDS)) {
    if (fields.includes(field)) return /** @type {'colours' | 'siblingRow' | 'drawnWhole' | 'noRow' | 'notRead'} */ (role)
  }
  return undefined
}
