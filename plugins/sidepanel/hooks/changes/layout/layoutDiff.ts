import type { ChangesView } from '../../../types'
import { NOTHING_OPENED } from '../lineMemory'
import type { LineMemories } from '../lineMemory'
import type { ChangedFile, Diff } from '../types'
import { layoutFile } from './layoutFile'
import type { DiffRow, FileLayout } from './layoutFile'

/** The rows of a file with what they were made from. */
const fileRows = new WeakMap<ChangedFile, { layout: FileLayout; rows: DiffRow[] }>()

/** The rows of the whole diff with the files' rows they were made from, since each step of the wheel asks for them. */
let last: { parts: readonly DiffRow[][]; more: number; isCut: boolean; rows: DiffRow[] } = { parts: [], more: 0, isCut: false, rows: [] }

/**
 * Lays the whole diff out into one list of rows, one file under the other. A row is always one row on the screen, so the
 * drawing takes the slice that shows and nothing else.
 *
 * @param diff - What Git told.
 * @param view - Which files are collapsed, and which large ones the person asked to see.
 * @param width - Unified or split, and how wide.
 * @param memories - What the person opened.
 * @returns The rows; the same list as before when nothing in it changed.
 */
export function layoutDiff(
  diff: Diff,
  view: Pick<ChangesView, 'collapsedFiles' | 'shownLargeFiles'>,
  width: Pick<FileLayout, 'isSplit' | 'columns'>,
  memories: LineMemories,
): readonly DiffRow[] {
  const collapsed = new Set(view.collapsedFiles)
  const large = new Set(view.shownLargeFiles)
  const parts = diff.files.map(file =>
    rowsOfFile(file, {
      ...width,
      isCollapsed: collapsed.has(file.path),
      isLargeShown: large.has(file.path),
      memory: memories.get(file.path) ?? NOTHING_OPENED,
    }),
  )
  const isSameEnd = last.more === diff.moreUntracked && last.isCut === diff.isUntrackedCut
  const isSame = isSameEnd && last.parts.length === parts.length && parts.every((part, index) => part === last.parts[index])
  if (!isSame) {
    const rows = parts.flat()
    if (diff.moreUntracked > 0) rows.push({ kind: 'more', count: diff.moreUntracked, isCut: diff.isUntrackedCut })
    last = { parts, more: diff.moreUntracked, isCut: diff.isUntrackedCut, rows }
  }
  return last.rows
}

/** Lays a file out, or gives the rows of the last time. */
function rowsOfFile(file: ChangedFile, layout: FileLayout): DiffRow[] {
  const known = fileRows.get(file)
  if (known !== undefined && isSameLayout(known.layout, layout)) return known.rows
  const rows = layoutFile(file, layout)
  fileRows.set(file, { layout, rows })
  return rows
}

/** Whether two layouts give the same rows; the width matters to wrapped lines only. */
function isSameLayout(left: FileLayout, right: FileLayout): boolean {
  return (
    left.isSplit === right.isSplit &&
    left.isCollapsed === right.isCollapsed &&
    left.isLargeShown === right.isLargeShown &&
    left.memory === right.memory &&
    (left.columns === right.columns || left.memory.wrapped.size === 0)
  )
}
