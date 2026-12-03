import { PROTECTED_NAMES } from '../constants'
import { baseName } from './baseName'

/**
 * Tells whether a path names a file this mod protects: TODOS.md or TODO.md, in any directory and any letter case.
 *
 * Only the last component counts, and it must be the whole name: `MY_TODOS.md.bak`, `TODOS.md.bak`
 * and `todos.mdx` are other files. Called by every rule for each path a tool or a command writes.
 *
 * @param path - A path as a tool input or a command spelled it, quotes already removed.
 * @returns
 * - `true` when the last component is `TODOS.md` or `TODO.md` in any letter case
 * - `false` for any other name, and for a path that ends in a separator (a directory)
 * @example
 * isProtectedPath('./docs/Todos.MD') // => true
 * isProtectedPath('MY_TODOS.md.bak') // => false
 * isProtectedPath('docs/TODOS.md/') // => false
 */
export function isProtectedPath(path: string): boolean {
  return PROTECTED_NAMES.has(baseName(path.trim()).toLowerCase())
}
