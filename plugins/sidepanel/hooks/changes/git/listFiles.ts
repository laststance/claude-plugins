import type { EngineInterface } from 'claude-code'

import { findTop } from './findTop'
import { KNOWN_ARGUMENTS } from './gitArguments'
import { isGone } from './isGone'
import { runGit } from './runGit'

/** One entry of a folder in `All files`. */
export type FolderEntry = { name: string; isFolder: boolean }

/** Every file the filter looks through. `isCut`: Git wrote more than the 4 MiB Claude Code hands over, so some are missing. */
export type KnownFiles = { paths: readonly string[]; isCut: boolean }

/**
 * Lists one folder of the repository, dot folders too; opening a folder of `All files` runs it.
 *
 * @param $ - The engine interface.
 * @param folder - From the top folder of the repository, `''` for the top folder itself.
 * @returns The entries, folders first, each group by name; none when the folder is gone.
 * @throws When the folder cannot be read.
 */
export async function listFolder($: EngineInterface, folder: string): Promise<FolderEntry[]> {
  const top = await findTop($)
  if (top === null) return []
  const entries = await $.fs.list(`${top}/${folder}`).catch(error => {
    if (isGone(error)) return []
    throw error
  })
  return entries
    .map(({ name, kind }) => ({ name, isFolder: kind === 'dir' }))
    .sort((left, right) => Number(right.isFolder) - Number(left.isFolder) || left.name.localeCompare(right.name))
}

/**
 * Lists every file Git knows or would track, for the filter over `All files`.
 *
 * @param $ - The engine interface.
 * @returns The paths from the top folder of the repository, by name.
 */
export async function listKnownFiles($: EngineInterface): Promise<KnownFiles> {
  const top = await findTop($)
  if (top === null) return { paths: [], isCut: false }
  const { stdout, isCut } = await runGit($, top, KNOWN_ARGUMENTS)
  const paths = stdout
    .split('\0')
    // What stands after the last one is nothing, or a name that was cut
    .slice(0, -1)
    // What ends in `/` is a repository inside this one
    .filter(path => !path.endsWith('/'))
    .sort()
  return { paths, isCut }
}
