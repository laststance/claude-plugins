import type { EngineInterface } from 'claude-code'

import type { Commit } from '../types'
import { findTop } from './findTop'
import { COMMITS_ARGUMENTS } from './gitArguments'
import { runGit } from './runGit'

/**
 * Lists the commits that can be picked, for the menu of the commit.
 *
 * @param $ - The engine interface.
 * @returns The 50 newest commits of `HEAD`, newest first; none before the first one.
 */
export async function listCommits($: EngineInterface): Promise<Commit[]> {
  const top = await findTop($)
  if (top === null) return []
  const { stdout } = await runGit($, top, COMMITS_ARGUMENTS)
  return stdout
    .split('\n')
    .slice(0, -1)
    .map(line => ({ hash: line.slice(0, line.indexOf(' ')), name: line.slice(line.indexOf(' ') + 1) }))
}
