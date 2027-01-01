import type { DiffLine } from '../types'
import { cleanLine } from './cleanLine'

/**
 * Cleans the lines of one hunk in place. A `\r` stays as `␍` where it is the only change, or the two rows would look the same.
 *
 * @param lines - The lines as they stand in the files.
 */
export function cleanLines(lines: DiffLine[]): void {
  let from = 0
  while (from < lines.length) {
    // Lines removed and added side by side are one change
    let to = from
    while (to < lines.length && lines[to]?.kind !== 'same') to += 1
    const change = lines.slice(from, to)
    if (change.some(line => line.text.endsWith('\r'))) markLineEnds(change)
    from = to + 1
  }
  for (const line of lines) line.text = cleanLine(line.text)
}

/** Puts `␍` for the `\r` of a line that stands on the other side without it. */
function markLineEnds(change: DiffLine[]): void {
  const removed = new Set(change.filter(line => line.kind === 'removed').map(line => line.text))
  const added = new Set(change.filter(line => line.kind === 'added').map(line => line.text))
  for (const line of change) {
    const bare = line.text.slice(0, -1)
    if (line.text.endsWith('\r') && (line.kind === 'removed' ? added : removed).has(bare)) line.text = `${bare}␍`
  }
}
