import { ASSIGNMENT_WORD } from '../constants'
import type { ShellDialect } from '../constants'
import { expandVariables } from './expandVariables'

/** PowerShell's `$name=value`, written without spaces: the shell reads it as one word. */
const POWERSHELL_JOINED_ASSIGNMENT = /^\$([A-Za-z_]\w*)=(.*)$/

/** The first word of PowerShell's `$name = value`, written with spaces. */
const POWERSHELL_VARIABLE_WORD = /^\$([A-Za-z_]\w*)$/

/**
 * Records the variables a simple command assigns and returns the words that come after the assignments.
 *
 * Why it exists: `FILE=TODOS.md; echo x >> "$FILE"` and `$f = 'TODOS.md'; Add-Content $f x` write the file
 * through a variable, so the rules need its value. Only assignments in the same command line are
 * known. A prefix assignment (`FILE=a cmd`) is treated as lasting, which only ever reads more. Called by
 * {@link findShellWrite} for each command, in order.
 *
 * @param words - The words of one simple command, quotes already removed.
 * @param knownVariables - The assignments so far; this call adds to it.
 * @param dialect - The shell the words are written for.
 * @returns The words after the leading assignments (all of them when there is none).
 * @example
 * const known = new Map<string, string>()
 * takeAssignments(['FILE=TODOS.md', 'cat'], known, 'posix') // => ["cat"], and known holds FILE => "TODOS.md"
 * takeAssignments(['$f', '=', 'TODOS.md'], known, 'powershell') // => [], and known holds f => "TODOS.md"
 */
export function takeAssignments(
  words: readonly string[],
  knownVariables: Map<string, string>,
  dialect: ShellDialect,
): string[] {
  if (dialect === 'powershell') return takePowershellAssignment(words, knownVariables)

  let index = 0
  while (index < words.length && ASSIGNMENT_WORD.test(words[index] ?? '')) {
    const word = words[index] ?? ''
    const equalsIndex = word.indexOf('=')
    const name = word.slice(0, equalsIndex)
    // `NAME+=value` appends to a value that is not known here, so it is not recorded
    if (!name.endsWith('+')) {
      knownVariables.set(name, expandVariables(word.slice(equalsIndex + 1), knownVariables, dialect))
    }
    index += 1
  }

  return words.slice(index)
}

/** PowerShell variables ignore letter case, so they are recorded in lower case. */
function takePowershellAssignment(words: readonly string[], knownVariables: Map<string, string>): string[] {
  const firstWord = words[0] ?? ''

  const joinedAssignment = POWERSHELL_JOINED_ASSIGNMENT.exec(firstWord)
  if (joinedAssignment !== null) {
    const value = expandVariables(joinedAssignment[2] ?? '', knownVariables, 'powershell')
    knownVariables.set((joinedAssignment[1] ?? '').toLowerCase(), value)
    return words.slice(1)
  }

  const variableWord = POWERSHELL_VARIABLE_WORD.exec(firstWord)
  if (variableWord !== null && words[1] === '=') {
    const value = expandVariables(words[2] ?? '', knownVariables, 'powershell')
    knownVariables.set((variableWord[1] ?? '').toLowerCase(), value)
    return words.slice(3)
  }

  return [...words]
}
