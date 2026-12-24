import type { Limit } from '../types'

/**
 * Reads the Gemini limits out of what `agy usage --json` printed; {@link register} calls it while workers run.
 *
 * @param output - What the command printed.
 * @returns The limits, or none when it printed something else: a display that is missing is better than workers that are.
 * @example
 * limitsIn(output) // => [{ window: 'week', left: 99, resetsAt: '2026-12-29T12:20:02Z' }]
 */
export function limitsIn(output: string): Limit[] {
  try {
    const groups: any[] = JSON.parse(output).command.data.groups
    const buckets: any[] = groups.find(group => String(group.name).startsWith('Gemini')).buckets
    return buckets
      .filter(bucket => typeof bucket.remaining_fraction === 'number')
      .map(bucket => ({
        window: bucket.window === 'weekly' ? 'week' : String(bucket.window),
        // Rounded down, but never to 0 while something is left: 0 means that no worker can run
        left: bucket.remaining_fraction <= 0 ? 0 : Math.max(1, Math.floor(bucket.remaining_fraction * 100)),
        resetsAt: String(bucket.reset_time ?? ''),
      }))
  } catch {
    // Not signed in, or another shape in a later agy
    return []
  }
}
