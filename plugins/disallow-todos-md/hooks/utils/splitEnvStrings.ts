import { commandNameOf } from './commandNameOf'

/**
 * Replaces the string that `env -S` takes by the words it splits into.
 *
 * Why it exists: `env -S 'tee -a TODOS.md'` runs `tee -a TODOS.md`, but as one word the string looks like a
 * program with a strange name. A command that has no `env` in it is returned as it is. Called by {@link findShellWrite} for each command.
 *
 * @param words - The words of one simple command, quotes already removed.
 * @returns The words, with the word after `-S` or `--split-string` split at its blanks.
 * @example
 * splitEnvStrings(['env', '-S', 'tee -a TODOS.md']) // => ["env", "tee", "-a", "TODOS.md"]
 * splitEnvStrings(['tee', 'TODOS.md']) // => ["tee", "TODOS.md"]
 */
export function splitEnvStrings(words: readonly string[]): string[] {
  if (!words.some(word => commandNameOf(word) === 'env')) return [...words]

  const result: string[] = []
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? ''
    const next = words[index + 1]
    if ((word === '-S' || word === '--split-string') && next !== undefined) {
      result.push(...next.split(/\s+/).filter(part => part !== ''))
      index += 1
    } else {
      result.push(word)
    }
  }
  return result
}
