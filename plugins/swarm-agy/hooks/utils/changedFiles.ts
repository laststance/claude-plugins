import type { EngineInterface } from 'claude-code'

import { GIT_STATUS_PREFIX_CHARACTERS, WORKTREES_FOLDER } from '../constants'
import { runGit } from './runGit'

/**
 * Lists the files with uncommitted changes in a working tree: for the report of a `write` worker, before one starts, and
 * before a worktree is removed.
 *
 * @param $ - The engine interface.
 * @param folder - The working tree.
 * @returns
 * - The paths, without the workers' own worktrees; none for a clean tree
 * - `undefined` when git could not say, which must not pass for a clean tree
 * @example
 * await changedFiles($, '/work/app') // => ['src/a.ts']
 */
export async function changedFiles($: EngineInterface, folder: string): Promise<string[] | undefined> {
  const status = await runGit($, folder, ['status', '--porcelain', '--', '.', `:(exclude)${WORKTREES_FOLDER}`])
  if (!status.isOk) return undefined
  return status.output
    .split('\n')
    .filter(line => line !== '')
    .map(line => line.slice(GIT_STATUS_PREFIX_CHARACTERS))
}
