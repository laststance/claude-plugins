import type { ChangedFile, FileBody } from '../types'
import type { ListedFile } from './parseList'

/** A file with more changed lines waits for `Show`. */
const MAX_FILE_LINES = 2_000
/** Files after this many changed lines wait for `Show`, so that the whole diff fits into memory. */
const MAX_DIFF_LINES = 50_000
/** An untracked file with more bytes waits for `Show`. */
const MAX_UNTRACKED_BYTES = 1024 * 1024

/** The mode Git gives a submodule. */
const SUBMODULE_MODE = '160000'

/** Something on disk that Git does not track. */
export type UntrackedFile = {
  path: string
  kind: 'file' | 'link' | 'repository'
  size: number
  /** `null` while unknown: nothing in it, binary, or too large to count. */
  lineCount: number | null
}

/**
 * Turns Git's list and the untracked files into the files of the diff, before any patch is read.
 *
 * @param listed - What {@link parseList} gave.
 * @param untracked - What Git does not track; none for `staged`.
 * @param shownLargeFiles - The files the person pressed `Show` on.
 * @returns The files by name. Only those with body `waiting` need more reading.
 */
export function changedFiles(listed: readonly ListedFile[], untracked: readonly UntrackedFile[], shownLargeFiles: readonly string[]): ChangedFile[] {
  // Taken out of the index but still on disk, a file is deleted for Git and untracked at once. What counts is the disk
  const onDisk = new Set(untracked.map(file => file.path))
  const files: ChangedFile[] = [
    ...listed
      .filter(file => !onDisk.has(file.path))
      .map(file => ({
        path: file.path,
        oldPath: file.oldPath,
        state: file.state,
        added: file.added,
        removed: file.removed,
        body: bodyOfListed(file),
        lineCount: null,
      })),
    ...untracked.map(file => ({
      path: file.path,
      oldPath: null,
      state: 'A' as const,
      added: file.lineCount ?? 0,
      removed: 0,
      body: bodyOfUntracked(file),
      lineCount: file.lineCount,
    })),
  ].sort((left, right) => (left.path < right.path ? -1 : 1))

  const heavy = new Set(untracked.filter(file => file.lineCount !== null && file.size > MAX_UNTRACKED_BYTES).map(file => file.path))
  const shown = new Set(shownLargeFiles)
  let shownLines = 0
  return files.map(file => {
    if (file.body.kind !== 'waiting' || shown.has(file.path)) return file
    const lines = file.added + file.removed
    if (lines > MAX_FILE_LINES || heavy.has(file.path) || shownLines >= MAX_DIFF_LINES) return { ...file, body: { kind: 'large', lines } }
    shownLines += lines
    return file
  })
}

/** Says what stands under the header of a file Git tracks, as far as the list alone tells. */
function bodyOfListed({ state, oldMode, newMode, added, removed, isBinary, note }: ListedFile): FileBody {
  const hasLines = added + removed > 0
  if (state === 'D') return { kind: 'none' }
  if (note !== null) return { kind: 'note', text: note }
  // Git gives no lines for `staged`, since the index holds the sides and no result, nor for a file that one side deleted
  if (state === 'U' && !hasLines) return { kind: 'note', text: 'Conflict' }
  if (isBinary) return { kind: 'note', text: 'Binary file' }
  if (hasLines) return { kind: 'waiting' }
  if (state === 'A') return { kind: 'note', text: 'Empty file' }
  if (oldMode !== newMode) return { kind: 'note', text: `Mode ${oldMode} → ${newMode}` }
  // It is on the same commit, and Git lists it for the files in it
  if (state === 'M' && newMode === SUBMODULE_MODE) return { kind: 'note', text: 'Uncommitted changes' }
  // Only the name changed, and the header says so
  return { kind: 'none' }
}

/** Says what stands under the header of an untracked file, as far as its entry in the folder tells. */
function bodyOfUntracked({ kind, size }: UntrackedFile): FileBody {
  if (kind === 'repository') return { kind: 'note', text: 'Git repository' }
  if (kind === 'link') return { kind: 'note', text: 'Symbolic link' }
  return size === 0 ? { kind: 'note', text: 'Empty file' } : { kind: 'waiting' }
}
