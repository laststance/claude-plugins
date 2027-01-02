import type { EngineInterface } from 'claude-code'

import type { Commit } from '../types'
import { commitArguments, EMPTY_TREE_ARGUMENTS, storedCommitArguments } from './gitArguments'
import { runGit } from './runGit'

/**
 * Finds the commit that shows, and what it is compared with.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @param picked - The full hash of the commit the person picked, `null` for the newest. One that Git no longer has counts as not
 * picked.
 * @returns The commit and its first parent; the first commit has the empty tree in its place. `null` before the first commit.
 * @throws When the parent is not there, as for the oldest commit of a shallow clone.
 */
export async function findCommit($: EngineInterface, top: string, picked: string | null): Promise<{ commit: Commit; parent: string } | null> {
  const { stdout } = await runGit($, top, commitArguments(picked))
  const [hash = '', parents = '', name = ''] = stdout.split('\n')
  if (hash === '') return null
  const commit = { hash, name }
  const [parent = ''] = parents.split(' ')
  if (parent !== '') return { commit, parent }
  // Against the empty tree the whole repository would show as added
  const [head = ''] = (await runGit($, top, storedCommitArguments(hash))).stdout.split('\n\n')
  if (/^parent /m.test(head)) throw new Error('The commit before it is not in this shallow clone')
  return { commit, parent: (await runGit($, top, EMPTY_TREE_ARGUMENTS)).stdout.trim() }
}
