import type { ShellDialect } from '../constants'

/** `$NAME` and `${NAME}`, the way a variable is written in both shells. */
const VARIABLE_REFERENCE = /\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g

/**
 * Replaces the variables of a word with the values that earlier parts of the same command line assigned.
 *
 * Why it exists: `FILE=TODOS.md; echo x >> "$FILE"` writes TODOS.md all the same. Only what the command
 * line itself assigned is known; a variable set anywhere else is left as it was written. Called by
 * {@link findShellWrite} for every word and every redirection target.
 *
 * @param word - A word of a command, quotes already removed.
 * @param knownVariables - The assignments seen so far, by name (lower case for PowerShell, whose variables ignore case).
 * @param dialect - The shell the word is written for.
 * @returns The word with each known variable replaced by its value.
 * @example
 * expandVariables('$FILE', new Map([['FILE', 'TODOS.md']]), 'posix') // => "TODOS.md"
 * expandVariables('${DIR}/todo.md', new Map([['DIR', 'docs']]), 'posix') // => "docs/todo.md"
 * expandVariables('$OTHER', new Map(), 'posix') // => "$OTHER"
 */
export function expandVariables(
  word: string,
  knownVariables: ReadonlyMap<string, string>,
  dialect: ShellDialect,
): string {
  return word.replace(VARIABLE_REFERENCE, (reference: string, bracedName?: string, bareName?: string) => {
    const name = bracedName ?? bareName ?? ''
    // A PowerShell variable is the same one in any letter case
    const key = dialect === 'powershell' ? name.toLowerCase() : name
    return knownVariables.get(key) ?? reference
  })
}
