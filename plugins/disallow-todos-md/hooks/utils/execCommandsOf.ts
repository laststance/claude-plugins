/** The flags of `find` that start a command it runs for each file it finds. */
const EXEC_FLAGS: ReadonlySet<string> = new Set(['-exec', '-execdir', '-ok', '-okdir'])

/**
 * Picks out the commands that `find` runs: the words after `-exec`, `-execdir`, `-ok` or `-okdir` up to the `;` or `+` that ends them.
 *
 * Why it exists: `find . -name '*.md' -exec sh -c 'echo x >> TODOS.md' \;` writes the file from inside `find`, which is a
 * wrapper of the commands it is given. Called by {@link findShellWrite} for the `find` program.
 *
 * @param argumentWords - The words after `find`, quotes already removed (`\;` is the word `;`).
 * @returns The words of each command `find` runs, in the order they are written; the `{}` placeholder is left as it is.
 * @example
 * execCommandsOf(['.', '-name', 'a', '-exec', 'tee', '-a', 'TODOS.md', ';']) // => [["tee", "-a", "TODOS.md"]]
 * execCommandsOf(['.', '-delete']) // => []
 */
export function execCommandsOf(argumentWords: readonly string[]): string[][] {
  const commands: string[][] = []

  for (let index = 0; index < argumentWords.length; index += 1) {
    if (!EXEC_FLAGS.has(argumentWords[index] ?? '')) continue

    const words: string[] = []
    index += 1
    while (index < argumentWords.length && argumentWords[index] !== ';' && argumentWords[index] !== '+') {
      words.push(argumentWords[index] ?? '')
      index += 1
    }
    if (words.length > 0) commands.push(words)
  }

  return commands
}
