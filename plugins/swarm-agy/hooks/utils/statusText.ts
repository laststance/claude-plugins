import type { SwarmView } from '../../types'
import { STATUS_COLUMNS } from '../constants'
import { layoutRows } from './layoutRows'

/**
 * Writes what `/swarm-agy status` prints: every worker, also the ones the rows had no place for.
 *
 * @param view - The swarm as it is now.
 * @returns One line for each worker, or a hint when there is none.
 * @example
 * statusText(emptyView) // => 'swarm-agy is on. No workers. Type /swarm-agy <task> to start some.'
 */
export function statusText(view: SwarmView): string {
  const rows = layoutRows(view, { rows: view.workers.length + 1, columns: STATUS_COLUMNS })
  return rows.length === 0 ? 'swarm-agy is on. No workers. Type /swarm-agy <task> to start some.' : rows.map(row => row.text).join('\n')
}
