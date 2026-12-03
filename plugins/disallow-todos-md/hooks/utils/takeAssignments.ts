import { ASSIGNMENT_BUILTINS, ASSIGNMENT_WORD } from '../constants'
import type { ShellDialect } from '../constants'
import { expandVariables } from './expandVariables'
import { isProtectedPath } from './isProtectedPath'

/** PowerShell's `$name=value`, written without spaces: the shell reads it as one word. */
const POWERSHELL_JOINED_ASSIGNMENT = /^\$([A-Za-z_]\w*)=(.*)$/

/** The first word of PowerShell's `$name = value`, written with spaces. */
const POWERSHELL_VARIABLE_WORD = /^\$([A-Za-z_]\w*)$/

/**
 * Records the variables a simple command assigns and returns the words that come after the assignments.
 *
 * Why it exists: `FILE=TODOS.md; echo x >> "$FILE"` and `$f = 'TODOS.md'; Add-Content $f x` write the file
 * through a variable, so the rules need its value. Only assignments in the same command line are known.
 * What lasts is what a command that is nothing but assignments sets (`FILE=a`, `export FILE=a`, `declare FILE=a`);
 * `FILE=a cmd` sets it for `cmd` alone, as in the shell, and `$FILE` in that same command still has the old value.
 * A `for FILE in a b; do …` loop binds its variable too (to its first protected value, else its first one).
 * Called by {@link findShellWrite} for each command, in order.
 *
 * @param words - The words of one simple command, quotes already removed.
 * @param knownVariables - The assignments so far; this call adds to it.
 * @param dialect - The shell the words are written for.
 * @returns The words after the leading assignments (all of them when there is none).
 * @example
 * const known = new Map<string, string>()
 * takeAssignments(['FILE=TODOS.md'], known, 'posix') // => [], and known holds FILE => "TODOS.md"
 * takeAssignments(['export', 'DIR=docs'], known, 'posix') // => [], and known holds DIR => "docs"
 * takeAssignments(['FILE=a.md', 'cat'], known, 'posix') // => ["cat"], and known keeps what FILE held
 * takeAssignments(['$f', '=', 'TODOS.md'], known, 'powershell') // => [], and known holds f => "TODOS.md"
 */
export function takeAssignments(
  words: readonly string[],
  knownVariables: Map<string, string>,
  dialect: ShellDialect,
): string[] {
  if (dialect === 'powershell') return takePowershellAssignment(words, knownVariables)

  // `export FILE=x`, `declare -g FILE=x`: the assignment words follow the builtin and its flags
  if (ASSIGNMENT_BUILTINS.has(words[0] ?? '')) {
    for (const word of words.slice(1)) {
      if (ASSIGNMENT_WORD.test(word)) recordAssignment(word, knownVariables, dialect)
    }
    return []
  }

  // `for FILE in TODOS.md; do …`: the loop variable stands for the first value that is protected, else for the first value
  if (words[0] === 'for' && words[2] === 'in' && /^[A-Za-z_]\w*$/.test(words[1] ?? '')) {
    const values = words.slice(3)
    knownVariables.set(words[1] ?? '', values.find(isProtectedPath) ?? values[0] ?? '')
    return [...words]
  }

  let index = 0
  const assignments: string[] = []
  while (index < words.length && ASSIGNMENT_WORD.test(words[index] ?? '')) {
    assignments.push(words[index] ?? '')
    index += 1
  }

  // A command that has a program after its assignments sets them for that program only
  if (index >= words.length) {
    for (const assignment of assignments) recordAssignment(assignment, knownVariables, dialect)
  }

  return words.slice(index)
}

/** Remembers the value of one `NAME=value` word; `NAME+=value` appends to a value that is not known here, so it is not remembered. */
function recordAssignment(word: string, knownVariables: Map<string, string>, dialect: ShellDialect): void {
  const equalsIndex = word.indexOf('=')
  const name = word.slice(0, equalsIndex)
  if (name.endsWith('+')) return
  knownVariables.set(name, expandVariables(word.slice(equalsIndex + 1), knownVariables, dialect))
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
