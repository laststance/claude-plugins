import type { Elements } from 'claude-code'

/** Where a tooltip stands in the panel, in cells from the corner of what it is drawn in. */
type Place = { top: number; left?: number; right?: number }

/**
 * Draws the words that show while the pointer is over a button, as in the Codex app.
 *
 * Draw it after everything it may cover, since a Box paints only over what stands before it in the tree. The button lights
 * it by standing in a Box with `hover={{ scope }}` of the same name.
 *
 * @param elements - The terminal's elements.
 * @param scope - The name the button and its tooltip share; one for each button.
 * @param text - What the button does.
 * @param place - Where it stands; give `right` near the right edge, or it is cut there.
 * @returns The tooltip, hidden until the pointer comes.
 * @example
 * drawTooltip(elements, 'tip-refresh', 'Refresh', { top: 2, left: 30 })
 */
export function drawTooltip({ Box, Text }: Elements['terminal'], scope: string, text: string, place: Place) {
  return (
    <Box position="absolute" {...place} display="none" hover={{ scope, display: 'flex' }} backgroundColor="userMessageBackground">
      <Text wrap="truncate-end"> {text} </Text>
    </Box>
  )
}
