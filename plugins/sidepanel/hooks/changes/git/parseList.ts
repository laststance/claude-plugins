import type { FileState } from '../types'

/** One changed file of Git's list, before its patch is read. */
export type ListedFile = {
  path: string
  /** The name before a rename, else `null`. */
  oldPath: string | null
  state: FileState
  /** Six digits such as `100644`, or `000000` where the file is not there. */
  oldMode: string
  newMode: string
  added: number
  removed: number
  isBinary: boolean
  /** What stands under the header in the place of lines, `null` where the patch tells. */
  note: string | null
}

/** Git's letters that are not a file's letter in the tree: `T` is a file that became a link, or the other way round. */
const STATES: Record<string, FileState> = { A: 'A', D: 'D', R: 'R', U: 'U' }

/**
 * Reads what `git diff --raw --numstat -z` wrote: first an entry for each file with its modes and its letter, then an entry
 * with its counts.
 *
 * @param output - Git's output. Names stand in it as they are, without quotes.
 * @returns One entry for each path, in Git's order.
 * @example
 * parseList(':100644 100644 1a 2b M\0a.ts\0' + '2\t1\ta.ts\0')
 * // => [{ path: 'a.ts', oldPath: null, state: 'M', added: 2, removed: 1, ... }]
 */
export function parseList(output: string): ListedFile[] {
  const fields = output.split('\0')
  const files = new Map<string, ListedFile>()
  let at = 0

  while (fields[at]?.startsWith(':')) {
    const [oldMode = '', newMode = '', , , letter = ''] = (fields[at] ?? '').slice(1).split(' ')
    const isRenamed = letter.startsWith('R')
    const path = fields[at + (isRenamed ? 2 : 1)] ?? ''
    // A file in conflict stands here twice: with `U`, and as the difference to one of its sides
    const isInConflict = files.get(path)?.state === 'U'
    files.set(path, {
      path,
      oldPath: isRenamed ? (fields[at + 1] ?? '') : null,
      state: isInConflict ? 'U' : (STATES[letter.charAt(0)] ?? 'M'),
      oldMode,
      newMode,
      added: 0,
      removed: 0,
      isBinary: false,
      note: null,
    })
    at += isRenamed ? 3 : 2
  }

  while (at < fields.length - 1) {
    const [added = '', removed = '', ...name] = (fields[at] ?? '').split('\t')
    // The name of a renamed file is empty here, and both its names follow. Any other name can hold tabs
    const isRenamed = name.join('\t') === ''
    const file = files.get(isRenamed ? (fields[at + 2] ?? '') : name.join('\t'))
    if (file !== undefined) {
      file.isBinary = added === '-'
      // The second count of a file in conflict is the one that has lines
      file.added += Number(added) || 0
      file.removed += Number(removed) || 0
    }
    at += isRenamed ? 3 : 1
  }
  return [...files.values()]
}
