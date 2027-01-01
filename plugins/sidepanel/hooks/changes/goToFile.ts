import type { EngineInterface } from 'claude-code'

import { getReading } from './diffState'
import { rowsOf } from './rowsOf'
import { changeView } from './viewState'

/**
 * Brings a file's diff to the top and marks the file in the tree; a press on it in the tree or beside `▥` runs this. A tree
 * that lies over the diff closes.
 *
 * @param $ - The engine interface.
 * @param path - The file.
 */
export async function goToFile($: EngineInterface, path: string): Promise<void> {
  await changeView($, view => {
    // Somebody who asks for a file wants to see more than its header
    const next = { ...view, markedFile: path, isTreeOver: false, menu: null, collapsedFiles: view.collapsedFiles.filter(other => other !== path) }
    const top = rowsOf(next, getReading(next)).findIndex(row => row.kind === 'header' && row.file.path === path)
    return { ...next, diffTop: top === -1 ? view.diffTop : top }
  })
}
