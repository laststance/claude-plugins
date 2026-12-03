import { PROTECTED_NAMES } from '../constants'
import { baseName } from './baseName'

/** The default data stream of a Windows file, which a name may end in (`TODOS.md::$DATA`) and still be the same file. */
const DEFAULT_STREAM_SUFFIX = '::$data'

/**
 * Takes off what Windows ignores at the end of a name: dots, spaces and the `::$DATA` stream. One pass from the
 * end, so that a name that is a long run of dots costs time in proportion to its length.
 */
function withoutIgnoredEnding(name: string): string {
  let end = name.length

  while (end > 0) {
    const lastCharacter = name.charAt(end - 1)
    if (lastCharacter === '.' || lastCharacter === ' ') {
      end -= 1
    } else if (end >= DEFAULT_STREAM_SUFFIX.length && name.slice(end - DEFAULT_STREAM_SUFFIX.length, end).toLowerCase() === DEFAULT_STREAM_SUFFIX) {
      end -= DEFAULT_STREAM_SUFFIX.length
    } else {
      break
    }
  }

  return name.slice(0, end)
}

/**
 * Tells whether a path names a file this mod protects: TODOS.md or TODO.md, in any directory and any letter case.
 *
 * Only the last component counts, and it must be the whole name: `MY_TODOS.md.bak`, `TODOS.md.bak`
 * and `todos.mdx` are other files. Dots and spaces at the end of the name, and a `::$DATA` stream, are
 * ignored, as Windows does (`TODOS.md.` is `TODOS.md` there). Called by every rule for each path a tool or a command writes.
 *
 * @param path - A path as a tool input or a command spelled it, quotes already removed.
 * @returns
 * - `true` when the last component is `TODOS.md` or `TODO.md` in any letter case
 * - `false` for any other name, and for a path that ends in a separator (a directory)
 * @example
 * isProtectedPath('./docs/Todos.MD') // => true
 * isProtectedPath('C:\\repo\\TODOS.md::$DATA') // => true
 * isProtectedPath('TODOS.md. ') // => true
 * isProtectedPath('MY_TODOS.md.bak') // => false
 * isProtectedPath('docs/TODOS.md/') // => false
 */
export function isProtectedPath(path: string): boolean {
  return PROTECTED_NAMES.has(withoutIgnoredEnding(baseName(path.trim())).toLowerCase())
}
