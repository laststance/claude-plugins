import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Panel, Whole } from '../../types'
import { markChanged } from '../utils/changeMark'

/** A panel nobody has opened yet. */
export const EMPTY_PANEL: Panel = { isOpen: false, tabs: [], activeId: '', nextNumber: 1 }

/** The tabs. `claude plugin validate` wants an atom in the file that reads it, so all access is through this one. */
const panelAtom = atom({ plugin: 'sidepanel', key: 'panel' } as const, EMPTY_PANEL)

/** The main prompt's draft while the panel has the whole window. */
const wholeAtom = atom({ plugin: 'sidepanel', key: 'whole' } as const, null as Whole)

/**
 * Reads the tabs; a drawing that calls it is drawn again when they change.
 *
 * @param $ - The engine interface.
 */
export async function getPanel($: EngineInterface): Promise<Panel> {
  return await read($, panelAtom)
}

/**
 * Changes the tabs. A tool names its tab and sets its spinner with it, through `movePanel`.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param change - Gives the new tabs; it runs again when another change came first.
 * @example
 * await changePanel($, panel => movePanel(panel, { kind: 'busy', id: 'tab-2', isBusy: true }))
 */
export async function changePanel($: EngineInterface, change: (panel: Panel) => Panel): Promise<void> {
  await update($, panelAtom, change)
  markChanged()
}

/**
 * Reads where the panel is on its way to the whole window and back.
 *
 * @param $ - The engine interface.
 */
export async function getWhole($: EngineInterface): Promise<Whole> {
  return await read($, wholeAtom)
}

/**
 * Changes where the panel is on its way to the whole window and back.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param change - Gives the new state; it runs again when another change came first.
 */
export async function changeWhole($: EngineInterface, change: (whole: Whole) => Whole): Promise<void> {
  await update($, wholeAtom, change)
}
