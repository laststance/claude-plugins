import type { SwarmView } from '../../types'
import { ROW_ORDER } from '../constants'

/**
 * Writes the first row: how many workers stand where, the Gemini limit, and what waits for the person. {@link layoutRows}
 * puts it on top; where there are no rows it is the whole display.
 *
 * @param view - The swarm as it is now.
 * @returns The row.
 * @example
 * summaryRow(view) // => 'agy · 1 waiting · 2 running · Gemini 5h 82% left'
 */
export function summaryRow(view: SwarmView): string {
  const counts = ROW_ORDER.map(state => ({ state, count: view.workers.filter(worker => worker.state === state).length }))
  return [
    'agy',
    ...counts.filter(({ count }) => count > 0).map(({ state, count }) => `${count} ${state}`),
    ...(view.quota === undefined ? [] : [`Gemini ${view.quota.window} ${view.quota.left}% left`]),
    ...(view.heldCount > 0 ? [`${view.heldCount} ${view.heldCount === 1 ? 'report' : 'reports'} held · /swarm-agy delivers`] : []),
  ].join(' · ')
}
