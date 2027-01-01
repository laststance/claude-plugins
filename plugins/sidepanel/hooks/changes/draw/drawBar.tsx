import type { Elements, EngineInterface } from 'claude-code'

import type { BarRow } from '../layout/layoutFile'
import { visibleName } from '../layout/visibleName'
import { withCommas } from '../layout/withCommas'
import { openLines } from '../openLines'

/** The cells from the edge to the words of a bar. */
const WORDS_LEFT = 7

/**
 * Draws a bar of unmodified lines: `⌃` above the first code of a file, `⌄` under the last, `↕` for a gap that opens at once,
 * and both arrows for a longer one. The words are a button too, underlined under the pointer.
 *
 * @param $ - The engine interface of the presses.
 * @param elements - The terminal's elements.
 * @param row - The bar.
 * @param columns - The cells of the row.
 */
export function drawBar($: EngineInterface, { Box, Button, Text }: Elements['terminal'], row: BarRow, columns: number) {
  const count = row.to - row.from + 1
  const words = `${withCommas(count)} unmodified ${count === 1 ? 'line' : 'lines'}`
  const key = `${row.from} ${visibleName(row.file.path)}`
  const arrow = { up: '⌃', down: '⌄', gap: '↕' }
  const side = row.bar === 'up' || row.bar === 'down' ? row.bar : 'both'
  return (
    <Box key={`bar ${key}`} height={1} width={columns} backgroundColor="userMessageBackground">
      {row.bar === 'both' ? (
        <Box>
          <Button key={`open down ${key}`} plain onPress={() => openLines($, row, 'down')}>
            <Text color="inactive">{'  ⌄ '}</Text>
          </Button>
          <Button key={`open up ${key}`} plain onPress={() => openLines($, row, 'up')}>
            <Text color="inactive">{' ⌃ '}</Text>
          </Button>
        </Box>
      ) : null}
      <Button key={`open ${key}`} plain hover={{ inverse: false }} onPress={() => openLines($, row, side)}>
        <Text color="inactive">{row.bar === 'both' ? '' : `     ${arrow[row.bar]} `}</Text>
        <Text color="inactive" hover={{ underline: true }}>
          {words}
        </Text>
        <Text>{' '.repeat(Math.max(0, columns - WORDS_LEFT - words.length))}</Text>
      </Button>
    </Box>
  )
}
