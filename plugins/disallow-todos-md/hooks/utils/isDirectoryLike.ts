/** A path that can only be a directory by how it is spelled: `docs/`, `.`, `..`, `../..`. */
const DIRECTORY_SPELLING = /(?:^|[\\/])\.{1,2}$|[\\/]$/

/**
 * Tells whether a destination is spelled as a directory, so that what a copy writes there is named after its source.
 *
 * Why it exists: `cp notes.md docs/` creates `docs/notes.md`, so the name that ends up on disk is the
 * source's. Called by {@link findCopyDestination}, which cannot look at the file system to know a plain word is a directory.
 *
 * @param destination - The last operand of a copy, move or link, quotes already removed.
 * @returns
 * - `true` for a path that ends in a separator, or ends in `.` or `..`
 * - `false` for any other word, which may still be a directory that only the file system knows
 * @example
 * isDirectoryLike('docs/') // => true
 * isDirectoryLike('..') // => true
 * isDirectoryLike('docs') // => false
 */
export function isDirectoryLike(destination: string): boolean {
  return DIRECTORY_SPELLING.test(destination)
}
