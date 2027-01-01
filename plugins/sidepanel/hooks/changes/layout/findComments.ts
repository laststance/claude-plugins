import type { DiffLine } from '../types'

/** What opens and closes a block comment, by file extension. Languages that are not here have none, or use the signs otherwise. */
const SIGNS = new Map<string, { open: string; close: string }>()
for (const extension of 'c cc cpp cs css cts dart go h hpp java js jsx kt kts less m mm mts php proto rs scala scss swift ts tsx'.split(' ')) {
  SIGNS.set(extension, { open: '/*', close: '*/' })
}
for (const extension of 'astro htm html md mdx svelte svg vue xml'.split(' ')) SIGNS.set(extension, { open: '<!--', close: '-->' })

/** What starts a string that ends on the same line; a sign in it, as in `'src/*'`, is no comment. */
const QUOTES = new Set(['"', "'", '`'])

/**
 * Finds the lines that begin inside a block comment. `Code` colours each row on its own, so such a line would be coloured as
 * code.
 *
 * @param path - Tells the language.
 * @param lines - Lines that follow each other in the diff, without a gap.
 * @returns The lines inside a comment; the line that opens one is not among them, since `Code` colours it right.
 * @example
 * findComments('a.ts', [line('/**'), line(' * Adds.'), line(' *\/')]) // => the last two
 */
export function findComments(path: string, lines: readonly DiffLine[]): ReadonlySet<DiffLine> {
  const signs = SIGNS.get(path.slice(path.lastIndexOf('.') + 1).toLowerCase())
  const found = new Set<DiffLine>()
  // Reading each character of a long diff takes time, and most runs hold no comment
  if (signs === undefined || !lines.some(({ text }) => text.includes(signs.open) || text.includes(signs.close))) return found
  // Each side of the diff is a text of its own; an unchanged line counts as the new one
  for (const line of linesInComment(lines.filter(({ kind }) => kind === 'same' || kind === 'removed'), signs)) if (line.kind === 'removed') found.add(line)
  for (const line of linesInComment(lines.filter(({ kind }) => kind === 'same' || kind === 'added'), signs)) found.add(line)
  return found
}

/** Reads one side from top to bottom. */
function linesInComment(lines: readonly DiffLine[], signs: { open: string; close: string }): DiffLine[] {
  let inside: DiffLine[] = []
  let isInside = false
  for (const [index, line] of lines.entries()) {
    if (isInside) inside.push(line)
    const end = scan(line.text, isInside, signs)
    // A comment ends that never began here: it began above the first line, so all lines so far belong to it
    if (end === 'closed-unopened') inside = lines.slice(0, index + 1)
    isInside = end === 'inside'
  }
  return inside
}

/** Reads one line: where it ends, and whether it closes a comment that was not open. */
function scan(text: string, startsInside: boolean, { open, close }: { open: string; close: string }): 'inside' | 'outside' | 'closed-unopened' {
  let isInside = startsInside
  let isUnopened = false
  let quote = ''
  for (let at = 0; at < text.length; at++) {
    const character = text.charAt(at)
    if (isInside) {
      if (text.startsWith(close, at)) {
        isInside = false
        at += close.length - 1
      }
    } else if (quote !== '') {
      // The character after a backslash does not end the string
      if (character === '\\') at++
      else if (character === quote) quote = ''
    } else if (open === '/*' && text.startsWith('//', at)) {
      break
    } else if (text.startsWith(open, at)) {
      isInside = true
      at += open.length - 1
    } else if (text.startsWith(close, at)) {
      // A regular expression such as /a*/ holds the sign too, so the line has to look like the end of a comment
      if (/^\s*(\*|.*-->\s*$)/.test(text)) isUnopened = true
      at += close.length - 1
    } else if (open === '/*' && QUOTES.has(character)) {
      quote = character
    }
  }
  if (isInside) return 'inside'
  return isUnopened ? 'closed-unopened' : 'outside'
}
