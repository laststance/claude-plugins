import type { Elements } from 'claude-code'

import type { ToolId } from '../../types'

/** A tool as the `New tab` page offers it. */
export type Offer = { id: ToolId; name: string; icon: string }

/** The cells of one button, its border included. */
const BUTTON_CELLS = 20

/** The rows of one button, its border included. */
const BUTTON_ROWS = 4

/**
 * Draws the page that asks what this tab is for; the panel's drawing calls it for a tab without a tool.
 *
 * @param elements - The terminal's elements.
 * @param offers - The tools, one button each.
 * @param room - The cells under the tab strip.
 * @param pick - What a press on a tool does.
 * @returns The word `Open` over the buttons, in the middle of the room; one under the other where two do not fit.
 */
export function drawNewTab({ Box, Button, Text }: Elements['terminal'], offers: readonly Offer[], room: { columns: number; rows: number }, pick: (id: ToolId) => Promise<void>) {
  const isStacked = room.columns < offers.length * (BUTTON_CELLS + 2)
  // The word `Open` and a blank row stand over the buttons
  const pageRows = 2 + BUTTON_ROWS * (isStacked ? offers.length : 1)
  return (
    <Box flexDirection="column" alignItems="center" height={room.rows} paddingTop={Math.max(0, Math.floor((room.rows - pageRows) / 2))}>
      <Box flexDirection="column">
        <Text>Open</Text>
        <Box flexDirection={isStacked ? 'column' : 'row'} gap={isStacked ? 0 : 2} marginTop={1}>
          {offers.map(offer => (
            <Box key={`offer-${offer.id}`} borderStyle="round" borderColor="promptBorder" hover={{ borderColor: 'suggestion' }} width={BUTTON_CELLS}>
              <Button key={`open-${offer.id}`} plain label={offer.name} onPress={() => pick(offer.id)}>
                <Box flexDirection="column" width={BUTTON_CELLS - 4}>
                  <Text color="inactive">{offer.icon}</Text>
                  <Text>{offer.name}</Text>
                </Box>
              </Button>
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  )
}
