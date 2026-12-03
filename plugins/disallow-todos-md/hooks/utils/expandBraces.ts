import { MAX_BRACE_ALTERNATIVES, MAX_BRACES_PER_WORD } from '../constants'

/**
 * Spells out the words a word with braces stands for: `{TODOS,x}.md` is `TODOS.md` and `x.md`.
 *
 * Why it exists: `touch {TODOS,x}.md` creates TODOS.md, and the shell does it before `touch` sees a word. Called by
 * {@link findShellWrite} for each word of a command. A word with a blank in it (it was quoted, so the shell does not
 * expand it), with more than {@link MAX_BRACES_PER_WORD} braces, or that would spell out more than
 * {@link MAX_BRACE_ALTERNATIVES} words is returned as it was written. A number range (`{1..3}`) has no comma and stays as written.
 *
 * @param word - A word of a command, quotes already removed.
 * @returns The words it spells out, or the word itself when it has no braces to expand.
 * @example
 * expandBraces('{TODOS,x}.md') // => ["TODOS.md", "x.md"]
 * expandBraces('docs/{a,b/{c,d}}.md') // => ["docs/a.md", "docs/b/c.md", "docs/b/d.md"]
 * expandBraces('plain.md') // => ["plain.md"]
 */
export function expandBraces(word: string): string[] {
  if (!word.includes('{') || /\s/.test(word)) return [word]
  if (word.split('{').length - 1 > MAX_BRACES_PER_WORD) return [word]

  const spelledOut = spellOut(word)
  return spelledOut.length > MAX_BRACE_ALTERNATIVES ? [word] : spelledOut
}

/** Spells out the first group of braces that holds a comma, and the groups that are left in each of its words. */
function spellOut(text: string): string[] {
  const open = text.indexOf('{')
  if (open === -1) return [text]

  // Where the group closes, and the parts it has: the commas that are not inside a group of its own
  let depth = 0
  let partStart = open + 1
  let close = -1
  const parts: string[] = []
  for (let index = open; index < text.length; index += 1) {
    const character = text.charAt(index)
    if (character === '{') {
      depth += 1
    } else if (character === '}') {
      depth -= 1
      if (depth === 0) {
        close = index
        break
      }
    } else if (character === ',' && depth === 1) {
      parts.push(text.slice(partStart, index))
      partStart = index + 1
    }
  }

  // A brace that opens no group with a comma is text; what follows it may still hold one
  if (close === -1 || parts.length === 0) {
    const prefix = text.slice(0, open + 1)
    return spellOut(text.slice(open + 1)).map(rest => prefix + rest)
  }

  parts.push(text.slice(partStart, close))
  const prefix = text.slice(0, open)
  const suffix = text.slice(close + 1)
  const words: string[] = []
  for (const part of parts) {
    for (const spelledWord of spellOut(prefix + part + suffix)) {
      words.push(spelledWord)
      // More than the limit is not spelled out: the caller reads the word as written
      if (words.length > MAX_BRACE_ALTERNATIVES) return words
    }
  }
  return words
}
