import { LITERAL_DOLLAR, LITERAL_LEFT_BRACE, LITERAL_RIGHT_BRACE } from '../constants'

/**
 * Turns the `$`, `{` and `}` that {@link parseCommands} marked as text back into plain characters.
 *
 * Why it exists: a `$` in single quotes, or after a backslash, is text for the shell that read it, so it is kept apart from the
 * `$` of a variable while a command is judged; a quoted `{` or `}` is kept apart from the braces of a brace expansion the same
 * way. Text that another interpreter reads again (the line given to `bash -c`, the words of `eval`, a script) has to
 * start with its own characters, and so does the path a refusal names. Called by {@link findShellWrite}.
 *
 * @param text - Words or a path that the lexer returned.
 * @returns The text with each marked character written as itself.
 * @example
 * restoreLiterals(`echo ${LITERAL_DOLLAR}HOME > TODOS.md`) // => "echo $HOME > TODOS.md"
 * restoreLiterals(`${LITERAL_LEFT_BRACE}a,b${LITERAL_RIGHT_BRACE}.md`) // => "{a,b}.md"
 */
export function restoreLiterals(text: string): string {
  return text
    .replaceAll(LITERAL_DOLLAR, () => '$')
    .replaceAll(LITERAL_LEFT_BRACE, () => '{')
    .replaceAll(LITERAL_RIGHT_BRACE, () => '}')
}
