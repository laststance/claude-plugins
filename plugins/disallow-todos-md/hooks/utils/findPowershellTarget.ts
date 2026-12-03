import {
  POWERSHELL_DOWNLOADERS,
  POWERSHELL_PATH_PARAMETERS,
  POWERSHELL_VALUE_PARAMETERS,
  POWERSHELL_WRITERS,
} from '../constants'
import { isProtectedPath } from './isProtectedPath'

/**
 * Finds the protected file that a PowerShell cmdlet writes: the value of its path parameter (`-Path`, `-FilePath`,
 * `-LiteralPath`, `-Name`, `-OutFile`) or, for a writer, its first positional word.
 *
 * Why it exists: `Set-Content TODOS.md 'x'` and `'x' | Out-File -FilePath TODOS.md` write the file without
 * a redirection. The text a cmdlet writes (`-Value`, the second positional word) is not a file, so
 * `Add-Content notes.txt TODOS.md` is left alone. A path parameter takes a list: `-Path notes.md,TODOS.md` writes both.
 * Called by {@link findShellWrite}.
 *
 * @param commandName - The cmdlet or alias, lower case.
 * @param argumentWords - The words after the cmdlet's name, quotes already removed.
 * @returns
 * - The path, as it was spelled, whose file name is protected and is written
 * - `undefined` for a program that is not a writer, and when the file written has another name
 * @example
 * findPowershellTarget('set-content', ['TODOS.md', 'x']) // => "TODOS.md"
 * findPowershellTarget('out-file', ['-Encoding', 'utf8', '-FilePath:docs\\todo.md']) // => "docs\\todo.md"
 * findPowershellTarget('add-content', ['notes.txt', 'TODOS.md']) // => undefined
 */
export function findPowershellTarget(commandName: string, argumentWords: readonly string[]): string | undefined {
  const isWriter = POWERSHELL_WRITERS.has(commandName)
  if (!isWriter && !POWERSHELL_DOWNLOADERS.has(commandName)) return undefined

  let positionalCount = 0
  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''

    // A parameter, with its value after a colon (`-Path:TODOS.md`) or in the next word
    if (word.length > 1 && word.startsWith('-')) {
      const colonIndex = word.indexOf(':')
      const parameterName = (colonIndex === -1 ? word : word.slice(0, colonIndex)).slice(1).toLowerCase()
      const isPathParameter = POWERSHELL_PATH_PARAMETERS.has(parameterName)
      let value = colonIndex === -1 ? undefined : word.slice(colonIndex + 1)
      if (value === undefined && (isPathParameter || POWERSHELL_VALUE_PARAMETERS.has(parameterName))) {
        value = argumentWords[index + 1]
        index += 1
      }
      const protectedInList = isPathParameter && value !== undefined ? findProtectedInList(value) : undefined
      if (protectedInList !== undefined) return protectedInList
      continue
    }

    // A writer's first positional word is its path; the ones after it are what it writes
    const protectedFirstWord = isWriter && positionalCount === 0 ? findProtectedInList(word) : undefined
    if (protectedFirstWord !== undefined) return protectedFirstWord
    positionalCount += 1
  }

  return undefined
}

/** PowerShell takes a list of paths written with commas (`notes.md,TODO.md`): each one is a path of its own. */
function findProtectedInList(paths: string): string | undefined {
  return paths.split(',').find(isProtectedPath)
}
