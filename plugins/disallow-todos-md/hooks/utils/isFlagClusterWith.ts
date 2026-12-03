/**
 * Tells whether a word is a short flag, or a cluster of short flags, that has a given letter in it: `-c`, `-lc`, `-nf`.
 *
 * Why it exists: `bash -lc`, `git mv -nf` and `curl -sSLO` write several flags in one word. The check is one pass over the
 * word, where a pattern such as `/^-[A-Za-z]*c[A-Za-z]*$/` takes time in proportion to the square of a long word.
 * Called by {@link findShellWrite}, {@link findGitWrite} and {@link findDownloadTarget}.
 *
 * @param word - A word of a command, quotes already removed.
 * @param letter - The flag letter, in its letter case.
 * @returns `true` for a word of one dash and letters only that holds the letter; `false` for a long flag, an operand or a word with anything else in it.
 * @example
 * isFlagClusterWith('-lc', 'c') // => true
 * isFlagClusterWith('--command', 'c') // => false
 * isFlagClusterWith('-c=x', 'c') // => false
 */
export function isFlagClusterWith(word: string, letter: string): boolean {
  if (word.length < 2 || word.charAt(0) !== '-') return false

  let hasLetter = false
  for (let index = 1; index < word.length; index += 1) {
    const character = word.charAt(index)
    const isAsciiLetter = (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z')
    if (!isAsciiLetter) return false
    if (character === letter) hasLetter = true
  }
  return hasLetter
}
