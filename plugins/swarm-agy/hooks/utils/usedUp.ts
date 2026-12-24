import type { Limit } from '../types'

/**
 * Says that a Gemini limit is used up; the `spawn` tool asks it, so that no worker starts only to fail, and a failure
 * quotes it.
 *
 * @param limits - The limits as {@link limitsIn} last read them.
 * @param now - `$.clock.now()`.
 * @returns The sentence, or `undefined` while something is left or the limit has been reset since.
 * @example
 * usedUp([{ window: '5h', left: 0, resetsAt: '2026-12-24T15:47:55Z' }], Date.parse('2026-12-24T15:00:00Z'))
 * // => 'the Gemini 5h limit is used up; it resets at 2026-12-24T15:47:55Z'
 */
export function usedUp(limits: readonly Limit[], now: number): string | undefined {
  const emptyLimit = limits.find(limit => limit.left === 0 && !(Date.parse(limit.resetsAt) <= now))
  return emptyLimit === undefined ? undefined : `the Gemini ${emptyLimit.window} limit is used up; it resets at ${emptyLimit.resetsAt}`
}
