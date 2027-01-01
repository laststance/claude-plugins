import type { PlanUpdate, Step } from '../../types'

/**
 * Applies `advance`, `done` and `start` to the list that stands, so that Claude does not send the whole list for each step.
 *
 * Several steps can be in progress: one runs in a subagent while Claude works on the next. So `start` leaves the others as they are.
 *
 * @param steps - The list as it stands.
 * @param move - What Claude sent to `update_plan`; its numbers count from 1 and are in range.
 * @returns The new list.
 * @example
 * moveSteps([{ content: 'a', status: 'in_progress' }, { content: 'b', status: 'pending' }], { advance: true })
 * // => [{ content: 'a', status: 'completed' }, { content: 'b', status: 'in_progress' }]
 */
export function moveSteps(steps: readonly Step[], { advance, done = [], start }: PlanUpdate): Step[] {
  // The step Claude works on itself is the last one it started; those before it go on in the background
  const advancedIndex = advance === true ? steps.findLastIndex(step => step.status === 'in_progress') : -1
  const moved = steps.map((step, index): Step => (index === advancedIndex || done.includes(index + 1) ? { ...step, status: 'completed' } : step))

  // A number Claude names wins over "the next one", which is the first that nobody has begun
  const firstPendingIndex = advance === true ? moved.findIndex(step => step.status === 'pending') : -1
  const startedIndex = start === undefined ? firstPendingIndex : start - 1
  return moved.map((step, index): Step => (index === startedIndex ? { ...step, status: 'in_progress' } : step))
}
