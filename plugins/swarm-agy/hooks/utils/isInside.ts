import type { Worktree } from '../types'

/** One spelling for paths that macOS takes for the same file: it ignores case, and how an accent is written. */
const toComparable = (path: string) => path.normalize('NFC').toLowerCase()

/**
 * Says whether a change to a path stays in a worktree; {@link isAllowed} asks it for each path of a file change.
 *
 * @param path - The absolute path a worker wants to change.
 * @param worktree - The worker's worktree.
 * @returns
 * - `true` for a file in the worktree
 * - `false` for any other place, for a way out through `..` or a symbolic link, and for git's own files
 * @example
 * isInside('/work/tree/src/a.ts', { path: '/work/tree', branch: 'b', links: [] }) // => true
 * isInside('/work/tree/../a.ts', { path: '/work/tree', branch: 'b', links: [] }) // => false
 */
export function isInside(path: string, worktree: Worktree): boolean {
  // Exactly its folder: `/work/tree-other` begins like `/work/tree`
  if (!path.startsWith(`${worktree.path}/`)) return false
  const parts = toComparable(path.slice(worktree.path.length + 1)).split('/')
  // `..` leads out, and a change in `.git` can make git run a program
  if (parts.some(part => part === '..' || part === '.git')) return false

  const relativePath = parts.filter(part => part !== '' && part !== '.').join('/')
  const isThroughLink = worktree.links.map(toComparable).some(link => relativePath === link || relativePath.startsWith(`${link}/`))
  return relativePath !== '' && !isThroughLink
}
