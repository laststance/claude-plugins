import type { Elements, EngineInterface } from 'claude-code'

import { cutToCells } from '../../utils/cutToCells'
import { scheduleReading } from '../git/reading'
import type { Words } from '../layout/layoutWords'

/** The cells of `  [ Retry ]`. */
const RETRY_CELLS = 11

/**
 * Draws a row of words above the diff or in its place. A long error is cut, so that the button stays.
 *
 * @param $ - The engine interface of the press.
 * @param elements - The terminal's elements.
 * @param words - The words, and whether `Retry` follows.
 * @param columns - The cells of the row.
 */
export function drawWords($: EngineInterface, { Box, Button, Text }: Elements['terminal'], { text, color, hasRetry }: Words, columns: number) {
  return (
    <Box height={1} width={columns}>
      <Text color={color}>{cutToCells(text, columns - (hasRetry ? RETRY_CELLS : 0))}</Text>
      {hasRetry ? (
        <Box marginLeft={2}>
          <Button key="retry" onPress={() => scheduleReading($)}>
            Retry
          </Button>
        </Box>
      ) : null}
    </Box>
  )
}
