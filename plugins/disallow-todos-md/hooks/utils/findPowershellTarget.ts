import {
  POWERSHELL_DOWNLOADERS,
  POWERSHELL_PATH_PARAMETERS,
  POWERSHELL_SWITCH_PARAMETERS,
  POWERSHELL_VALUE_PARAMETERS,
  POWERSHELL_WRITERS,
} from '../constants'
import { isProtectedPath } from './isProtectedPath'

/** What a parameter written with a dash is: a path the cmdlet writes, a value that is not one, or a switch with no value. */
type ParameterKind = 'path' | 'value' | 'switch' | 'unknown'

/**
 * Finds the protected file that a PowerShell cmdlet writes: the value of its path parameter (`-Path`, `-FilePath`,
 * `-LiteralPath`, `-Name`, `-OutFile`, or an abbreviation such as `-Pa` or `-o`) or, for a writer given no path
 * parameter, its first positional word.
 *
 * Why it exists: `Set-Content TODOS.md 'x'` and `'x' | Out-File -FilePath TODOS.md` write the file without
 * a redirection. The text a cmdlet writes (`-Value`, the second positional word) is not a file, so
 * `Add-Content notes.txt TODOS.md` is left alone, and so is the word after a path parameter that already gave the path
 * (`Set-Content -Path out.md TODOS.md`). A path parameter takes a list, also written with blanks after the commas:
 * `-Path notes.md, TODOS.md` and `Set-Content notes.md,TODOS.md` write both. Called by {@link findShellWrite}.
 *
 * @param commandName - The cmdlet or alias, lower case.
 * @param argumentWords - The words after the cmdlet's name, quotes already removed.
 * @returns
 * - The path, as it was spelled, whose file name is protected and is written
 * - `undefined` for a program that is not a writer, and when the file written has another name
 * @example
 * findPowershellTarget('set-content', ['TODOS.md', 'x']) // => "TODOS.md"
 * findPowershellTarget('out-file', ['-Encoding', 'utf8', '-FilePath:docs\\todo.md']) // => "docs\\todo.md"
 * findPowershellTarget('set-content', ['notes.md,', 'TODO.md', '-Value', 'x']) // => "TODO.md"
 * findPowershellTarget('add-content', ['notes.txt', 'TODOS.md']) // => undefined
 * findPowershellTarget('set-content', ['-Path', 'out.md', 'TODOS.md']) // => undefined
 * findPowershellTarget('set-content', ['-WhatIf', 'TODOS.md', 'x']) // => undefined
 */
export function findPowershellTarget(commandName: string, argumentWords: readonly string[]): string | undefined {
  const isWriter = POWERSHELL_WRITERS.has(commandName)
  if (!isWriter && !POWERSHELL_DOWNLOADERS.has(commandName)) return undefined

  const words = joinCommaLists(argumentWords)
  // `-WhatIf` (or an abbreviation of it) shows what the cmdlet would do and writes nothing
  if (words.some(isWhatIfParameter)) return undefined
  let positionalCount = 0
  let hasBoundPath = false

  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? ''

    // A parameter, with its value after a colon (`-Path:TODOS.md`) or in the next word
    if (word.length > 1 && word.startsWith('-')) {
      const colonIndex = word.indexOf(':')
      const parameterName = (colonIndex === -1 ? word : word.slice(0, colonIndex)).slice(1).toLowerCase()
      const kind = classifyParameter(parameterName)
      let value = colonIndex === -1 ? undefined : word.slice(colonIndex + 1)
      if (value === undefined && (kind === 'path' || kind === 'value')) {
        value = words[index + 1]
        index += 1
      }
      if (kind === 'path' && value !== undefined) {
        hasBoundPath = true
        const protectedInList = findProtectedInList(value)
        if (protectedInList !== undefined) return protectedInList
      }
      continue
    }

    // A writer's first positional word is its path, unless a parameter gave the path; the ones after it are what it writes
    if (isWriter && positionalCount === 0 && !hasBoundPath) {
      const protectedFirstWord = findProtectedInList(word)
      if (protectedFirstWord !== undefined) return protectedFirstWord
    }
    positionalCount += 1
  }

  return undefined
}

/**
 * Tells what a parameter is from its name, which PowerShell lets be shortened to anything that is not ambiguous.
 * An exact name settles it; otherwise a prefix of a path parameter is one (read with its value, the safe side),
 * and a prefix of a value parameter or a switch is that.
 */
function classifyParameter(parameterName: string): ParameterKind {
  if (POWERSHELL_PATH_PARAMETERS.has(parameterName)) return 'path'
  if (POWERSHELL_VALUE_PARAMETERS.has(parameterName)) return 'value'
  if (POWERSHELL_SWITCH_PARAMETERS.has(parameterName)) return 'switch'
  if (parameterName === '') return 'unknown'

  const isPrefixOf = (names: ReadonlySet<string>) => [...names].some(name => name.startsWith(parameterName))
  if (isPrefixOf(POWERSHELL_PATH_PARAMETERS)) return 'path'
  if (isPrefixOf(POWERSHELL_VALUE_PARAMETERS)) return 'value'
  if (isPrefixOf(POWERSHELL_SWITCH_PARAMETERS)) return 'switch'
  return 'unknown'
}

/** Tells whether a word is `-WhatIf`, or an abbreviation of it, that is not switched off with `:$false`. */
function isWhatIfParameter(word: string): boolean {
  if (word.length < 3 || !word.startsWith('-')) return false

  const colonIndex = word.indexOf(':')
  const parameterName = (colonIndex === -1 ? word : word.slice(0, colonIndex)).slice(1).toLowerCase()
  // `-Wh` is the shortest that no other parameter of the cmdlets here starts
  if (parameterName.length < 2 || !'whatif'.startsWith(parameterName)) return false

  const value = colonIndex === -1 ? '' : word.slice(colonIndex + 1).toLowerCase()
  return value !== '$false' && value !== '0'
}

/** Joins the words of a list written with blanks after its commas (`a.md, b.md`) back into one word each, `a.md,b.md`. */
function joinCommaLists(words: readonly string[]): string[] {
  const joinedWords: string[] = []
  // The parts of the word being built: joined once when it ends, so that a very long list costs time in proportion to its length
  let parts: string[] = []

  for (const word of words) {
    const previousPart = parts[parts.length - 1]
    const continuesList = previousPart !== undefined && (previousPart.endsWith(',') || word.startsWith(','))
    if (!continuesList && parts.length > 0) {
      joinedWords.push(parts.join(''))
      parts = []
    }
    parts.push(word)
  }
  if (parts.length > 0) joinedWords.push(parts.join(''))

  return joinedWords
}

/** PowerShell takes a list of paths written with commas (`notes.md,TODO.md`): each one is a path of its own. */
function findProtectedInList(paths: string): string | undefined {
  return paths.split(',').find(isProtectedPath)
}
