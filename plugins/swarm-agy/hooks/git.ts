import type { EngineInterface } from 'claude-code'

/** A worktree one `write` worker works in. */
export type Worktree = {
  path: string
  branch: string
  /** Paths in it that are symbolic links; a change through one could land outside. */
  links: string[]
}

const branchOf = (name: string) => `swarm-agy/${name}`

/** Runs git in a folder. A failure is an answer here, not an exception: the caller has to say it to Claude. */
async function git($: EngineInterface, cwd: string, args: readonly string[]) {
  const { exitCode, stdout, stderr } = await $.process.run(['git', ...args], { cwd, timeoutMs: 30_000 })
  return { isOk: exitCode === 0, out: stdout, why: stderr.trim().split('\n').pop() ?? '' }
}

/** The paths `git status --porcelain` lists, without the workers' own worktrees. */
async function changedFiles($: EngineInterface, folder: string) {
  const { out } = await git($, folder, ['status', '--porcelain', '--', '.', ':(exclude).claude/worktrees'])
  return out.split('\n').filter(line => line !== '').map(line => line.slice(3))
}

/**
 * Makes the worktree of a `write` worker, on a branch of its own, from the commit the session stands on; `spawn` calls it
 * before the worker starts, so that a refusal is in its answer.
 *
 * @param cwd - The session's folder.
 * @param name - The worker's name.
 * @param isBehindFine - Whether Claude said that the worker may miss the session's uncommitted changes.
 * @returns The worktree, or why there is none.
 */
export async function makeWorktree(
  $: EngineInterface,
  cwd: string,
  name: string,
  isBehindFine: boolean,
): Promise<{ worktree: Worktree; refusal?: undefined } | { refusal: string }> {
  const top = await git($, cwd, ['rev-parse', '--show-toplevel'])
  if (!top.isOk) return { refusal: 'write needs a git repository' }
  const folder = top.out.trim()

  if (!isBehindFine) {
    const changed = await changedFiles($, folder)
    if (changed.length > 0) {
      const listed = changed.slice(0, 5).join(', ')
      return { refusal: `the worker would not see ${changed.length} uncommitted file(s): ${listed}${changed.length > 5 ? ', …' : ''}. Pass base: "HEAD" if that does not matter` }
    }
  }

  // The first entry is the main working tree, also when the session itself runs in a worktree
  const list = await git($, folder, ['worktree', 'list', '--porcelain'])
  const root = list.out.split('\n')[0]?.replace(/^worktree /, '') || folder
  const path = `${root}/.claude/worktrees/swarm-agy-${name}`
  const branch = branchOf(name)

  // An earlier worker of this name: its worktree goes when its work is merged, and stays when it is not
  if (list.out.includes(`worktree ${path}\n`) && !(await removeWorktree($, folder, { path, branch, links: [] }))) {
    return { refusal: `an earlier worker of that name left unmerged work in ${path}. Merge it or use another name` }
  }

  const added = await git($, folder, ['worktree', 'add', '-b', branch, path, 'HEAD'])
  if (!added.isOk) return { refusal: `git could not make its worktree: ${added.why}` }

  const files = await git($, path, ['ls-files', '-s'])
  const links = files.out.split('\n').filter(line => line.startsWith('120000')).map(line => line.split('\t')[1] ?? '')
  // The path git resolves, since agy names files by it
  const real = await git($, path, ['rev-parse', '--show-toplevel'])
  return { worktree: { path: real.out.trim() || path, branch, links } }
}

/**
 * Says what a `write` worker has changed, for its report.
 *
 * @param worktree - Its worktree.
 */
export function changesIn($: EngineInterface, worktree: Worktree) {
  return changedFiles($, worktree.path)
}

/**
 * Removes a stopped worker's worktree and branch, but only when nothing in them would be lost.
 *
 * @param cwd - The session's folder, whose commit the branch must be part of.
 * @param worktree - The worktree.
 * @returns Whether it is gone.
 */
export async function removeWorktree($: EngineInterface, cwd: string, worktree: Worktree): Promise<boolean> {
  if ((await changedFiles($, worktree.path)).length > 0) return false
  const isMerged = await git($, cwd, ['merge-base', '--is-ancestor', worktree.branch, 'HEAD'])
  if (!isMerged.isOk) return false
  // Without --force: git refuses by itself when something is left in it
  const removed = await git($, cwd, ['worktree', 'remove', worktree.path])
  if (!removed.isOk) return false
  await git($, cwd, ['branch', '-d', worktree.branch])
  return true
}

/**
 * Lists the worktrees earlier workers left, for `/swarm-agy status`.
 *
 * @param cwd - The session's folder.
 * @param inUse - Paths of living workers.
 * @returns One line for each.
 */
export async function leftWorktrees($: EngineInterface, cwd: string, inUse: readonly string[]): Promise<string[]> {
  const list = await git($, cwd, ['worktree', 'list', '--porcelain'])
  if (!list.isOk) return []
  const lines: string[] = []
  for (const entry of list.out.split('\n\n')) {
    const path = /^worktree (.+)$/m.exec(entry)?.[1]
    const branch = /^branch refs\/heads\/(swarm-agy\/.+)$/m.exec(entry)?.[1]
    if (path === undefined || branch === undefined || inUse.includes(path)) continue
    const changed = await changedFiles($, path)
    lines.push(`left over: ${path} (${branch}${changed.length > 0 ? `, ${changed.length} uncommitted file(s)` : ''})`)
  }
  return lines
}
