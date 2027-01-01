import type { Elements, EngineInterface } from 'claude-code'

import { scheduleReading } from '../git/reading'
import { setCutLines } from '../cutLines'
import { gutterOf } from '../layout/layoutFile'
import type { DiffRow, Side } from '../layout/layoutFile'
import { nameKey } from '../layout/nameKey'
import { visibleName } from '../layout/visibleName'
import { withCommas } from '../layout/withCommas'
import type { DiffLine } from '../types'
import { changeView } from '../viewState'
import { drawBar } from './drawBar'
import { drawHeader } from './drawHeader'
import { drawSide } from './drawSide'

/** Shows a file that is too large to show unasked; the next reading brings its lines. */
async function showLargeFile($: EngineInterface, path: string): Promise<void> {
  await changeView($, view => ({ ...view, shownLargeFiles: [...new Set([...view.shownLargeFiles, path])] }))
  scheduleReading($)
}

/**
 * Draws the rows of the diff that fit, and no others: a diff can have 50,000 of them. The header of the file in view lies over
 * the first one.
 *
 * @param $ - The engine interface of the presses.
 * @param elements - The terminal's elements.
 * @param rows - The whole diff.
 * @param top - The first row that shows.
 * @param room - The cells of the diff.
 * @returns At most `room.rows` rows.
 */
export function drawDiff($: EngineInterface, elements: Elements['terminal'], rows: readonly DiffRow[], top: number, { columns, rows: height }: { columns: number; rows: number }) {
  const { Box, Button, Text } = elements
  const cutLines = new Map<string, { path: string; line: DiffLine }>()

  /** Draws one side of a row, and notes the line when a click can wrap it. */
  const drawCode = (row: Extract<DiffRow, { kind: 'line' | 'pair' }>, side: Side, cells: number, isOld: boolean) => {
    const clickKey = `cut ${isOld ? 'old' : 'new'} ${isOld ? side.line.old : side.line.new} ${side.piece?.start ?? 0} ${nameKey(row.file.path)}`
    const drawn = drawSide(elements, { side, file: row.file, digits: row.digits, columns: cells, isOld, clickKey })
    if (drawn.isClickable) cutLines.set(clickKey, { path: row.file.path, line: side.line })
    return drawn.row
  }

  const drawRow = (row: DiffRow) => {
    switch (row.kind) {
      case 'header':
        return drawHeader(elements, row.file, columns)
      case 'bar':
        return drawBar($, elements, row, columns)
      case 'line':
        return drawCode(row, row.side, columns, row.side.line.kind === 'removed')
      case 'pair': {
        const left = Math.floor(columns / 2)
        const hatching = (cells: number) => (
          <Box width={cells} paddingLeft={gutterOf(row.digits)}>
            <Text color="subtle">{'╱'.repeat(Math.max(1, cells - gutterOf(row.digits)))}</Text>
          </Box>
        )
        return (
          <Box height={1}>
            {row.left === null ? hatching(left) : drawCode(row, row.left, left, true)}
            {row.right === null ? hatching(columns - left) : drawCode(row, row.right, columns - left, false)}
          </Box>
        )
      }
      case 'words':
        return <Text color={row.text === 'Conflict' ? 'warning' : 'inactive'} wrap="truncate-end">{`     ${visibleName(row.text)}`}</Text>
      case 'large':
        return (
          <Box height={1}>
            <Text color="inactive">{`     ${withCommas(row.lines)} lines  `}</Text>
            <Button key={`show ${nameKey(row.file.path)}`} onPress={() => showLargeFile($, row.file.path)}>
              Show
            </Button>
          </Box>
        )
      case 'more':
        return <Text color="inactive">{`${withCommas(row.count)}${row.isCut ? '+' : ''} more untracked files`}</Text>
    }
  }

  const shown = rows.slice(top, top + height)
  const first = shown[0]
  const drawn = (
    <Box flexDirection="column" width={columns} height={height}>
      {shown.map((row, index) => (index === 0 && first !== undefined && first.kind !== 'more' ? drawHeader(elements, first.file, columns) : drawRow(row)))}
    </Box>
  )
  setCutLines(cutLines)
  return drawn
}
