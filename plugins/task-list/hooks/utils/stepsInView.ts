import type { Step } from '../../types'
import { RESERVED_ROWS, TOP_MARGIN } from '../constants'

/** The part of a task list that fits above the prompt. */
type View = {
  /** The free rows above it; 0 where the steps need them. */
  topMargin: number
  isIntroShown: boolean
  /** How many steps are left out above the drawn ones. */
  above: number
  steps: readonly Step[]
  /** How many steps are left out below the drawn ones. */
  below: number
}

/**
 * Picks what a low terminal has room for, so that the step in progress is always on the screen.
 *
 * @param steps - The whole list.
 * @param maxRows - The rows the task list may take, from the engine.
 * @returns What to draw; it never takes more than `maxRows` rows.
 * @example
 * // five steps, the third in progress, in 4 rows: the intro, "+2 above", the third step and "+2 below"
 * stepsInView([a, b, c, d, e], 4) // => { topMargin: 0, isIntroShown: true, above: 2, steps: [c], below: 2 }
 */
export function stepsInView(steps: readonly Step[], maxRows: number): View {
  // Everything fits; the intro takes the one other row
  if (steps.length < maxRows) return { topMargin: steps.length + TOP_MARGIN < maxRows ? TOP_MARGIN : 0, isIntroShown: true, above: 0, steps, below: 0 }

  const startedIndex = steps.findLastIndex(step => step.status === 'in_progress')
  // Nothing runs, as after {"done": [1]}: the next step is what the person looks for
  const activeIndex = startedIndex === -1 ? Math.max(0, steps.findIndex(step => step.status === 'pending')) : startedIndex
  const stepRows = maxRows - RESERVED_ROWS
  // Not even one step fits beside the intro and the two "more" lines, so the step stands alone
  if (stepRows < 1) return { topMargin: 0, isIntroShown: false, above: 0, steps: steps.slice(activeIndex, activeIndex + 1), below: 0 }

  // With room for it, the step before shows what was done last
  const firstIndex = stepRows === 1 ? activeIndex : activeIndex - 1
  const above = Math.max(0, Math.min(firstIndex, steps.length - stepRows))
  const shown = steps.slice(above, above + stepRows)
  return { topMargin: 0, isIntroShown: true, above, steps: shown, below: steps.length - above - shown.length }
}
