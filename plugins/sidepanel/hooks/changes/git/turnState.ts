import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Turn } from '../../../types'

/** The newest turn. `claude plugin validate` wants an atom in the file that reads it. */
const turnAtom = atom({ plugin: 'sidepanel', key: 'turn' } as const, null as Turn | null)

/**
 * Reads what is known of the newest turn. `$.state` keeps it over a reload of the mod, and `/clear` and `/resume` empty it.
 *
 * @param $ - The engine interface.
 * @returns `null` before the first turn, and after one outside a repository.
 */
export async function getTurn($: EngineInterface): Promise<Turn | null> {
  return await read($, turnAtom)
}

/**
 * Changes what is known of the newest turn.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param change - Gives the new value; it runs again when another change came first.
 */
export async function changeTurn($: EngineInterface, change: (turn: Turn | null) => Turn | null): Promise<void> {
  await update($, turnAtom, change)
}
