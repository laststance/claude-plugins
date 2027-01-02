import type { EngineInterface } from 'claude-code'

/**
 * Reading takes no lock another Git may wait for, but for `git diff`, which gets an index of its own. Git answers in English, and
 * `[id].tsx` in a list of paths is a name, not a pattern.
 */
const ENVIRONMENT = { GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', GIT_LITERAL_PATHSPECS: '1' }

/** What Git answered. `isCut`: it wrote more than the 4 MiB Claude Code hands over. */
export type GitAnswer = { exitCode: number; stdout: string; isCut: boolean }

/**
 * Runs Git; everything Changes learns from Git comes through here.
 *
 * @param $ - The engine interface.
 * @param folder - Where Git runs: the top folder of the repository, or the session's folder while that is looked for.
 * @param args - The command and its arguments, without `git`.
 * @param options - `answers`: the exit codes that are an answer. 1 is one only where Git's page says so, since a killed Git ends
 * in 1 too. `env`: what differs from the environment every command gets. `timeoutMs`: how long Git may take, 30 seconds when
 * left out.
 * @returns What Git wrote.
 * @throws With the line of Git's error output that says why, such as `fatal: bad object HEAD`, else with its last one. Also when
 * there is no Git, or it runs out of time.
 */
export async function runGit(
  $: EngineInterface,
  folder: string,
  args: readonly string[],
  { answers = [0], env = {}, timeoutMs }: { answers?: readonly number[]; env?: Readonly<Record<string, string>>; timeoutMs?: number } = {},
): Promise<GitAnswer> {
  const { exitCode, stdout, stderr, isStdoutTruncated } = await $.process.run(['git', ...args], { cwd: folder, env: { ...ENVIRONMENT, ...env }, timeoutMs })
  if (!answers.includes(exitCode)) {
    const lines = stderr.trim().split('\n')
    // Warnings can stand before the reason, and advice after it
    throw new Error(lines.find(line => line.startsWith('fatal: ')) ?? (lines.at(-1) || `git ended with code ${exitCode}`))
  }
  return { exitCode, stdout, isCut: isStdoutTruncated }
}
