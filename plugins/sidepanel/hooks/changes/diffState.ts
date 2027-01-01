import type { ChangesView } from '../../types'
import { NOTHING_REMEMBERED } from './lineMemory'
import type { LineMemories } from './lineMemory'
import type { Diff, DiffStatus } from './types'

/** One reading of Git with what the person opened in it. */
export type Reading = {
  status: DiffStatus
  memories: LineMemories
  /** The files `▥` names, in the seconds after they changed; `null` most of the time. */
  changedNow: readonly string[] | null
}

/** What shows before the first reading, and after a reload of the mod, which reads Git again. */
const FIRST: Reading = { status: { kind: 'loading' }, memories: NOTHING_REMEMBERED, changedNow: null }

/**
 * The readings in memory by the number the view knows them under. They are not in `$.state`: a diff can be megabytes long,
 * and each row of the wheel would copy it. A new one shows when the view names it, in the same write as the row it begins
 * at, so a write that Claude Code refuses changes nothing.
 */
const readings = new Map<number, Reading>()

/** The reading that shows, and the last number given. */
let shown: Reading = FIRST
let lastNumber = 0

/**
 * Gives the reading a view belongs to.
 *
 * @param view - From `$.state`.
 * @returns The reading; `loading` for a view that was restored, or that is older than this copy of the mod.
 */
export function getReading(view: Pick<ChangesView, 'reading'>): Reading {
  return readings.get(view.reading) ?? FIRST
}

/**
 * Gives the diff of a reading.
 *
 * @param reading - From {@link getReading}.
 * @returns `null` while there is none.
 */
export function diffIn({ status }: Reading): Diff | null {
  return status.kind === 'ready' ? status.diff : null
}

/**
 * Gives what Git told last, as it shows. The reader of Git goes on from it.
 *
 * @returns The status; `loading` before the first reading.
 */
export function getDiffStatus(): DiffStatus {
  return shown.status
}

/**
 * Keeps a reading that a view is about to name; only `changeShown` calls it.
 *
 * @param reading - The reading.
 * @returns Its number.
 */
export function addReading(reading: Reading): number {
  lastNumber += 1
  readings.set(lastNumber, reading)
  return lastNumber
}

/**
 * Notes that a view names a reading now, and lets go of those before it. The last one stays for a drawing that is on its way.
 *
 * @param number - From {@link addReading}.
 */
export function showReading(number: number): void {
  shown = readings.get(number) ?? shown
  for (const older of readings.keys()) if (older < number - 1) readings.delete(older)
}
