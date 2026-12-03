import { LITERAL_DOLLAR } from '../constants'

/**
 * Turns the `$` that {@link parseCommands} marked as text back into a plain `$`.
 *
 * Why it exists: a `$` in single quotes, or after a backslash, is text for the shell that read it, so it is kept apart from the
 * `$` of a variable while a command is judged. Text that another interpreter reads again (the line given to `bash -c`, the
 * words of `eval`, a script) has to start with its own `$`, and so does the path a refusal names. Called by {@link findShellWrite}.
 *
 * @param text - Words or a path that the lexer returned.
 * @returns The text with each marked `$` written as `$`.
 * @example
 * restoreDollars(`echo ${LITERAL_DOLLAR}HOME > TODOS.md`) // => "echo $HOME > TODOS.md"
 */
export function restoreDollars(text: string): string {
  return text.replaceAll(LITERAL_DOLLAR, () => '$')
}
