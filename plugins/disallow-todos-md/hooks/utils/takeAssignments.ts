import { ASSIGNMENT_BUILTINS, ASSIGNMENT_WORD, MAX_KNOWN_VARIABLES, MAX_VARIABLE_VALUE_CHARS } from '../constants'
import type { ShellDialect } from '../constants'
import { expandVariables } from './expandVariables'
import type { ExpansionBudget } from './expandVariables'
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
 * In PowerShell, `$r = Invoke-WebRequest … -OutFile TODOS.md` captures a command's result: the command is still
 * returned to be read, and the variable is not given a path. At most {@link MAX_KNOWN_VARIABLES} variables are
 * kept (more only when they hold a protected path), each with a value of {@link MAX_VARIABLE_VALUE_CHARS} characters at most (a path is never longer).
 * Called by {@link findShellWrite} for each command, in order.
 *
 * @param words - The words of one simple command, quotes already removed.
 * @param knownVariables - The assignments so far; this call adds to it.
 * @param dialect - The shell the words are written for.
 * @param budget - What the whole command line may still add by replacing variables with their values.
 * @param commandVariables - Where the assignments in front of a program are put (`FILE=a cmd`): the program, and any shell it
 *   starts, sees them for that command alone, and the caller reads them into the lines such a shell is given.
 * @returns The words after the leading assignments (all of them when there is none).
 * @example
 * const known = new Map<string, string>()
 * takeAssignments(['FILE=TODOS.md'], known, 'posix') // => [], and known holds FILE => "TODOS.md"
 * takeAssignments(['export', 'DIR=docs'], known, 'posix') // => [], and known holds DIR => "docs"
 * takeAssignments(['FILE=a.md', 'cat'], known, 'posix') // => ["cat"], and known keeps what FILE held
 * takeAssignments(['$f', '=', 'TODOS.md'], known, 'powershell') // => [], and known holds f => "TODOS.md"
 * takeAssignments(['$r', '=', 'iwr', 'u', '-OutFile', 'TODO.md'], known, 'powershell') // => ["iwr", "u", "-OutFile", "TODO.md"]
 */
export function takeAssignments(
  words: readonly string[],
  knownVariables: Map<string, string>,
  dialect: ShellDialect,
  budget?: ExpansionBudget,
  commandVariables?: Map<string, string>,
): string[] {
  if (dialect === 'powershell') return takePowershellAssignment(words, knownVariables, budget)

  // `export FILE=x`, `declare -g FILE=x`: the assignment words follow the builtin and its flags
  if (ASSIGNMENT_BUILTINS.has(words[0] ?? '')) {
    for (const word of words.slice(1)) {
      if (ASSIGNMENT_WORD.test(word)) recordAssignment(word, knownVariables, dialect, budget)
    }
    return []
  }

  // `for FILE in TODOS.md; do …`: the loop variable stands for the first value that is protected, else for the first value
  if (words[0] === 'for' && words[2] === 'in' && /^[A-Za-z_]\w*$/.test(words[1] ?? '')) {
    const values = words.slice(3)
    rememberVariable(knownVariables, words[1] ?? '', values.find(isProtectedPath) ?? values[0] ?? '')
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
    for (const assignment of assignments) recordAssignment(assignment, knownVariables, dialect, budget)
  } else if (commandVariables !== undefined) {
    for (const assignment of assignments) recordAssignment(assignment, knownVariables, dialect, budget, commandVariables)
  }

  return words.slice(index)
}

/**
 * Keeps one variable, within the limits: a value too long to be a path is kept as empty, and a new name past the
 * count is kept only when it holds a protected path (up to twice the count), so that a command that assigns a hundred
 * thousand plain variables first cannot make the one that matters unknown.
 */
function rememberVariable(knownVariables: Map<string, string>, name: string, value: string): void {
  const isNewName = !knownVariables.has(name)
  if (isNewName && knownVariables.size >= MAX_KNOWN_VARIABLES) {
    if (!isProtectedPath(value) || knownVariables.size >= 2 * MAX_KNOWN_VARIABLES) return
  }
  knownVariables.set(name, value.length > MAX_VARIABLE_VALUE_CHARS ? '' : value)
}

/** Remembers the value of one `NAME=value` word; `NAME+=value` appends to a value that is not known here, so it is not remembered. */
function recordAssignment(
  word: string,
  knownVariables: Map<string, string>,
  dialect: ShellDialect,
  budget: ExpansionBudget | undefined,
  target: Map<string, string> = knownVariables,
): void {
  const equalsIndex = word.indexOf('=')
  const name = word.slice(0, equalsIndex)
  if (name.endsWith('+')) return
  // The value is read with the variables the command saw when it started, wherever it is kept
  rememberVariable(target, name, expandVariables(word.slice(equalsIndex + 1), knownVariables, dialect, budget))
}

/** PowerShell variables ignore letter case, so they are recorded in lower case. */
function takePowershellAssignment(
  words: readonly string[],
  knownVariables: Map<string, string>,
  budget: ExpansionBudget | undefined,
): string[] {
  const firstWord = words[0] ?? ''

  const joinedAssignment = POWERSHELL_JOINED_ASSIGNMENT.exec(firstWord)
  if (joinedAssignment !== null) {
    const variableName = (joinedAssignment[1] ?? '').toLowerCase()
    const value = joinedAssignment[2] ?? ''
    // `$r=Invoke-WebRequest u -OutFile x`: what follows is a command, not a value
    if (words.length > 1) {
      rememberVariable(knownVariables, variableName, '')
      return [value, ...words.slice(1)]
    }
    rememberVariable(knownVariables, variableName, expandVariables(value, knownVariables, 'powershell', budget))
    return []
  }

  const variableWord = POWERSHELL_VARIABLE_WORD.exec(firstWord)
  if (variableWord !== null && words[1] === '=') {
    const variableName = (variableWord[1] ?? '').toLowerCase()
    // `$r = Invoke-WebRequest u -OutFile x`: more than one word after `=` is a command and its arguments
    if (words.length > 3) {
      rememberVariable(knownVariables, variableName, '')
      return words.slice(2)
    }
    rememberVariable(knownVariables, variableName, expandVariables(words[2] ?? '', knownVariables, 'powershell', budget))
    return []
  }

  return [...words]
}
