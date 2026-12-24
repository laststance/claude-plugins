import type { EngineInterface } from 'claude-code'

import type { Worktree } from '../types'
import { changedFiles } from './changedFiles'
import { runGit } from './runGit'

/**
 * Removes the worktree and the branch of a worker that has ended, but only when nothing in them would be lost;
 * {@link register} calls it when a worker is stopped, and when one could not start.
 *
 * @param $ - The engine interface.
 * @param sessionFolder - The session's folder, whose commit the branch must be part of.
 * @param worktree - The worktree of a worker of this session.
 * @returns
 * - `true` when it is gone
 * - `false` when it stays: it has uncommitted changes, commits that are not merged, or git refused
 * @example
 * await removeWorktree($, '/work/app', fixersWorktree) // => true
 */
export async function removeWorktree($: EngineInterface, sessionFolder: string, worktree: Worktree): Promise<boolean> {
  const changed = await changedFiles($, worktree.path)
  // `undefined` too: git could not say that it is clean
  if (changed?.length !== 0) return false
  const merged = await runGit($, sessionFolder, ['merge-base', '--is-ancestor', worktree.branch, 'HEAD'])
  if (!merged.isOk) return false
  // Without --force, so that git refuses by itself when something is left in it
  const removed = await runGit($, sessionFolder, ['worktree', 'remove', worktree.path])
  if (!removed.isOk) return false
  await runGit($, sessionFolder, ['branch', '-d', worktree.branch])
  return true
}
