import type { ChangesView } from '../../types'
import { diffIn, getReading } from './diffState'
import { getLists } from './folderState'
import { layoutTree } from './layout/layoutTree'
import type { TreeRow } from './layout/layoutTree'
import type { ChangedFile } from './types'

/** The files of a diff that was not read yet; always the same list, so that the tree made from it stays valid. */
const NO_FILES: readonly ChangedFile[] = []

/**
 * Gives the rows of the file tree as the drawing has them; the drawing and the wheel call it.
 *
 * @param view - What the person chose.
 */
export function treeOf(view: ChangesView): readonly TreeRow[] {
  const { folders, known } = getLists()
  return layoutTree({ files: diffIn(getReading(view))?.files ?? NO_FILES, view, folders, known })
}
