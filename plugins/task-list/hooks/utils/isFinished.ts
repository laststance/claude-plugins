import type { Plan } from '../../types'

/**
 * Tells whether a task list has no work left, so that the band folds it to one row and the next turn drops it.
 *
 * @param plan - The list as it stands.
 * @returns `true` when every step is completed, `false` while one is pending or in progress.
 * @example
 * isFinished({ intro: '', steps: [{ content: 'Run the tests', status: 'completed' }] }) // => true
 */
export function isFinished(plan: Plan): boolean {
  return plan.steps.every(step => step.status === 'completed')
}
