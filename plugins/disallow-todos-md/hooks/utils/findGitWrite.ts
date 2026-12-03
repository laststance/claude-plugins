import { GIT_FLAGS_WITH_VALUE } from '../constants'
import { findCopyDestination } from './findCopyDestination'

/**
 * Finds the protected file that a `git` command writes. Only `git mv` does: it is read like `mv`, so moving a file
 * away from the name is allowed and moving one onto it is not.
 *
 * Why it exists: `git rm TODOS.md` and `git mv TODOS.md docs/backlog.md` are how an agent migrates the file,
 * while `git mv notes.md TODOS.md` creates it. Called by {@link findShellWrite} for the `git` program.
 *
 * @param argumentWords - The words after `git`, quotes already removed, global flags such as `-C dir` included.
 * @returns
 * - The path, as it was spelled, that `git mv` would write under a protected name
 * - `undefined` for every other subcommand (`rm`, `add`, `commit`, `show`, …) and for a move to another name
 * @example
 * findGitWrite(['mv', 'notes.md', 'TODOS.md']) // => "TODOS.md"
 * findGitWrite(['-C', 'repo', 'mv', 'TODOS.md', 'BACKLOG.md']) // => undefined
 * findGitWrite(['rm', 'TODOS.md']) // => undefined
 */
export function findGitWrite(argumentWords: readonly string[]): string | undefined {
  let index = 0

  // Git's own flags come before the subcommand; a few take the next word as their value
  while (index < argumentWords.length) {
    const word = argumentWords[index] ?? ''
    if (!word.startsWith('-')) break
    index += GIT_FLAGS_WITH_VALUE.has(word) ? 2 : 1
  }

  if (argumentWords[index] !== 'mv') return undefined
  return findCopyDestination('mv', argumentWords.slice(index + 1))
}
