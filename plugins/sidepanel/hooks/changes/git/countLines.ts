import type { EngineInterface } from 'claude-code'

import type { NewSide } from '../types'
import { countArguments } from './gitArguments'
import { runGit } from './runGit'

/**
 * Counts the lines of many files with one command: for the bar after the last hunk, and for `+68` on an untracked file before
 * it is read.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @param where - As in {@link countArguments}.
 * @param paths - The files.
 * @returns The counts by path. A file that is empty, binary or gone has none.
 */
export async function countLines(
  $: EngineInterface,
  top: string,
  where: NewSide | 'untracked',
  paths: readonly string[],
): Promise<Map<string, number>> {
  // Without a path Git would count the whole repository
  if (paths.length === 0) return new Map()
  const { stdout } = await runGit($, top, countArguments(where, paths), [0, 1])
  const beforePath = typeof where === 'string' ? '' : `${where.tree}:`
  return new Map(Array.from(stdout.matchAll(/([^\0]+)\0(\d+)\n/g), ([, path = '', count]) => [path.slice(beforePath.length), Number(count)]))
}
