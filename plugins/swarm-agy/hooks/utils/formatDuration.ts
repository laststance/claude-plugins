import { SECONDS_PER_MINUTE } from '../constants'

/**
 * Writes a duration for a worker row; {@link workerRow} calls it.
 *
 * @param seconds - Whole seconds.
 * @returns Seconds, or minutes and seconds from one minute on.
 * @example
 * formatDuration(41) // => '41s'
 * formatDuration(72) // => '1m12s'
 */
export const formatDuration = (seconds: number): string =>
  seconds < SECONDS_PER_MINUTE
    ? `${seconds}s`
    : `${Math.floor(seconds / SECONDS_PER_MINUTE)}m${String(seconds % SECONDS_PER_MINUTE).padStart(2, '0')}s`
