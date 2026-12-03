import { MAX_EXPANDED_WORD_CHARS } from '../constants'
import type { ShellDialect } from '../constants'

/** `$NAME` and `${NAME}`, the way a variable is written in both shells. */
const VARIABLE_REFERENCE = /\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g

/**
 * Replaces the variables of a word with the values that earlier parts of the same command line assigned.
 *
 * Why it exists: `FILE=TODOS.md; echo x >> "$FILE"` writes TODOS.md all the same. Only what the command
 * line itself assigned is known; a variable set anywhere else is left as it was written. A word grows by
 * {@link MAX_EXPANDED_WORD_CHARS} characters at most: past that, the rest of its variables stay as written, so
 * `A=$A$A` repeated thirty times cannot ask for gigabytes. Called by {@link findShellWrite} for every word and
 * every redirection target, and by {@link takeAssignments} for every value.
 *
 * @param word - A word of a command, quotes already removed.
 * @param knownVariables - The assignments seen so far, by name (lower case for PowerShell, whose variables ignore case).
 * @param dialect - The shell the word is written for.
 * @returns The word with each known variable replaced by its value, up to the limit.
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
  let addedChars = 0

  return word.replace(VARIABLE_REFERENCE, (reference: string, bracedName?: string, bareName?: string) => {
    const name = bracedName ?? bareName ?? ''
    // A PowerShell variable is the same one in any letter case
    const key = dialect === 'powershell' ? name.toLowerCase() : name
    const value = knownVariables.get(key)
    if (value === undefined) return reference

    // Once the word has grown as far as it may, a variable stays as it was written
    addedChars += value.length
    return addedChars > MAX_EXPANDED_WORD_CHARS ? reference : value
  })
}
