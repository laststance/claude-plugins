import type { EngineInterface } from 'claude-code'

import { mergeBaseArguments, refsArguments } from './gitArguments'
import { runGit } from './runGit'

/** What a branch is compared with when nobody picked anything, in this order. */
const DEFAULT_BASES = ['refs/remotes/origin/HEAD', 'refs/remotes/origin/main', 'refs/remotes/origin/master', 'refs/heads/main', 'refs/heads/master']

/** A base: its name as the menu shows it, and the commit where the branch left it. */
export type Base = { name: string; commit: string }

/**
 * Finds what the branch is compared with.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @param picked - The base the person picked, `null` for the default. One that is gone counts as not picked.
 * @param branch - The branch that is checked out, which is no default of its own.
 * @returns The base; `null` when there is none, or when it has no commit in common with the branch.
 */
export async function findBase($: EngineInterface, top: string, picked: string | null, branch: string): Promise<Base | null> {
  const pickedRefs = picked === null ? [] : [`refs/heads/${picked}`, `refs/remotes/${picked}`]
  const defaults = DEFAULT_BASES.filter(ref => ref !== `refs/heads/${branch}`)
  const { stdout } = await runGit($, top, refsArguments([...pickedRefs, ...defaults]))
  // A ref's name holds no space. `origin/HEAD` stands for another branch, and that one's name is shown
  const existing = new Map(stdout.split('\n').map(line => line.split(' ') as [string, string]))
  const ref = [...pickedRefs, ...defaults].find(candidate => existing.has(candidate))
  if (ref === undefined) return null

  const { exitCode, stdout: commit } = await runGit($, top, mergeBaseArguments(ref), { answers: [0, 1] })
  if (exitCode === 1) return null
  return { name: (existing.get(ref) || ref).replace(/^refs\/(heads|remotes)\//, ''), commit: commit.trim() }
}
