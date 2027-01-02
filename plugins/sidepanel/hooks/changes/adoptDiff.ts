import type { EngineInterface } from 'claude-code'

import type { ChangesView } from '../../types'
import { carryLines } from './carryLines'
import { changeShown } from './changeShown'
import { getReading } from './diffState'
import { findChangedFiles } from './findChangedFiles'
import { giveFilterField } from './giveFilterField'
import { isCovered } from './isCovered'
import { NOTHING_REMEMBERED } from './lineMemory'
import { getPlace } from './placeState'
import { rowsOf } from './rowsOf'
import type { Diff, DiffStatus } from './types'
import { getView } from './viewState'

/** How long `▥` names what changed. */
const NOTICE_MS = 5000

/** Counts the readings, so that one that took longer does not replace a newer one. */
let newest = 0

/** A reading that came while a menu or the tree lay over the diff, with its number; it shows when they are gone. */
let held: { status: Extract<DiffStatus, { kind: 'ready' }>; number: number } | null = null

/**
 * Shows a new reading of Git. Every reading ends here: the rows change, and the line the person reads stays where it is.
 *
 * @param $ - The engine interface.
 * @param next - What Git told.
 * @param waited - The number of a reading that waited; each other one is newer than all before it.
 */
export async function adoptDiff($: EngineInterface, next: DiffStatus, waited?: number): Promise<void> {
  const shown = getReading(await getView($)).status
  // Only the words `Refreshing…` or an error change
  if (shown.kind === 'ready' && next.kind === 'ready' && shown.diff === next.diff) {
    // They hold for the reading that waits too, which takes the place of this one later
    if (held !== null) held = { ...held, status: { ...next, diff: held.status.diff } }
    await changeShown($, () => ({ status: next }))
    return
  }
  // A row of the last session is a row of another file as long as code above it is missing, so `Loading…` stays until then
  if (shown.kind !== 'ready' && (await isMissingAbove($, next))) return
  const number = waited ?? ++newest
  const view = await getView($)
  const isOther = shown.kind !== 'ready' || next.kind !== 'ready' || !isSameComparison(shown.diff, next.diff)
  if (shown.kind === 'ready' && next.kind === 'ready' && isCovered(view) && (!isOther || hasMovedOn(view, shown.diff, next.diff))) {
    held = { status: next, number }
    // Git has answered, so only the rows wait
    await changeShown($, () => ({ status: { ...shown, isRefreshing: next.isRefreshing, error: next.error } }))
    return
  }
  if (isOther) {
    await changeShown($, () => ({ status: next, memories: NOTHING_REMEMBERED, changedNow: null }))
    held = null
    // The filter field is not drawn without a repository, and comes back with it
    if (next.kind === 'no-repository') await giveFilterField($)
    return
  }
  const memories = await carryAll($, next.diff)
  if (number !== newest) return
  const changed = findChangedFiles(shown.diff, next.diff)
  await changeShown($, ({ changedNow }) => ({ status: next, memories, changedNow: changed.length > 0 ? changed : changedNow }))
  held = null
  if (changed.length > 0) endNotice($, changed)
}

/**
 * Shows the reading that waited, once nothing lies over the diff any more; the drawing asks for it.
 *
 * @param $ - The engine interface.
 */
export async function adoptHeldDiff($: EngineInterface): Promise<void> {
  // After `/resume` the view shows no reading, and this one is of the session before
  if (getReading(await getView($)).status.kind !== 'ready') held = null
  // It is held until its rows show: a write that Claude Code refuses leaves it for the next try
  if (held !== null) await adoptDiff($, held.status, held.number)
}

/**
 * Tells whether a reading waits.
 *
 * @returns `true` from a reading under an open menu or tree until {@link adoptHeldDiff}.
 */
export function hasHeldDiff(): boolean {
  return held !== null
}

/** Whether two readings compare the same things; else what was opened in one means nothing in the other. */
const isSameComparison = (left: Diff, right: Diff) => left.comparison === right.comparison

/** Whether another commit or turn shows without a press: the newest one is another one now. What the person picks shows at once. */
const hasMovedOn = (view: ChangesView, left: Diff, right: Diff) =>
  left.scope === right.scope && (right.scope === 'last-turn' || (right.scope === 'commit' && view.commit === null))

/** Whether the first row that shows has code above it that Git has not told yet. */
async function isMissingAbove($: EngineInterface, next: DiffStatus): Promise<boolean> {
  const view = await getView($)
  const rows = rowsOf(view, { status: next, memories: NOTHING_REMEMBERED, changedNow: null })
  return rows.slice(0, view.diffTop).some(row => row.kind !== 'more' && row.file.body.kind === 'waiting')
}

/** Takes over what is open. A press during the reading can have opened more, and then it starts again. */
async function carryAll($: EngineInterface, next: Diff) {
  for (;;) {
    const { memories } = getReading(await getView($))
    const carried = await carryLines($, next, memories, await findNearFiles($))
    if (getReading(await getView($)).memories === memories) return carried
  }
}

/** Lists the files on the screen, and one screen above and below. */
async function findNearFiles($: EngineInterface): Promise<Set<string>> {
  const view = await getView($)
  const height = getPlace()?.bodyRows ?? 0
  const rows = rowsOf(view, getReading(view)).slice(Math.max(0, view.diffTop - height), view.diffTop + 2 * height)
  return new Set(rows.flatMap(row => (row.kind === 'more' ? [] : [row.file.path])))
}

/** Takes the names of changed files away from `▥` after five seconds, unless others changed meanwhile. */
function endNotice($: EngineInterface, paths: readonly string[]): void {
  void $.clock.after(NOTICE_MS, async () => {
    if (getReading(await getView($)).changedNow === paths) await changeShown($, () => ({ changedNow: null }))
  })
}
