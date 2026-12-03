/** Used when a rule has no flag that takes a value, so every call does not make a set of its own. */
const NO_FLAGS_WITH_VALUE: ReadonlySet<string> = new Set()

/**
 * Lists the operands of a command: the words left once its flags, and the values of the flags that take one, are taken out.
 *
 * Why it exists: a rule that asks which files a command names must not read `-r ref.md` as a file
 * or `-a` as a name. Called by every rule of {@link findShellWrite} that checks file operands.
 *
 * @param argumentWords - The words after the program's name, quotes already removed.
 * @param flagsWithValue - The flags whose value is the next word, such as `-t` of `touch`.
 * @returns The operands in order. Every word after `--` is an operand, a leading dash included.
 * @example
 * operandsOf(['-a', 'out.log', 'TODOS.md']) // => ["out.log", "TODOS.md"]
 * operandsOf(['-r', 'ref.md', 'a.md'], new Set(['-r'])) // => ["a.md"]
 * operandsOf(['--', '-x']) // => ["-x"]
 */
export function operandsOf(
  argumentWords: readonly string[],
  flagsWithValue: ReadonlySet<string> = NO_FLAGS_WITH_VALUE,
): string[] {
  const operands: string[] = []
  let isOptionsEnded = false

  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''

    // `--` ends the flags
    if (!isOptionsEnded && word === '--') {
      isOptionsEnded = true
      continue
    }
    // A flag is skipped, with its value when the value is the next word (a lone `-` is an operand)
    if (!isOptionsEnded && word.length > 1 && word.startsWith('-')) {
      if (flagsWithValue.has(word)) index += 1
      continue
    }
    operands.push(word)
  }

  return operands
}
