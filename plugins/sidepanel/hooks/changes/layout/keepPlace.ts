import type { DiffLine } from '../types'
import type { DiffRow } from './layoutFile'

/** How many rows above and below are compared, to tell equal lines such as `}` apart. */
const ROWS_COMPARED = { above: 6, below: 12 }

/**
 * Finds the new first row, so that the line the person reads stays at its height on the screen. Every change of the rows
 * goes through it: a new reading of Git, an opened gap, a collapsed file, another style or width.
 *
 * @param before - The rows that show.
 * @param top - The first of them on the screen. The header of its file lies over it, so the line under it is the one that stays.
 * @param after - The rows that will show.
 * @returns The new first row. When the line is gone, the nearest line above it takes its place; when its file is gone, the
 *   next file does.
 */
export function keepPlace(before: readonly DiffRow[], top: number, after: readonly DiffRow[]): number {
  // Before the first reading there is nothing to keep but the row of the last session
  if (before === after || before.length === 0) return top
  const first = before[top]
  if (first === undefined) return 0
  const anchor = first.kind === 'header' || before[top + 1] === undefined ? top : top + 1
  const place = before[anchor]
  if (place === undefined || place.kind === 'more') return after.length
  const file = findFile(after, place.file.path)
  if (file === null) return nextFile(before, anchor, after)
  for (let index = anchor; index >= 0; index--) {
    const row = before[index]
    // The line and all above it in the file are gone, so the file's header is the nearest
    if (row === undefined || row.kind === 'header') return Math.max(0, index === anchor ? file.start - (anchor - top) : file.start)
    const found = findRow(before, index, after, file)
    if (found !== undefined) return Math.max(0, found - (anchor - top))
  }
  return file.start
}

/** A file's rows in a list: where its header stands, and its other rows by the texts they show, and the bars. */
type FileRows = { start: number; byText: ReadonlyMap<string, number[]>; others: readonly number[] }

/** Finds a file's rows and sorts them, so that a search does not read the whole file for each line that is gone. */
function findFile(rows: readonly DiffRow[], path: string): FileRows | null {
  const start = rows.findIndex(row => row.kind === 'header' && row.file.path === path)
  if (start === -1) return null
  const byText = new Map<string, number[]>()
  const others: number[] = []
  for (let at = start + 1; at < rows.length; at++) {
    const row = rows[at]
    if (row === undefined || row.kind === 'header' || row.kind === 'more') break
    const lines = linesOf(row)
    if (lines.length === 0) others.push(at)
    for (const text of new Set(lines.map(line => line.text))) {
      const known = byText.get(text)
      if (known === undefined) byText.set(text, [at])
      else known.push(at)
    }
  }
  return { start, byText, others }
}

/** Gives the header of the file that stood after the one that is gone, or the end of the list. */
function nextFile(before: readonly DiffRow[], index: number, after: readonly DiffRow[]): number {
  for (const row of before.slice(index + 1)) {
    const start = row.kind === 'header' ? after.findIndex(other => other.kind === 'header' && other.file.path === row.file.path) : -1
    if (start !== -1) return start
  }
  return after.length
}

/** Finds a row again within its file. */
function findRow(before: readonly DiffRow[], index: number, after: readonly DiffRow[], file: FileRows): number | undefined {
  const row = before[index]
  if (row === undefined) return undefined
  const lines = linesOf(row)
  // Words such as `Loading…` and a bar are found by what they are
  const possible = lines.length === 0 ? file.others : lines.flatMap(line => file.byText.get(line.text) ?? [])
  const candidates = possible.filter(at => isSameRow(row, lines, after[at]))
  // Another style or width of the same reading has the very same lines
  const same = candidates.find(at => linesOf(after[at]).some(line => lines.includes(line)) && pieceOf(after[at]) === pieceOf(row))
  if (same !== undefined) return same
  let best: { at: number; score: number; distance: number } | undefined
  for (const at of candidates) {
    const score = scoreOf(before, index, after, at)
    const distance = Math.abs(numberOf(row) - numberOf(after[at]))
    if (best === undefined || score > best.score || (score === best.score && distance < best.distance)) best = { at, score, distance }
  }
  return best?.at
}

/** The lines a row shows; of a split row the new one first. */
function linesOf(row: DiffRow | undefined): DiffLine[] {
  if (row?.kind === 'line') return [row.side.line]
  if (row?.kind === 'pair') return [row.right, row.left].flatMap(side => (side === null ? [] : [side.line]))
  return []
}

/** Where in a wrapped line a row begins. */
function pieceOf(row: DiffRow | undefined): number {
  if (row?.kind === 'line') return row.side.piece?.start ?? 0
  if (row?.kind === 'pair') return (row.right ?? row.left)?.piece?.start ?? 0
  return 0
}

/** Whether a row of the new list can be the one searched: a line of the same side and text, a bar that begins at the same line. */
function isSameRow(row: DiffRow, lines: readonly DiffLine[], other: DiffRow | undefined): boolean {
  if (other === undefined) return false
  // After `⌄` the bar begins 20 lines later. If it stayed at its height, the lines it opened would stand above the screen
  if (row.kind === 'bar') return other.kind === 'bar' && other.from - other.delta === row.from - row.delta
  if (lines.length === 0) return row.kind === other.kind
  const isOneSide = (left: DiffLine, right: DiffLine) => (left.old !== null && right.old !== null) || (left.new !== null && right.new !== null) || left.kind === right.kind
  return linesOf(other).some(there => lines.some(line => line.text === there.text && isOneSide(line, there)))
}

/** Counts the rows around a candidate that are the same as before. */
function scoreOf(before: readonly DiffRow[], index: number, after: readonly DiffRow[], at: number): number {
  let score = 0
  for (let offset = -ROWS_COMPARED.above; offset <= ROWS_COMPARED.below; offset++) {
    const row = before[index + offset]
    const other = after[at + offset]
    if (offset !== 0 && row !== undefined && other !== undefined && row.kind === other.kind && textOf(row) === textOf(other)) score++
  }
  return score
}

/** What a row is compared by with the rows around another. */
function textOf(row: DiffRow): string {
  if (row.kind === 'header') return row.file.path
  return linesOf(row)[0]?.text ?? ''
}

/** A row's number in the old file, which an edit does not move, else in the new one. */
function numberOf(row: DiffRow | undefined): number {
  if (row?.kind === 'bar') return row.from - row.delta
  const line = linesOf(row)[0]
  return line?.old ?? line?.new ?? 0
}
