/**
 * The colour of a tool row's dot, as Claude Code draws it: `error` for a call that errored or was interrupted, else
 * `inactive` (grey) until the call has a result and `success` (green) once it has one.
 *
 * Read from the result, as Claude Code reads it (seen on 2.1.350), not from `isRunning`: a call with no result yet is grey
 * whether it runs or not. Called by the `ToolUse` hook for a standalone row and a `show_code` panel, and for each grouped
 * row.
 *
 * @param props - The row's props.
 * @returns the theme colour of the dot
 * @example
 * dotColourOf({ isErrored: false, isInterrupted: false, output: undefined }) // => 'inactive'
 * dotColourOf({ isErrored: false, isInterrupted: false, output: { stdout: 'a' } }) // => 'success'
 * dotColourOf({ isErrored: false, isInterrupted: true, output: undefined }) // => 'error'
 */
export const dotColourOf = (props: { isErrored: boolean; isInterrupted: boolean; output?: unknown }) =>
  props.isErrored || props.isInterrupted ? 'error' : props.output === undefined ? 'inactive' : 'success'
