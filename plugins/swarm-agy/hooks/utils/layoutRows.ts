import type { SwarmView, WorkerState } from '../../types'
import { ROW_ORDER } from '../constants'
import { summaryRow } from './summaryRow'
import { workerRow } from './workerRow'

/**
 * Lays out the rows under the prompt, as many as the site has room for; the `StatusLine` hook of {@link register} draws them.
 *
 * @param view - The swarm as it is now.
 * @param room - How many rows are free, and how wide they are.
 * @returns
 * - The summary, then the workers that fit, the ones that need a look first, then `+N more`
 * - Nothing without workers and held reports, or without room
 * @example
 * layoutRows(view, { rows: 5, columns: 100 }).map(row => row.text)
 * // => ['agy · 1 running', ' ● scout  neon  ls · 12s']
 */
export function layoutRows(view: SwarmView, room: { rows: number; columns: number }): { text: string; state?: WorkerState }[] {
  if (view.workers.length === 0 && view.heldCount === 0) return []
  // The person's own status line may take every row
  if (room.rows <= 0) return []

  const workers = [...view.workers].sort((left, right) => ROW_ORDER.indexOf(left.state) - ROW_ORDER.indexOf(right.state))
  const freeRows = room.rows - 1
  // The last row counts the rest when not all of them fit
  const shownWorkers = workers.length <= freeRows ? workers : workers.slice(0, Math.max(freeRows - 1, 0))
  const hiddenCount = workers.length - shownWorkers.length
  const nameWidth = Math.max(0, ...shownWorkers.map(worker => worker.name.length))

  return [
    { text: summaryRow(view) },
    ...shownWorkers.map(worker => ({ text: workerRow(worker, view.now, nameWidth, room.columns), state: worker.state })),
    ...(hiddenCount > 0 && freeRows > 0 ? [{ text: ` +${hiddenCount} more · /swarm-agy status` }] : []),
  ]
}
