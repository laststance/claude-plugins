import type { EngineInterface } from 'claude-code'

import { COMMAND_TIMEOUT_MS } from '../constants'
import { parseRemoteUrl } from './parseRemoteUrl'
import { resolveSshHost } from './resolveSshHost'

/**
 * Finds the web page of a project's `origin` remote; the `/repo` command calls it on each run, so a remote added mid-session counts.
 *
 * It asks `git`, not `$.session.repo()`, because `git` applies the person's `url.<base>.insteadOf` settings.
 *
 * @param $ - The engine interface of the hook that runs the command.
 * @param projectRoot - The session's project root; any folder of the repository works.
 * @returns The page's address, never with the remote's credentials.
 * @throws Error with git's own words when the folder is in no repository or has no `origin`.
 * @throws Error when `origin` is a local path or another place with no web page.
 * @example
 * await findRepositoryUrl($, '/Users/me/work/app') // origin is git@github.com:me/app.git
 * // => "https://github.com/me/app"
 */
export async function findRepositoryUrl($: EngineInterface, projectRoot: string): Promise<string> {
  const { exitCode, stdout, stderr } = await $.process.run(
    ['git', '-C', projectRoot, 'remote', 'get-url', 'origin'],
    { timeoutMs: COMMAND_TIMEOUT_MS },
  )
  // No repository or no `origin`: git's own words say which
  if (exitCode !== 0) {
    throw new Error(stderr.trim() || `git exited with code ${exitCode}`)
  }

  const location = parseRemoteUrl(stdout.trim())
  if (!location) {
    // The remote itself is left out of the message, as it may hold a password
    throw new Error('its origin remote has no web page')
  }

  const { webProtocol, host, repositoryPath, sshDestination } = location
  // Only ssh knows aliases; an HTTP(S) host is the web host already
  const webHost = sshDestination === null ? host : await resolveSshHost($, host, sshDestination)
  return `${webProtocol}//${webHost}/${repositoryPath}`
}
