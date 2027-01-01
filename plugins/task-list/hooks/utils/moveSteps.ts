import type { PlanUpdate, Step } from '../../types'

/**
 * Applies `advance`, `done` and `start` to the list that stands, so that Claude does not send the whole list for each step.
 *
 * @param steps - The list as it stands.
 * @param move - What Claude sent; its numbers count from 1 and are in range.
 * @returns The new list, with at most one step in progress.
 * @example
 * moveSteps([{ content: 'a', status: 'in_progress' }, { content: 'b', status: 'pending' }], { advance: true })
 * // => a completed, b in progress
 */
export function moveSteps(steps: readonly Step[], { advance, done = [], start }: PlanUpdate): Step[] {
  const moved = steps.map((step, index): Step => {
    const isDone = done.includes(index + 1) || (advance === true && step.status === 'in_progress')
    return isDone ? { ...step, status: 'completed' } : step
  })
  const nextIndex = start !== undefined ? start - 1 : advance === true ? moved.findIndex(step => step.status === 'pending') : -1
  // Nothing starts: the last step is done, or only `done` was sent
  if (nextIndex === -1) return moved

  return moved.map((step, index): Step => {
    if (index === nextIndex) return { ...step, status: 'in_progress' }
    // Only one step is in progress at a time
    return step.status === 'in_progress' ? { ...step, status: 'pending' } : step
  })
}
