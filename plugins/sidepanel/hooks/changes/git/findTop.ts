import type { EngineInterface } from 'claude-code'

import { TOP_ARGUMENTS } from './gitArguments'
import { runGit } from './runGit'

/**
 * Finds the repository the session works in. In a worktree it is that worktree, which `$.session.repo()` does not say.
 *
 * @param $ - The engine interface.
 * @returns The top folder of the working tree, absolute; `null` outside a repository.
 * @throws When Git fails for any other reason, or is not there.
 */
export async function findTop($: EngineInterface): Promise<string | null> {
  try {
    const { stdout } = await runGit($, await $.session.root(), TOP_ARGUMENTS)
    // A folder's name can end in a space, so only the line feed goes
    return stdout.replace(/\n$/, '')
  } catch (error) {
    if (String(error).includes('not a git repository')) return null
    throw error
  }
}
