import type { DiffLine, Hunk } from '../types'
import { cleanLines } from './cleanLines'

/**
 * Makes an untracked file's text the one hunk a new file has.
 *
 * @param text - The whole file, not empty.
 * @returns The hunk, as Git would write it once the file is tracked.
 */
export function addedHunk(text: string): Hunk {
  const isEnded = text.endsWith('\n')
  const lines: DiffLine[] = (isEnded ? text.slice(0, -1) : text).split('\n').map((line, index) => ({ kind: 'added', old: null, new: index + 1, text: line }))
  if (!isEnded) lines.push({ kind: 'note', old: null, new: null, text: 'No newline at end of file' })
  cleanLines(lines)
  return { oldStart: 0, newStart: 1, context: null, lines }
}
