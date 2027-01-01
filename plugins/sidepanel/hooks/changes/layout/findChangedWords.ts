import type { Range } from './splitLine'

/**
 * A Japanese or Chinese character, a word, a run of blanks, or any other character alone, each with the marks on it: a part of a
 * line that begins with a mark would be drawn without the letter under it.
 */
const TOKEN = /(?:[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{N}\p{M}_])+|\s+|.)\p{M}*/gsu

/** The most comparisons of two words; past it, as in minified code, everything between the equal ends counts as changed. */
const MAX_COMPARISONS = 40_000

/** The changed parts of a removed line and of the added line that stands for it. */
type ChangedWords = { removed: Range[]; added: Range[] }

/**
 * Compares a removed line with the added line it pairs with, word by word; the drawing gives the differences a brighter
 * background.
 *
 * @param removed - The old line as it is drawn.
 * @param added - The new line as it is drawn.
 * @returns The changed parts of both; two of them with a single character between count as one.
 * @example
 * findChangedWords('"About Signage"', '"Laststance.io"')
 * // => { removed: [{ start: 1, end: 14 }], added: [{ start: 1, end: 14 }] }
 */
export function findChangedWords(removed: string, added: string): ChangedWords {
  const old = removed.match(TOKEN) ?? []
  const now = added.match(TOKEN) ?? []
  let head = 0
  while (head < old.length && head < now.length && old[head] === now[head]) head++
  let tail = 0
  while (tail < old.length - head && tail < now.length - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail++
  const oldMiddle = old.slice(head, old.length - tail)
  const newMiddle = now.slice(head, now.length - tail)
  const kept = commonWords(oldMiddle, newMiddle)
  const offset = old.slice(0, head).join('').length
  return { removed: rangesOf(oldMiddle, kept.old, offset), added: rangesOf(newMiddle, kept.now, offset) }
}

/** Finds the longest run of words both lines have in the same order; gives their indexes on each side. */
function commonWords(old: readonly string[], now: readonly string[]): { old: Set<number>; now: Set<number> } {
  const common = { old: new Set<number>(), now: new Set<number>() }
  if (old.length * now.length > MAX_COMPARISONS) return common
  const width = now.length + 1
  // lengths[i * width + j]: how many words old[i…] and now[j…] have in common
  const lengths = new Uint16Array((old.length + 1) * width)
  const at = (i: number, j: number) => lengths[i * width + j] ?? 0
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = now.length - 1; j >= 0; j--) {
      lengths[i * width + j] = old[i] === now[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }
  let i = 0
  let j = 0
  while (i < old.length && j < now.length) {
    if (old[i] === now[j]) {
      common.old.add(i++)
      common.now.add(j++)
    } else if (at(i + 1, j) >= at(i, j + 1)) i++
    else j++
  }
  return common
}

/** Turns the words that are not kept into parts of the line. */
function rangesOf(words: readonly string[], kept: ReadonlySet<number>, offset: number): Range[] {
  const ranges: Range[] = []
  let start = offset
  for (const [index, word] of words.entries()) {
    const end = start + word.length
    const last = ranges.at(-1)
    if (!kept.has(index)) {
      // One character between two changed words is no reason to end the background
      if (last !== undefined && start - last.end <= 1) last.end = end
      else ranges.push({ start, end })
    }
    start = end
  }
  return ranges
}
