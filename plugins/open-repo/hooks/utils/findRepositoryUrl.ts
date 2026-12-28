import type { EngineInterface } from 'claude-code'

import { COMMAND_TIMEOUT_MS, GITHUB_SSH_OVER_HTTPS_HOST, GITHUB_WEB_HOST } from '../constants'
import { parseRemoteUrl } from './parseRemoteUrl'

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
  if (exitCode !== 0) {
    throw new Error(stderr.trim() || `git exited with code ${exitCode}`)
  }

  const location = parseRemoteUrl(stdout.trim())
  if (!location) {
    // The remote itself is left out of the message, as it may hold a password
    throw new Error('its origin remote has no web page')
  }

  const webHost = location.isSsh ? await resolveSshHost($, location.host) : location.host
  return `${location.webProtocol}//${webHost}/${location.repositoryPath}`
}

/**
 * Turns an SSH remote's host into the host that serves its web page; {@link findRepositoryUrl} calls it for SSH remotes only.
 *
 * People with two GitHub accounts name one `github-work` in `~/.ssh/config`, a name no browser can open.
 *
 * @param $ - The engine interface of the hook that runs the command.
 * @param sshHost - The host as the remote spells it.
 * @returns
 * - For `github.com`: itself, without asking `ssh`
 * - For an alias: the `HostName` that `~/.ssh/config` gives it, `ssh.github.com` read as `github.com`
 * - When `ssh` fails or knows no other name: `sshHost`
 * @example
 * await resolveSshHost($, 'github-work') // Host github-work / HostName github.com
 * // => "github.com"
 */
async function resolveSshHost($: EngineInterface, sshHost: string): Promise<string> {
  // The usual case needs no second process
  if (sshHost === GITHUB_WEB_HOST) {
    return sshHost
  }

  let hostName = sshHost
  try {
    // `-G` prints the settings ssh would use and connects to nothing
    const { stdout } = await $.process.run(['ssh', '-G', '--', sshHost], { timeoutMs: COMMAND_TIMEOUT_MS })
    hostName = /^hostname (\S+)$/m.exec(stdout)?.[1] ?? sshHost
  } catch {
    // Without ssh, the host as spelled is the best guess
  }

  return hostName === GITHUB_SSH_OVER_HTTPS_HOST ? GITHUB_WEB_HOST : hostName
}
