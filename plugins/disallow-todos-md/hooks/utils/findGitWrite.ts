import { GIT_FLAGS_WITH_VALUE, GIT_OUTPUT_SUBCOMMANDS } from '../constants'
import { findCopyDestination } from './findCopyDestination'
import { isFlagClusterWith } from './isFlagClusterWith'
import { isProtectedPath } from './isProtectedPath'

/**
 * Finds the protected file that a `git` command writes: the destination of `git mv`, and the file a subcommand's
 * `--output=FILE` (`git diff`, `git log`, `git show`, `git format-patch`) saves its text to.
 *
 * Why it exists: `git rm TODOS.md` and `git mv TODOS.md docs/backlog.md` are how an agent migrates the file,
 * while `git mv notes.md TODOS.md` creates it and `git diff --output=TODOS.md` fills it. `git mv` is read like `mv`,
 * so moving a file away from the name is allowed and moving one onto it is not; with `-n` or `--dry-run` it moves
 * nothing. Called by {@link findShellWrite} for the `git` program.
 *
 * @param argumentWords - The words after `git`, quotes already removed, global flags such as `-C dir` included.
 * @returns
 * - The path, as it was spelled, that `git mv` would write under a protected name, or that `--output` of `git diff`, `git log`, `git show` and the like names
 * - `undefined` for every other subcommand (`rm`, `add`, `commit`, `show`, …), for a dry run and for a move to another name
 * @example
 * findGitWrite(['mv', 'notes.md', 'TODOS.md']) // => "TODOS.md"
 * findGitWrite(['diff', '--output=TODOS.md']) // => "TODOS.md"
 * findGitWrite(['-C', 'repo', 'mv', 'TODOS.md', 'BACKLOG.md']) // => undefined
 * findGitWrite(['mv', '-n', 'notes.md', 'TODOS.md']) // => undefined
 * findGitWrite(['grep', '--', '--output=TODOS.md']) // => undefined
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

  const subcommandWords = argumentWords.slice(index + 1)

  if (argumentWords[index] === 'mv') {
    // `git mv -n a b` only shows what it would move
    const isDryRun = subcommandWords.some(word => word === '--dry-run' || isFlagClusterWith(word, 'n'))
    return isDryRun ? undefined : findCopyDestination('mv', subcommandWords)
  }

  // `git diff --output=FILE` and `--output FILE` save the text to a file; what follows `--` is a path, not a flag
  if (!GIT_OUTPUT_SUBCOMMANDS.has(argumentWords[index] ?? '')) return undefined
  for (let wordIndex = 0; wordIndex < subcommandWords.length; wordIndex += 1) {
    const word = subcommandWords[wordIndex] ?? ''
    if (word === '--') break
    const outputFile = word.startsWith('--output=') ? word.slice('--output='.length) : word === '--output' ? subcommandWords[wordIndex + 1] : undefined
    if (outputFile !== undefined && isProtectedPath(outputFile)) return outputFile
  }

  return undefined
}
