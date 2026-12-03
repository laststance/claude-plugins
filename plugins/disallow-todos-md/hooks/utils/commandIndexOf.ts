import { ASSIGNMENT_WORD, COMMAND_WRAPPERS, DURATION_WORD, RESERVED_WORDS, WRAPPER_OPERANDS } from '../constants'
import { commandNameOf } from './commandNameOf'

/**
 * Finds the word that is the program a simple command runs, past the words that only lead up to it:
 * assignments (`FILE=x`), keywords (`then`, `!`) and wrappers (`sudo -u root`, `env A=1`, `timeout 5`, `xargs -I{}`).
 *
 * Why it exists: `sudo tee -a TODOS.md` and `tee -a TODOS.md` write the same file, so the rules must
 * look at `tee`, not at `sudo`. Called by {@link findShellWrite} for each command of a command line.
 *
 * @param words - The words of one simple command, quotes already removed.
 * @returns
 * - The index of the program's word in `words`
 * - `-1` when no word runs a program (a bare redirection, an assignment, a keyword)
 * @example
 * commandIndexOf(['sudo', '-u', 'root', 'tee', '-a', 'TODOS.md']) // => 3
 * commandIndexOf(['timeout', '5', 'bash', '-c', 'x']) // => 2
 * commandIndexOf(['FILE=a.md']) // => -1
 */
export function commandIndexOf(words: readonly string[]): number {
  let index = 0

  while (index < words.length) {
    const word = words[index] ?? ''

    // Keywords and assignments lead up to the command and run nothing themselves
    if (RESERVED_WORDS.has(word) || ASSIGNMENT_WORD.test(word)) {
      index += 1
      continue
    }

    const wrapperName = commandNameOf(word)
    const flagsWithValue = COMMAND_WRAPPERS.get(wrapperName)
    // Not a wrapper: this word is the program
    if (flagsWithValue === undefined) return index

    index += 1
    let isDurationExpected = wrapperName === 'timeout'
    let isOptionsEnded = false
    // The wrapper's own flags, assignments and duration come before the program it runs
    while (index < words.length) {
      const wrapperWord = words[index] ?? ''
      // `--` ends the flags; what follows is not read as one, a duration and assignments excepted
      if (!isOptionsEnded && wrapperWord === '--') {
        isOptionsEnded = true
        index += 1
        continue
      }
      if (!isOptionsEnded && wrapperWord.length > 1 && wrapperWord.startsWith('-')) {
        index += flagsWithValue.has(wrapperWord) ? 2 : 1
        continue
      }
      if (ASSIGNMENT_WORD.test(wrapperWord)) {
        index += 1
        continue
      }
      if (isDurationExpected && DURATION_WORD.test(wrapperWord)) {
        isDurationExpected = false
        index += 1
        continue
      }
      break
    }
    // A wrapper like `flock FILE program` takes operands of its own before the program
    index += WRAPPER_OPERANDS.get(wrapperName) ?? 0
  }

  return -1
}
