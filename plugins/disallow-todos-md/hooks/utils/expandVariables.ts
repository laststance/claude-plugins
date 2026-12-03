import { MAX_EXPANDED_WORD_CHARS } from '../constants'
import type { ShellDialect } from '../constants'

/**
 * `$NAME`, `${NAME}`, `${NAME:-default}` (also `-`, `:=` and `=`) and the positional `$1`, `${10}`: the way a
 * variable is written in both shells. Its groups: the braced name, the colon of the operator (the default also covers
 * an empty value), the default (which holds no `$`, so that a row of unclosed openers is read in one pass), the bare name.
 */
const VARIABLE_REFERENCE = /\$(?:\{([A-Za-z_]\w*|\d+)(?:(:?)[-=]([^}$]*))?\}|([A-Za-z_]\w*|\d))/g

/** What a command line may still add to its words and values with the variables it holds: shared by every call of one command line. */
export type ExpansionBudget = { remainingChars: number }

/**
 * Replaces the variables of a word with the values that earlier parts of the same command line assigned.
 *
 * Why it exists: `FILE=TODOS.md; echo x >> "$FILE"` writes TODOS.md all the same. Only what the command
 * line itself assigned is known; a variable set anywhere else is left as it was written, except where the
 * word spells its own default (`${FILE:-TODOS.md}` is `TODOS.md` when `FILE` is not known). A word grows by
 * {@link MAX_EXPANDED_WORD_CHARS} characters at most, and the words of a whole command line by the `budget`: past
 * either, the rest of the variables stay as written, so `A=$A$A` repeated thirty times, or a long value copied into
 * a hundred thousand words, cannot ask for gigabytes. Called by {@link findShellWrite} for every word and every
 * redirection target, and by {@link takeAssignments} for every value.
 *
 * @param word - A word of a command, quotes already removed.
 * @param knownVariables - The assignments seen so far, by name (lower case for PowerShell, whose variables ignore case).
 * @param dialect - The shell the word is written for.
 * @param budget - What the whole command line may still add; this call takes what it adds from it.
 * @returns The word with each known variable replaced by its value, up to the limits.
 * @example
 * expandVariables('$FILE', new Map([['FILE', 'TODOS.md']]), 'posix') // => "TODOS.md"
 * expandVariables('${DIR}/todo.md', new Map([['DIR', 'docs']]), 'posix') // => "docs/todo.md"
 * expandVariables('${OUT:-TODOS.md}', new Map(), 'posix') // => "TODOS.md"
 * expandVariables('$OTHER', new Map(), 'posix') // => "$OTHER"
 */
export function expandVariables(
  word: string,
  knownVariables: ReadonlyMap<string, string>,
  dialect: ShellDialect,
  budget?: ExpansionBudget,
): string {
  // A word with no `$` holds no variable
  if (!word.includes('$')) return word

  let addedChars = 0

  return word.replace(
    VARIABLE_REFERENCE,
    (reference: string, bracedName?: string, colon?: string, defaultValue?: string, bareName?: string) => {
      const name = bracedName ?? bareName ?? ''
      // A PowerShell variable is the same one in any letter case
      const key = dialect === 'powershell' ? name.toLowerCase() : name
      const known = knownVariables.get(key)
      // `${NAME:-x}` also takes `x` for a value that is empty; `${NAME-x}` only for one that is not set
      const isDefaultUsed = known === undefined || (colon === ':' && known === '')
      const value = isDefaultUsed ? defaultValue : known
      if (value === undefined) return reference

      // Once the word, or the command line, has grown as far as it may, a variable stays as it was written
      addedChars += value.length
      if (addedChars > MAX_EXPANDED_WORD_CHARS) return reference
      if (budget !== undefined) {
        if (value.length > budget.remainingChars) return reference
        budget.remainingChars -= value.length
      }
      return value
    },
  )
}
