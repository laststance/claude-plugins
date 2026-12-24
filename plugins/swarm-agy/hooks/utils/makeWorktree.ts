import type { EngineInterface } from 'claude-code'

import { BRANCH_PREFIX, MAX_NAMED_FILES, WORKTREE_PREFIX, WORKTREES_FOLDER } from '../constants'
import type { Worktree } from '../types'
import { changedFiles } from './changedFiles'
import { linksIn } from './linksIn'
import { removeWorktree } from './removeWorktree'
import { runGit } from './runGit'

/**
 * Makes the worktree of a `write` worker, on a branch of its own, from the commit the session stands on. The `spawn` tool
 * calls it before the worker starts, so that a refusal is in its answer.
 *
 * It never takes over a worktree that is there: another Claude Code session may have a worker in it.
 *
 * @param $ - The engine interface.
 * @param sessionFolder - The session's folder.
 * @param name - The worker's name.
 * @param isBehindFine - Whether Claude said that the worker may miss the session's uncommitted changes.
 * @returns The worktree, or why there is none.
 * @example
 * await makeWorktree($, '/work/app', 'fixer', false)
 * // => { worktree: { path: '/work/app/.claude/worktrees/swarm-agy-fixer', branch: 'swarm-agy/fixer', links: [] } }
 * await makeWorktree($, '/tmp', 'fixer', false) // => { refusal: 'write needs a git repository' }
 */
export async function makeWorktree(
  $: EngineInterface,
  sessionFolder: string,
  name: string,
  isBehindFine: boolean,
): Promise<{ worktree: Worktree; refusal?: undefined } | { refusal: string }> {
  const top = await runGit($, sessionFolder, ['rev-parse', '--show-toplevel'])
  if (!top.isOk) return { refusal: 'write needs a git repository' }
  const folder = top.output.trim()

  // A worktree starts from a commit, so what is not committed is missing in it
  if (!isBehindFine) {
    const changed = await changedFiles($, folder)
    if (changed === undefined) return { refusal: 'git could not list the uncommitted changes' }
    if (changed.length > 0) {
      const named = changed.slice(0, MAX_NAMED_FILES).join(', ')
      const rest = changed.length > MAX_NAMED_FILES ? ', …' : ''
      return { refusal: `the worker would not see ${changed.length} uncommitted file(s): ${named}${rest}. Pass base: "HEAD" if that does not matter` }
    }
  }

  // The first entry is the main working tree, also when the session itself runs in a worktree
  const list = await runGit($, folder, ['worktree', 'list', '--porcelain'])
  const mainFolder = list.output.split('\n')[0]?.replace(/^worktree /, '') || folder
  const path = `${mainFolder}/${WORKTREES_FOLDER}/${WORKTREE_PREFIX}${name}`
  const branch = `${BRANCH_PREFIX}${name}`
  // Its worker may be alive in another session, or its work not merged
  if (list.output.includes(`worktree ${path}\n`)) {
    return { refusal: `a worktree of that name is there already: ${path}. Take another name, or remove it with git worktree remove when nobody needs it` }
  }

  const added = await runGit($, folder, ['worktree', 'add', '-b', branch, path, 'HEAD'])
  if (!added.isOk) return { refusal: `git could not make its worktree: ${added.reason}` }

  // The path as git resolves it, since agy names files by it
  const real = await runGit($, path, ['rev-parse', '--show-toplevel'])
  const links = await linksIn($, path)
  // Without either, nobody could tell whether a change stays in it
  if (!real.isOk || links === undefined) {
    await removeWorktree($, folder, { path, branch, links: [] })
    return { refusal: 'its worktree could not be checked for symbolic links' }
  }
  return { worktree: { path: real.output.trim(), branch, links } }
}
