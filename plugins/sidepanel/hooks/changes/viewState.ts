import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { ChangesView } from '../../types'
import { markChanged } from '../utils/changeMark'

/** Changes as it opens for the first time, which is how the recording shows it. */
export const FIRST_VIEW: ChangesView = {
  scope: 'branch',
  base: null,
  commit: null,
  style: 'auto',
  isTreeShown: true,
  isTreeOver: false,
  menu: null,
  menuTop: 0,
  filter: '',
  filterField: '',
  isChangedOpen: true,
  isAllOpen: false,
  closedFolders: [],
  openFolders: [],
  collapsedFiles: [],
  shownLargeFiles: [],
  markedFile: null,
  diffTop: 0,
  layout: { columns: 0, isWide: false, isSplit: false },
  reading: 0,
  treeTop: 0,
  revision: 0,
}

/** What the person chose in Changes. `claude plugin validate` wants an atom in the file that reads it. */
const viewAtom = atom({ plugin: 'sidepanel', key: 'changes' } as const, FIRST_VIEW)

/**
 * Reads what the person chose; a drawing that calls it is drawn again when it changes.
 *
 * @param $ - The engine interface.
 */
export async function getView($: EngineInterface): Promise<ChangesView> {
  return await read($, viewAtom)
}

/**
 * Changes what the person chose.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param change - Gives the new view; it runs again when another change came first.
 */
export async function changeView($: EngineInterface, change: (view: ChangesView) => ChangesView): Promise<void> {
  await update($, viewAtom, change)
  markChanged()
}
