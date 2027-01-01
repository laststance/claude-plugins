import type { EngineInterface } from 'claude-code'

import { changeShown } from './changeShown'
import { getCutLine } from './cutLines'
import { withLineMemory } from './lineMemory'

/**
 * Wraps a line that is cut, or cuts it again; a click in the panel runs this.
 *
 * @param $ - The engine interface.
 * @param key - The key of the `Client` that was clicked. Those of other parts of the panel are no line, and nothing happens.
 */
export async function toggleWrap($: EngineInterface, key: string): Promise<void> {
  const clicked = getCutLine(key)
  if (clicked === undefined) return
  await changeShown($, ({ memories }) => ({
    memories: withLineMemory(memories, clicked.path, ({ wrapped }) => {
      const next = new Set(wrapped)
      if (!next.delete(clicked.line)) next.add(clicked.line)
      return { wrapped: next }
    }),
  }))
}
