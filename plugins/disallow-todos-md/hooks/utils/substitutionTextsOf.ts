/**
 * Lists the commands that `$( )` and backticks hold in a text, each one as its own text.
 *
 * Why it exists: the shell runs `$(touch TODO.md)` in the body of `cat <<EOF` before `cat` gets the body, so a heredoc
 * with an unquoted delimiter can write a file while it only looks like data. An escaped `\$(` or `` \` `` is text. Called by
 * {@link parseCommands} for the body of such a heredoc.
 *
 * @param text - The body of a heredoc.
 * @returns The text between each `$(` and its closing parenthesis, and between each pair of backticks, in order. A
 *   substitution that is not closed runs to the end of the text.
 * @example
 * substitutionTextsOf('note: $(touch TODO.md) and `date`') // => ["touch TODO.md", "date"]
 * substitutionTextsOf('\\$(not run)') // => []
 */
export function substitutionTextsOf(text: string): string[] {
  const substitutions: string[] = []
  let index = 0

  while (index < text.length) {
    const character = text.charAt(index)

    // An escaped `$` or backtick is text
    if (character === '\\') {
      index += 2
      continue
    }

    if (character === '$' && text.charAt(index + 1) === '(') {
      const start = index + 2
      let end = start
      let openParentheses = 1
      while (end < text.length && openParentheses > 0) {
        const inner = text.charAt(end)
        if (inner === '\\') {
          end += 2
          continue
        }
        if (inner === '(') openParentheses += 1
        if (inner === ')') openParentheses -= 1
        end += 1
      }
      substitutions.push(text.slice(start, openParentheses === 0 ? end - 1 : end))
      index = end
      continue
    }

    if (character === '`') {
      const start = index + 1
      let end = start
      while (end < text.length && text.charAt(end) !== '`') end += text.charAt(end) === '\\' ? 2 : 1
      substitutions.push(text.slice(start, end))
      index = end + 1
      continue
    }

    index += 1
  }

  return substitutions
}
