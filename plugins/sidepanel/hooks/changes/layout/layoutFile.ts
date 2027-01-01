import { cellsOf } from '../../utils/cellsOf'
import { visibleText } from '../../utils/visibleText'
import type { LineMemory } from '../lineMemory'
import type { ChangedFile, DiffLine, Hunk } from '../types'
import { findComments } from './findComments'
import { splitLine } from './splitLine'
import type { Range } from './splitLine'

/** The most lines a single press opens; a gap of no more has one button for all of them. */
export const OPEN_LINES = 20

/** One side of a row of code. */
export type Side = {
  line: DiffLine
  /** The line on the other side it stands for or is replaced by, when it is a changed one. */
  partner: DiffLine | null
  /** Whether it begins inside a block comment. */
  isComment: boolean
  /** The part of a wrapped line this row has; `null` for a line cut at the edge. */
  piece: Range | null
}

/** Which lines a bar can open: those above the code below it, those below the code above it, all of them, or from both sides. */
export type BarKind = 'up' | 'down' | 'gap' | 'both'

/** Lines that Git left out, as one row. `from` and `to` are numbers in the new file; `delta` is what they are ahead of the old. */
export type BarRow = { kind: 'bar'; file: ChangedFile; bar: BarKind; from: number; to: number; delta: number; next: Hunk | null }

/** One screen row of the diff. */
export type DiffRow =
  | { kind: 'header'; file: ChangedFile }
  | BarRow
  /** A line of a unified diff; `digits` is how wide the file's line numbers are. */
  | { kind: 'line'; file: ChangedFile; digits: number; side: Side }
  /** A row of a split diff; a side without a line is hatched. */
  | { kind: 'pair'; file: ChangedFile; digits: number; left: Side | null; right: Side | null }
  /** Words in the place of a diff. */
  | { kind: 'words'; file: ChangedFile; text: string }
  | { kind: 'large'; file: ChangedFile; lines: number }
  /** Untracked files past the first 500; `isCut` when there are still more than `count`. */
  | { kind: 'more'; count: number; isCut: boolean }

/** How a file is laid out. */
export type FileLayout = { isSplit: boolean; columns: number; isCollapsed: boolean; isLargeShown: boolean; memory: LineMemory }

/** A run of lines that follow each other, or the gap between two of them. */
type Segment = { kind: 'lines'; lines: DiffLine[] } | Omit<BarRow, 'file'>

/**
 * Counts the cells left of the code: the bar of a changed row, the number, and a blank.
 *
 * @param digits - How wide the file's line numbers are.
 */
export const gutterOf = (digits: number) => digits + 2

/**
 * Lays one file out into rows, its header first; `layoutDiff` calls it for a file that changed since the last time.
 *
 * @param file - The file as Git told it.
 * @param layout - How it is drawn, and which lines the person opened or wrapped.
 * @returns The rows, each exactly one row high on the screen.
 */
export function layoutFile(file: ChangedFile, layout: FileLayout): DiffRow[] {
  const header: DiffRow = { kind: 'header', file }
  if (layout.isCollapsed) return [header]
  switch (file.body.kind) {
    case 'none':
      return [header]
    case 'note':
      return [header, { kind: 'words', file, text: file.body.text }]
    case 'waiting':
      return [header, { kind: 'words', file, text: 'Loading…' }]
    case 'large':
      // The press on Show has asked for the lines, and the next reading brings them
      return [header, layout.isLargeShown ? { kind: 'words', file, text: 'Loading…' } : { kind: 'large', file, lines: file.body.lines }]
    case 'hunks':
      return [header, ...layoutHunks(file, file.body.hunks, layout)]
  }
}

/** Lays out the code of a file: runs of lines with bars between them. */
function layoutHunks(file: ChangedFile, hunks: readonly Hunk[], { isSplit, columns, memory }: FileLayout): DiffRow[] {
  const segments = segmentsOf(file, hunks, memory)
  const digits = digitsOf(file, segments)
  const width = (isSplit ? Math.floor(columns / 2) : columns) - gutterOf(digits)
  return segments.flatMap((segment): DiffRow[] => {
    if (segment.kind === 'bar') return [{ ...segment, file }]
    const comments = findComments(file.path, segment.lines)
    const sidesOf = (line: DiffLine, partner: DiffLine | null): Side[] =>
      piecesOf(line, width, memory).map(piece => ({ line, partner, isComment: comments.has(line), piece }))
    return blocksOf(segment.lines).flatMap(block =>
      isSplit
        ? splitRows(file, digits, block, sidesOf)
        : block.lines.flatMap(line => sidesOf(line, block.partners.get(line) ?? null).map(side => ({ kind: 'line' as const, file, digits, side }))),
    )
  })
}

/** How wide the line numbers of a file are, the larger one of both sides. */
function digitsOf(file: ChangedFile, segments: readonly Segment[]): number {
  const last = segments.at(-1)
  const lines = last?.kind === 'lines' ? last.lines : []
  // The last lines can all be added ones, with lower numbers than the removed lines before them
  const lastOld = lines.findLast(line => line.old !== null)?.old ?? 0
  const lastNew = lines.findLast(line => line.new !== null)?.new ?? 0
  const highest = Math.max(file.lineCount ?? 0, last?.kind === 'bar' ? last.to - Math.min(0, last.delta) : 0, lastOld, lastNew)
  return Math.max(3, String(highest).length)
}

/** Cuts the lines between two bars into runs, with the lines the person opened and the line of the enclosing function in them. */
function segmentsOf(file: ChangedFile, hunks: readonly Hunk[], memory: LineMemory): Segment[] {
  const segments: Segment[] = []
  const addLines = (lines: readonly DiffLine[]) => {
    if (lines.length === 0) return
    let last = segments.at(-1)
    if (last?.kind !== 'lines') segments.push((last = { kind: 'lines', lines: [] }))
    for (const line of lines) last.lines.push(line)
  }
  const addGap = (gap: Gap) => {
    let from = gap.from
    const addBar = (to: number) => {
      if (from <= to) segments.push({ kind: 'bar', bar: barKind(from, to, gap), from, to, delta: gap.delta, next: gap.next })
    }
    for (const line of shownLines(gap, memory)) {
      const at = line.old + gap.delta
      addBar(at - 1)
      addLines([line.line])
      from = at + 1
    }
    addBar(gap.to)
  }
  const gaps = gapsOf(file, hunks)
  for (const gap of gaps) {
    addGap(gap)
    if (gap.next !== null) addLines(gap.next.lines)
  }
  return segments
}

/** Lines between two hunks, by their numbers in the new file. */
export type Gap = { from: number; to: number; delta: number; next: Hunk | null }

/**
 * Finds the lines Git left out: before each hunk, and after the last one.
 *
 * @param file - Says how long the file is; without it nothing is known of the lines after the last hunk.
 * @param hunks - The hunks in order.
 * @returns One gap for each hunk and one more for the end; `from` is past `to` where nothing is left out.
 */
export function gapsOf(file: ChangedFile, hunks: readonly Hunk[]): Gap[] {
  let from = 1
  let delta = 0
  const gaps = hunks.map((next): Gap => {
    const added = next.lines.filter(line => line.new !== null).length
    const removed = next.lines.filter(line => line.old !== null).length
    // Git gives the line before the hunk when a side has no line in it
    const newStart = added > 0 ? next.newStart : next.newStart + 1
    const oldStart = removed > 0 ? next.oldStart : next.oldStart + 1
    const gap = { from, to: newStart - 1, delta: newStart - oldStart, next }
    from = newStart + added
    delta = from - (oldStart + removed)
    return gap
  })
  return [...gaps, { from, to: file.lineCount ?? 0, delta, next: null }]
}

/** Gives the lines of a gap that are drawn, in order: those the person opened, and the line of the enclosing function. */
function shownLines(gap: Gap, memory: LineMemory): { old: number; line: DiffLine }[] {
  const shown = new Map<number, DiffLine>()
  const context = gap.next === null ? undefined : memory.contexts.get(gap.next)
  // It stands between two bars, or not at all
  if (context?.old && context.old + gap.delta > gap.from && context.old + gap.delta < gap.to) shown.set(context.old, context)
  for (const [old, line] of memory.opened) {
    const number = old + gap.delta
    // Its text may still be on its way
    if (line === null || number < gap.from || number > gap.to) continue
    // It keeps the number of the last reading while the file changes under this one, and a changed line can have that one now
    shown.set(old, line.new === number ? line : { ...line, new: number })
  }
  return [...shown].map(([old, line]) => ({ old, line })).sort((left, right) => left.old - right.old)
}

/** Tells which lines a bar can open, by where it stands. */
function barKind(from: number, to: number, gap: Gap): BarKind {
  if (from === 1) return 'up'
  if (gap.next === null && to === gap.to) return 'down'
  return to - from < OPEN_LINES ? 'gap' : 'both'
}

/** Lines that changed together, or a single line that did not. */
type Block = { lines: DiffLine[]; partners: ReadonlyMap<DiffLine, DiffLine> }

/** Groups the lines of a run. */
function blocksOf(lines: readonly DiffLine[]): Block[] {
  const groups: DiffLine[][] = []
  let group: DiffLine[] | null = null
  for (const line of lines) {
    if (line.kind === 'same' || group === null) groups.push((group = []))
    group.push(line)
    if (line.kind === 'same') group = null
  }
  return groups.map(lines => ({ lines, partners: partnersOf(lines) }))
}

/** Pairs each removed line of a group with the added one at the same place. */
function partnersOf(lines: readonly DiffLine[]): ReadonlyMap<DiffLine, DiffLine> {
  const removed = lines.filter(({ kind }) => kind === 'removed')
  const added = lines.filter(({ kind }) => kind === 'added')
  return new Map(removed.flatMap((old, index) => {
    const now = added[index]
    return now === undefined ? [] : [[old, now] as const, [now, old] as const]
  }))
}

/** Puts a group side by side: old left, new right. */
function splitRows(file: ChangedFile, digits: number, block: Block, sidesOf: (line: DiffLine, partner: DiffLine | null) => Side[]): DiffRow[] {
  const left: DiffLine[] = []
  const right: DiffLine[] = []
  let lastKind: DiffLine['kind'] = 'same'
  for (const line of block.lines) {
    // `No newline at end of file` belongs to the line before it
    const kind: DiffLine['kind'] = line.kind === 'note' ? lastKind : line.kind
    if (kind !== 'added') left.push(line)
    if (kind !== 'removed') right.push(line)
    lastKind = kind
  }
  return Array.from({ length: Math.max(left.length, right.length) }).flatMap((_, index): DiffRow[] => {
    const old = left[index]
    const now = right[index]
    const lefts = old === undefined ? [] : sidesOf(old, block.partners.get(old) ?? null)
    const rights = now === undefined ? [] : sidesOf(now, block.partners.get(now) ?? null)
    return Array.from({ length: Math.max(lefts.length, rights.length) }, (_row, piece) => ({
      kind: 'pair' as const,
      file,
      digits,
      left: pieceAt(lefts, piece),
      right: pieceAt(rights, piece),
    }))
  })
}

/** Gives a side's piece for a row; a wrapped line beside a longer one ends with empty pieces, since only a missing line is hatched. */
function pieceAt(sides: readonly Side[], index: number): Side | null {
  const last = sides.at(-1)
  if (last === undefined) return null
  const end = last.piece?.end ?? Number.MAX_SAFE_INTEGER
  return sides[index] ?? { ...last, piece: { start: end, end } }
}

/** Gives the rows a line takes: one, unless the person wrapped it and it is too long. */
function piecesOf(line: DiffLine, cells: number, memory: LineMemory): (Range | null)[] {
  if (!memory.wrapped.has(line)) return [null]
  const text = visibleText(line.text)
  return cellsOf(text) <= cells ? [null] : splitLine(text, cells)
}
