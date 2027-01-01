import type { Elements } from 'claude-code'

import { cellsOf } from '../../utils/cellsOf'
import { cutToCells } from '../../utils/cutToCells'
import { visibleText } from '../../utils/visibleText'
import { findChangedWords } from '../layout/findChangedWords'
import { gutterOf } from '../layout/layoutFile'
import type { Side } from '../layout/layoutFile'
import type { Range } from '../layout/splitLine'
import type { ChangedFile, DiffLine } from '../types'

/** The colours of a line by its kind. */
const COLOURS = {
  added: { bar: 'success', row: 'diffAdded', word: 'diffAddedWord' },
  removed: { bar: 'error', row: 'diffRemoved', word: 'diffRemovedWord' },
} as const

/** What a side of the diff is drawn with. */
type SideInput = {
  side: Side
  file: ChangedFile
  digits: number
  /** The cells for the bar, the number and the code. */
  columns: number
  /** Whether the number of the old file stands before it. */
  isOld: boolean
  /** Names what lies over a line that does not fit. */
  clickKey: string
}

/** The changed words of a line; the wheel draws it many times. */
const changedWords = new WeakMap<DiffLine, readonly Range[]>()

/**
 * Draws a line of code, one row high: the bar of a changed line, its number, and the code. `drawDiffRow` calls it once in a
 * unified diff and for each side of a split one.
 *
 * @param elements - The terminal's elements.
 * @param input - The line and the room it has.
 * @returns The row, and whether a click on it wraps or cuts the line.
 */
export function drawSide({ Box, Client, Code, Text }: Elements['terminal'], { side, file, digits, columns, isOld, clickKey }: SideInput) {
  const { line, piece } = side
  const colours = line.kind === 'added' || line.kind === 'removed' ? COLOURS[line.kind] : undefined
  const gutter = gutterOf(digits)
  const cells = Math.max(1, columns - gutter)
  const text = piece === null ? startOf(line.text, cells) : visibleText(line.text)
  const shown = piece === null ? cutToCells(text, cells) : text.slice(piece.start, piece.end)
  const isCut = piece === null && shown !== text
  const number = piece === null || piece.start === 0 ? (isOld ? line.old : line.new) : null

  const drawCode = () => {
    if (shown.trim() === '') return <Text> </Text>
    if (line.kind === 'note' || side.isComment) return <Text color="inactive">{shown}</Text>
    const words = wordsOf(side)
    if (words.length === 0) return <Code source={piece === null ? text : shown} path={visibleText(file.path)} wrap="truncate-end" />
    const range = piece ?? { start: 0, end: isCut ? shown.length - 1 : shown.length }
    return (
      <Text color="text">
        {runsOf(words, range).map(run => (
          <Text backgroundColor={run.isChanged ? colours?.word : undefined}>{text.slice(run.start, run.end)}</Text>
        ))}
        {isCut ? '…' : ''}
      </Text>
    )
  }
  // The empty rows beside a longer line, and Git's notes, have no number of their own, and Claude Code refuses a key twice
  const isClickable = line.kind !== 'note' && (isCut || (piece !== null && piece.end > piece.start))
  return {
    isClickable,
    row: (
      <Box height={1} width={columns} backgroundColor={colours?.row}>
        <Text color={colours?.bar}>{colours === undefined ? ' ' : '▌'}</Text>
        <Text color="inactive">{`${number ?? ''}`.padStart(digits)} </Text>
        {drawCode()}
        {isClickable ? (
          <Box position="absolute" top={0} left={gutter}>
            <Client key={clickKey} module="./cutLine.tsx" width={cells} height={1} props={{}} />
          </Box>
        ) : null}
      </Box>
    ),
  }
}

/** Gives as much of a line as one row can show. A line can have 10,000 characters, and Claude Code draws 100,000 in a pane. */
function startOf(line: string, cells: number): string {
  const start = visibleText(line.slice(0, cells * 2))
  // A family of four emoji has 19 characters in two cells, so these can end before the row does
  return cellsOf(start) > cells ? start : visibleText(line.slice(0, cells * 10))
}

/** Gives the changed words of a line that stands for another one. */
function wordsOf({ line, partner }: Side): readonly Range[] {
  if (partner === null) return []
  const known = changedWords.get(line)
  if (known !== undefined) return known
  const isRemoved = line.kind === 'removed'
  const { removed, added } = findChangedWords(visibleText((isRemoved ? line : partner).text), visibleText((isRemoved ? partner : line).text))
  const words = isRemoved ? removed : added
  changedWords.set(line, words)
  return words
}

/** Cuts a part of a line where its changed words begin and end. */
function runsOf(words: readonly Range[], { start, end }: Range): (Range & { isChanged: boolean })[] {
  const runs: (Range & { isChanged: boolean })[] = []
  let at = start
  const add = (to: number, isChanged: boolean) => {
    if (to > at) runs.push({ start: at, end: to, isChanged })
    at = Math.max(at, to)
  }
  for (const word of words) {
    add(Math.min(word.start, end), false)
    add(Math.min(word.end, end), true)
  }
  add(end, false)
  return runs
}
