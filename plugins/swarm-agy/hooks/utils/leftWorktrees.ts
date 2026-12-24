import type { EngineInterface } from 'claude-code'

import { BRANCH_PREFIX } from '../constants'
import { changedFiles } from './changedFiles'
import { runGit } from './runGit'

/**
 * Describes the workers' worktrees that no worker of this session uses, for `/swarm-agy status`: left by an earlier worker,
 * or in use by another session.
 *
 * @param $ - The engine interface.
 * @param sessionFolder - The session's folder.
 * @param pathsInUse - The worktrees of the living workers.
 * @returns One line for each; none outside a git repository.
 * @example
 * await leftWorktrees($, '/work/app', [])
 * // => ['worktree of no worker here: /work/app/.claude/worktrees/swarm-agy-fixer (swarm-agy/fixer, 1 uncommitted file(s))']
 */
export async function leftWorktrees($: EngineInterface, sessionFolder: string, pathsInUse: readonly string[]): Promise<string[]> {
  const list = await runGit($, sessionFolder, ['worktree', 'list', '--porcelain'])
  if (!list.isOk) return []

  const lines: string[] = []
  // A blank line ends each entry
  for (const entry of list.output.split('\n\n')) {
    const path = /^worktree (.+)$/m.exec(entry)?.[1]
    const branch = /^branch refs\/heads\/(.+)$/m.exec(entry)?.[1]
    // The person's own worktrees are none of the mod's business
    if (path === undefined || branch === undefined || !branch.startsWith(BRANCH_PREFIX) || pathsInUse.includes(path)) continue
    const changed = await changedFiles($, path)
    const changes = changed === undefined || changed.length === 0 ? '' : `, ${changed.length} uncommitted file(s)`
    lines.push(`worktree of no worker here: ${path} (${branch}${changes})`)
  }
  return lines
}
