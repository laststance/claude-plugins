import type { EngineInterface } from 'claude-code'

import { findTop } from './findTop'
import { BRANCHES_ARGUMENTS } from './gitArguments'
import { runGit } from './runGit'

/** How many branches the menu has. */
const MAX_BASES = 50

/**
 * Lists what a branch can be compared with, for the menu of the base.
 *
 * @param $ - The engine interface.
 * @returns The names of the 50 branches with the newest commits, local and remote, such as `origin/main`. Each stands there
 * once: a base is picked by its name, and then a local branch goes before a remote one.
 */
export async function listBases($: EngineInterface): Promise<string[]> {
  const top = await findTop($)
  if (top === null) return []
  const { stdout } = await runGit($, top, BRANCHES_ARGUMENTS)
  const names = stdout
    .split('\n')
    .map(line => line.split(' '))
    // A name with a second one is `origin/HEAD`, which only stands for another branch
    .flatMap(([name = '', target]) => (name === '' || target ? [] : [name]))
  return [...new Set(names)].slice(0, MAX_BASES)
}
