import type { WorkerView } from '../../types'
import { MS_PER_SECOND, STATE_MARKS, TIME_FROM_COLUMNS, TOKENS_FROM_COLUMNS } from '../constants'
import { formatDuration } from './formatDuration'
import { formatTokens } from './formatTokens'
import { toOneLine } from './toOneLine'

/**
 * Writes one worker in one row; {@link layoutRows} calls it for each worker that fits. On a narrow terminal the tokens go
 * first, then the time, and what the worker does is cut so that the rest stays on the row.
 *
 * @param worker - The worker.
 * @param now - The clock the running time is counted against.
 * @param nameWidth - The width of the longest name, so that the columns line up.
 * @param columns - The width of the row.
 * @returns The row.
 * @example
 * workerRow(scout, 72_000, 5, 100) // => ' ● scout  hydrogen  ls · 1m12s · 41k'
 */
export function workerRow(worker: WorkerView, now: number, nameWidth: number, columns: number): string {
  const isCounting = worker.state === 'running' || worker.state === 'starting'
  const seconds = isCounting ? Math.max(0, Math.floor((now - worker.startedAt) / MS_PER_SECOND)) : worker.seconds
  const tail = [
    ...(columns >= TIME_FROM_COLUMNS ? [formatDuration(seconds)] : []),
    ...(columns >= TOKENS_FROM_COLUMNS && worker.tokens > 0 ? [formatTokens(worker.tokens)] : []),
  ]
    .map(part => ` · ${part}`)
    .join('')
  // `gemini-4-neon` is `neon` here: every worker runs a Gemini model
  const head = ` ${STATE_MARKS[worker.state]} ${worker.name.padEnd(nameWidth)}  ${worker.model.replace(/^gemini-(4-)?/, '')}  `
  const detail = toOneLine(worker.detail)
  const room = columns - head.length - tail.length

  return `${head}${detail.length > room ? `${detail.slice(0, Math.max(room - 1, 0))}…` : detail}${tail}`
}
