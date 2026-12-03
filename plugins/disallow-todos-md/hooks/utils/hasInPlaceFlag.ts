import { AWK_COMMANDS, IN_PLACE_EDITORS } from '../constants'

/**
 * Tells whether an editor was asked to rewrite its file operands in place: `sed -i`, `perl -pi`, `ruby -i`, `awk -i inplace`.
 *
 * Why it exists: `sed 's/a/b/' TODOS.md` only prints, `sed -i 's/a/b/' TODOS.md` changes the file, and
 * both name it. Called by {@link findShellWrite} before it looks at an editor's operands.
 *
 * @param commandName - The program, lower case: "sed", "gsed", "perl", "ruby", "awk" or "gawk". Any other name has no such flag.
 * @param argumentWords - The words after the program's name, quotes already removed.
 * @returns
 * - `true` when a flag turns on in-place editing (`-i`, `-i.bak`, `-ni`, `-pi`, `--in-place`, awk's `-i inplace`)
 * - `false` otherwise, `-Mstrict` and the value of `-e` included
 * @example
 * hasInPlaceFlag('sed', ['-i', '', 's/a/b/', 'TODOS.md']) // => true
 * hasInPlaceFlag('perl', ['-pi.bak', '-e', 's/a/b/', 'TODOS.md']) // => true
 * hasInPlaceFlag('sed', ['-n', '1,5p', 'TODOS.md']) // => false
 * hasInPlaceFlag('perl', ['-Mstrict', '-e', '1']) // => false
 */
export function hasInPlaceFlag(commandName: string, argumentWords: readonly string[]): boolean {
  if (AWK_COMMANDS.has(commandName)) return hasAwkInPlaceFlag(argumentWords)

  const valueFlagLetters = IN_PLACE_EDITORS.get(commandName)
  if (valueFlagLetters === undefined) return false

  for (const word of argumentWords) {
    // Flags end at `--`
    if (word === '--') break
    // The long spelling, which GNU sed has
    if (word === '--in-place' || word.startsWith('--in-place=')) return true
    // A short flag or a cluster of them: `i` counts up to the first letter that takes the rest of the word as its value
    if (word.length > 1 && word.startsWith('-') && !word.startsWith('--')) {
      for (const letter of word.slice(1)) {
        if (letter === 'i') return true
        if (valueFlagLetters.includes(letter)) break
      }
    }
  }

  return false
}

/** GNU awk turns it on with `-i inplace` (or `-iinplace`, `--include=inplace`). */
function hasAwkInPlaceFlag(argumentWords: readonly string[]): boolean {
  return argumentWords.some((word, index) => {
    if (word === '-iinplace' || word === '--include=inplace') return true
    return (word === '-i' || word === '--include') && argumentWords[index + 1] === 'inplace'
  })
}
