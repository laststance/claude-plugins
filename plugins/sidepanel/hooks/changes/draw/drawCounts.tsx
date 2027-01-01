import type { Elements } from 'claude-code'

/**
 * Draws how many lines came and went: `+14 -8`, green and red. The scope row, a file's header and the tree have it.
 *
 * @param elements - The terminal's elements.
 * @param counts - The numbers; `null` leaves one out.
 */
export function drawCounts({ Text }: Elements['terminal'], { added, removed }: { added: number | null; removed: number | null }) {
  return (
    <Text>
      <Text color="success">{added === null ? '' : `+${added}`}</Text>
      {added === null || removed === null ? '' : ' '}
      <Text color="error">{removed === null ? '' : `-${removed}`}</Text>
    </Text>
  )
}
