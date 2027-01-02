import type { LeftOut } from '../../../types'
import type { ListedFile } from './parseList'

/**
 * Adds to Git's list what neither tree of a turn holds: files of more than 4 MiB and repositories inside this one. One whose
 * size and time are the same at both ends of the turn did not change.
 *
 * @param listed - What {@link parseList} gave for the two trees.
 * @param start - What was left out when the turn began.
 * @param end - What was left out when it ended.
 * @returns The files of the turn.
 */
export function addLeftOut(listed: readonly ListedFile[], start: LeftOut, end: LeftOut): ListedFile[] {
  const files = new Map(listed.map(file => [file.path, file]))
  for (const path of new Set([...Object.keys(start), ...Object.keys(end)])) {
    const before = start[path]
    const after = end[path]
    const file = files.get(path)
    files.delete(path)
    if (before !== undefined && after !== undefined && before.size === after.size && before.mtimeMs === after.mtimeMs) continue
    // On the side where it was not left out a tree can have it: a file that was small then, or not changed since its commit
    const wasThere = before !== undefined || (file !== undefined && file.state !== 'A')
    const isThere = after !== undefined || (file !== undefined && file.state !== 'D')
    files.set(path, {
      path,
      oldPath: null,
      state: !wasThere ? 'A' : isThere ? 'M' : 'D',
      oldMode: '',
      newMode: '',
      added: 0,
      removed: 0,
      isBinary: false,
      note: (after ?? before)?.kind === 'repository' ? 'Git repository' : 'Too large to show',
    })
  }
  return [...files.values()]
}
