import type { Step } from '../../types'
import { MAX_STEPS } from '../constants'
import { toOneLine } from './toOneLine'

/**
 * Reads the steps of a whole list, as Claude sent them to `update_plan`.
 *
 * Claude writes the input, so a wrong shape is normal here: an entry without text is left out, an unknown status is `pending`.
 *
 * @param items - The `items` of the call, unchecked.
 * @returns The steps that can be drawn; empty when none was usable.
 * @example
 * readSteps([{ content: 'Run the tests', status: 'in_progress' }])
 * // => [{ content: 'Run the tests', status: 'in_progress' }]
 */
export function readSteps(items: unknown): Step[] {
  // No list is the same as an empty one: the caller answers both with one message to Claude
  if (!Array.isArray(items)) return []
  return items
    .map((item): Step => {
      const status = item?.status
      return { content: toOneLine(item?.content), status: status === 'completed' || status === 'in_progress' ? status : 'pending' }
    })
    .filter(step => step.content !== '')
    .slice(0, MAX_STEPS)
}
