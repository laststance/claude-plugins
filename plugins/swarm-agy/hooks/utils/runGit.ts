import type { EngineInterface } from 'claude-code'

import { GIT_TIMEOUT_MS } from '../constants'

/**
 * Runs one git command in a folder; every worktree function goes through it. A command that fails is an answer here, not an
 * exception, because Claude has to read the reason.
 *
 * @param $ - The engine interface.
 * @param folder - Where the command runs.
 * @param gitArguments - The command, without `git`.
 * @returns Whether it succeeded, what it printed, and the last line of its error output.
 * @example
 * await runGit($, '/work/app', ['rev-parse', '--show-toplevel'])
 * // => { isOk: true, output: '/work/app\n', reason: '' }
 */
export async function runGit($: EngineInterface, folder: string, gitArguments: readonly string[]) {
  const { exitCode, stdout, stderr } = await $.process.run(['git', ...gitArguments], { cwd: folder, timeoutMs: GIT_TIMEOUT_MS })
  return { isOk: exitCode === 0, output: stdout, reason: stderr.trim().split('\n').pop() ?? '' }
}
