import { HOLD_LIMIT_MS } from '../constants'
import type { Report } from '../types'

/**
 * Says whether the held reports go to Claude now; {@link register} asks it after every turn and every second. Each delivery
 * makes Claude read its whole conversation again, so reports wait for each other.
 *
 * @param held - The reports not delivered yet.
 * @param isAnyWorkerBusy - Whether a worker starts or runs.
 * @param now - `$.clock.now()`.
 * @returns
 * - `true` when no worker is busy, when one asks something or has failed, and when a report has waited ten minutes
 * - `false` while there is nothing to deliver, or something to wait for
 * @example
 * isDeliveryDue([finishedReport], true, 60_000) // => false
 * isDeliveryDue([finishedReport], false, 60_000) // => true
 */
export function isDeliveryDue(held: readonly Report[], isAnyWorkerBusy: boolean, now: number): boolean {
  if (held.length === 0) return false
  // Nobody left to wait for
  if (!isAnyWorkerBusy) return true
  return held.some(report => report.state === 'waiting' || report.state === 'failed' || now - report.heldSince >= HOLD_LIMIT_MS)
}
