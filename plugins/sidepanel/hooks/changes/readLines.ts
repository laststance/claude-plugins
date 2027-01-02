import type { EngineInterface } from 'claude-code'

import { readUnmodified } from './git/readUnmodified'
import type { ChangedFile, DiffLine, Sides } from './types'

/** Files of a reading that had other lines on disk than Git told, or could not be read. */
const unread = new WeakSet<ChangedFile>()

/**
 * Tells whether {@link readLines} gave no lines of a file because it could not, so that a line it did not give can still be
 * there; `locateContexts` asks.
 *
 * @param file - The file as it stands in the diff. The next reading has another one.
 */
export const isUnread = (file: ChangedFile): boolean => unread.has(file)

/**
 * Reads unmodified lines of a file as lines of the diff.
 *
 * @param $ - The engine interface.
 * @param sides - What that diff compares.
 * @param file - The file as it stands in the diff.
 * @param range - The first and the last line, by their numbers in the new file.
 * @returns The lines; none when the file changed since the last reading, which then runs again.
 * @throws When the lines cannot be had.
 */
export async function readLines($: EngineInterface, sides: Sides, file: ChangedFile, range: { from: number; to: number }): Promise<(DiffLine & { old: number })[]> {
  // Until its lines are there, since reading can fail too
  unread.add(file)
  const read = await readUnmodified($, sides, file, range)
  // A file that was read has a line for each number of a bar
  if (read === null || read.lines.length === 0) return []
  unread.delete(file)
  return read.lines.map((text, index) => ({ kind: 'same', old: read.old + index, new: read.new + index, text }))
}
