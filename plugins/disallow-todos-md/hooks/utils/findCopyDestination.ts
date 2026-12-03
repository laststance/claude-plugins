import { COPY_FLAGS_WITH_VALUE, POWERSHELL_DESTINATION_PARAMETERS, RSYNC_FLAGS_WITH_VALUE } from '../constants'
import { isFlagClusterWith } from './isFlagClusterWith'
import { baseName } from './baseName'
import { isDirectoryLike } from './isDirectoryLike'
import { isProtectedPath } from './isProtectedPath'

const TARGET_DIRECTORY_PREFIX = '--target-directory='

/**
 * Finds the protected file that a `cp`, `mv`, `ln` or `install` (also `git mv`, `Copy-Item`, `Move-Item`, `Rename-Item`) would create or replace.
 *
 * Why it exists: the rule is about the name the file ends up with. `cp notes.md TODOS.md` creates
 * it, while `mv TODOS.md old.md` moves it away from the name and is allowed. A destination spelled as a
 * directory (`docs/`, `.`, `-t docs`) or several sources give each source's own name, so
 * `cp /tmp/TODOS.md .` creates it too. A plain word with no extension (`docs`) may be a directory that only the file
 * system knows, so a protected source copied or moved to one is refused as well: `mv TODOS.md BACKLOG.md` runs and
 * `mv TODOS.md archive` does not. Called by {@link findShellWrite}.
 *
 * @param commandName - The program, lower case. `ln` with one operand links it into the working directory under its own name; `install -d` makes directories and writes no file.
 * @param argumentWords - The words after the program's name, quotes already removed.
 * @returns
 * - The path, as it was spelled, whose file name is protected and would be written
 * - `undefined` when every file written has another name
 * @example
 * findCopyDestination('cp', ['notes.md', 'TODOS.md']) // => "TODOS.md"
 * findCopyDestination('mv', ['TODOS.md', 'docs/backlog.md']) // => undefined
 * findCopyDestination('cp', ['/tmp/TODOS.md', '.']) // => "/tmp/TODOS.md"
 * findCopyDestination('ln', ['-s', '../TODOS.md']) // => "../TODOS.md"
 */
export function findCopyDestination(commandName: string, argumentWords: readonly string[]): string | undefined {
  const operands: string[] = []
  let targetDirectory: string | undefined
  let namedDestination: string | undefined
  let isMakingDirectories = false
  let isOptionsEnded = false

  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''

    // `--` ends the flags; a lone `-` is an operand
    if (!isOptionsEnded && word === '--') {
      isOptionsEnded = true
      continue
    }
    if (isOptionsEnded || word.length <= 1 || !word.startsWith('-')) {
      operands.push(word)
      continue
    }

    // A flag: `-t DIR` (also `-vt DIR` and `-tDIR`) and `-Destination DIR` name where the sources land; the rest only
    // matter when they take a value. rsync's `-t` keeps times and takes none, and its own flags take other values.
    const isRsync = commandName === 'rsync'
    if (!isRsync && ((isFlagClusterWith(word, 't') && word.endsWith('t')) || word === '--target-directory')) {
      targetDirectory = argumentWords[index + 1]
      index += 1
    } else if (!isRsync && /^-t[^-]/.test(word)) {
      targetDirectory = word.slice(2)
    } else if (word.startsWith(TARGET_DIRECTORY_PREFIX)) {
      targetDirectory = word.slice(TARGET_DIRECTORY_PREFIX.length)
    } else if (POWERSHELL_DESTINATION_PARAMETERS.has(word.toLowerCase())) {
      namedDestination = argumentWords[index + 1]
      index += 1
    } else if (commandName === 'install' && (word === '-d' || word === '--directory')) {
      isMakingDirectories = true
    } else if ((isRsync ? RSYNC_FLAGS_WITH_VALUE : COPY_FLAGS_WITH_VALUE).has(word)) {
      index += 1
    }
  }

  // `install -d` creates directories, not files
  if (isMakingDirectories) return undefined

  let sources: string[]
  let destination: string | undefined
  if (targetDirectory !== undefined) {
    sources = operands
    destination = targetDirectory
  } else if (namedDestination !== undefined) {
    sources = operands
    destination = namedDestination
  } else if (operands.length >= 2) {
    sources = operands.slice(0, -1)
    destination = operands[operands.length - 1]
  } else if (commandName === 'ln' && operands.length === 1) {
    // `ln /path/to/file` links it into the working directory
    sources = operands
    destination = '.'
  } else {
    return undefined
  }
  if (destination === undefined) return undefined

  // Into a directory, each file keeps its source's name; onto a plain word, the destination's name is the file's
  const isIntoDirectory = targetDirectory !== undefined || sources.length > 1 || isDirectoryLike(destination)
  if (isIntoDirectory) return sources.find(isProtectedPath)

  // A plain word that has no extension may be a directory that only the file system knows, and then the file keeps its name in it
  const mayBeDirectory = !baseName(destination).includes('.')
  return (mayBeDirectory ? [destination, ...sources] : [destination]).find(isProtectedPath)
}
