import type { Step } from '../../types'
import { RESERVED_ROWS } from '../constants'

/**
 * Picks the steps a low terminal has room for: the one in progress, the one before it and what follows.
 *
 * @param steps - The whole list.
 * @param maxRows - The rows the band may take, from the engine.
 * @returns The steps to draw, and how many are left out above and below them.
 * @example
 * stepsInView(sevenSteps, 40) // => { above: 0, steps: sevenSteps, below: 0 }
 */
export function stepsInView(steps: readonly Step[], maxRows: number): { above: number; steps: readonly Step[]; below: number } {
  // The intro takes the one other row
  if (steps.length < maxRows) return { above: 0, steps, below: 0 }

  const room = Math.max(1, maxRows - RESERVED_ROWS)
  const activeIndex = steps.findIndex(step => step.status !== 'completed')
  const above = Math.max(0, Math.min(activeIndex - 1, steps.length - room))
  const shown = steps.slice(above, above + room)
  return { above, steps: shown, below: steps.length - above - shown.length }
}
