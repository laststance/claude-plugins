import type { EngineInterface } from 'claude-code'

import { GIT_TIMEOUT_MS } from '../constants'

/**
 * Lists the symbolic links in a new worktree, so that {@link isInside} can refuse a change through one; {@link makeWorktree}
 * calls it. It asks the file system and not git, which knows neither the links a checkout hook made nor writes every name plainly.
 *
 * @param $ - The engine interface.
 * @param folder - The worktree.
 * @returns
 * - The paths of the links, relative to the folder
 * - `undefined` when they could not be listed
 * @example
 * await linksIn($, '/work/app/.claude/worktrees/swarm-agy-fixer') // => ['docs/shared']
 */
export async function linksIn($: EngineInterface, folder: string): Promise<string[] | undefined> {
  // Names end with a zero byte, since a name may hold a line break
  const { exitCode, stdout } = await $.process.run(['find', '.', '-type', 'l', '-print0'], { cwd: folder, timeoutMs: GIT_TIMEOUT_MS })
  if (exitCode !== 0) return undefined
  return stdout
    .split('\0')
    .filter(path => path !== '')
    .map(path => path.replace(/^\.\//, ''))
}
