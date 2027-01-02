import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Turn } from '../../../types'

/** The newest turn. `claude plugin validate` wants an atom in the file that reads it. */
const turnAtom = atom({ plugin: 'sidepanel', key: 'turn' } as const, null as Turn | null)

/**
 * What is known of it now; `undefined` until it was read after a load of the mod. A record is taken long after the event that asked
 * for it, and all reads of `$.state` in one dispatch give the state of one moment.
 */
let known: Turn | null | undefined

/**
 * Reads what is known of the newest turn. `$.state` keeps it over a reload of the mod.
 *
 * @param $ - The engine interface.
 * @returns `null` before the first turn, and after one outside a repository.
 */
export async function getTurn($: EngineInterface): Promise<Turn | null> {
  const kept = known === undefined ? await read($, turnAtom) : null
  // Another event can have changed it meanwhile
  if (known === undefined) known = kept
  return known
}

/**
 * Changes what is known of the newest turn.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param change - Gives the new value.
 */
export async function changeTurn($: EngineInterface, change: (turn: Turn | null) => Turn | null): Promise<void> {
  known = change(await getTurn($))
  await update($, turnAtom, () => known ?? null)
}
