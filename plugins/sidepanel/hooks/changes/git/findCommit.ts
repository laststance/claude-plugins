import type { EngineInterface } from 'claude-code'

import type { Commit } from '../types'
import { commitArguments, EMPTY_TREE_ARGUMENTS } from './gitArguments'
import { runGit } from './runGit'

/**
 * Finds the commit that shows, and what it is compared with.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @param picked - The full hash of the commit the person picked, `null` for the newest. One that Git no longer has counts as not
 * picked.
 * @returns The commit and its first parent; the first commit has the empty tree in its place. `null` before the first commit.
 */
export async function findCommit($: EngineInterface, top: string, picked: string | null): Promise<{ commit: Commit; parent: string } | null> {
  const { stdout } = await runGit($, top, commitArguments(picked))
  const [hash = '', parents = '', name = ''] = stdout.split('\n')
  if (hash === '') return null
  const [parent] = parents.split(' ')
  return { commit: { hash, name }, parent: parent || (await runGit($, top, EMPTY_TREE_ARGUMENTS)).stdout.trim() }
}
