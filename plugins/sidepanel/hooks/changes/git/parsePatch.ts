import type { Hunk } from '../types'
import { cleanLines } from './cleanLines'

/** `@@ -12,7 +12,9 @@ fn main() {`; a count of 1 is left out. */
const HUNK_HEAD = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/s

/**
 * Reads the patches of any number of files.
 *
 * @param patch - What `git diff --patch` wrote.
 * @returns The hunks of each file, by the first line of its patch ({@link patchHead}). Files without hunks are left out. A
 * file that became a link has two patches, which make one hunk here: first the lines that went, then the link.
 */
export function parsePatch(patch: string): Map<string, Hunk[]> {
  const files = new Map<string, Hunk[]>()
  let head = ''
  let hunk: Hunk | undefined
  let oldNumber = 0
  let newNumber = 0
  // How many lines of the hunk are still to come on each side: a removed `-- a` stands there as `--- a`, like the head of a file
  let oldLeft = 0
  let newLeft = 0

  for (const line of patch.split('\n')) {
    const mark = line.charAt(0)
    if (hunk !== undefined && mark === '\\') {
      hunk.lines.push({ kind: 'note', old: null, new: null, text: line.slice(2) })
    } else if (hunk !== undefined && (oldLeft > 0 || newLeft > 0)) {
      const isRemoved = mark === '-'
      const isAdded = mark === '+'
      // `diff.suppressBlankEmpty` leaves out the space before an unchanged empty line, which then has no mark at all
      hunk.lines.push({
        kind: isRemoved ? 'removed' : isAdded ? 'added' : 'same',
        old: isAdded ? null : oldNumber,
        new: isRemoved ? null : newNumber,
        text: line.slice(1),
      })
      if (!isAdded) {
        oldNumber += 1
        oldLeft -= 1
      }
      if (!isRemoved) {
        newNumber += 1
        newLeft -= 1
      }
    } else if (line.startsWith('diff --git ')) {
      head = line
      hunk = undefined
    } else {
      const found = HUNK_HEAD.exec(line)
      if (found === null) continue
      oldNumber = Number(found[1])
      newNumber = Number(found[3])
      oldLeft = Number(found[2] ?? 1)
      newLeft = Number(found[4] ?? 1)
      const earlier = files.get(head)
      if (hunk === undefined && earlier !== undefined) {
        // The second patch of a file that became something else, so the lines go where the file's own were
        hunk = Object.assign(earlier[0] as Hunk, { oldStart: 1, newStart: 1 })
        continue
      }
      hunk = { oldStart: oldNumber, newStart: newNumber, context: found[5]?.trimEnd() || null, lines: [] }
      if (earlier === undefined) files.set(head, [hunk])
      else earlier.push(hunk)
    }
  }

  for (const hunks of files.values()) for (const { lines } of hunks) cleanLines(lines)
  return files
}
