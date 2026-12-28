import type { EngineInterface } from 'claude-code'

import { COMMAND_TIMEOUT_MS, GITHUB_SSH_OVER_HTTPS_HOST, GITHUB_WEB_HOST } from '../constants'

/**
 * Turns an SSH remote's host into the host that serves its web page; {@link findRepositoryUrl} calls it for SSH remotes only.
 *
 * People with two GitHub accounts name one `github-work` in `~/.ssh/config`, a name no browser can open.
 *
 * @param $ - The engine interface of the hook that runs the command.
 * @param sshHost - The host as the remote spells it.
 * @param sshDestination - The same host with the remote's user name, as git hands it to `ssh`, so `Match user` rules apply.
 * @returns
 * - For `github.com`: itself, without asking `ssh`
 * - For an alias: the `HostName` that `~/.ssh/config` gives it, `ssh.github.com` read as `github.com`
 * - When `ssh` fails or knows no other name: `sshHost`
 * @example
 * await resolveSshHost($, 'github-work', 'git@github-work') // Host github-work / HostName github.com
 * // => "github.com"
 */
export async function resolveSshHost(
  $: EngineInterface,
  sshHost: string,
  sshDestination: string,
): Promise<string> {
  // Whatever ssh connects to for it, its pages are at github.com
  if (sshHost === GITHUB_WEB_HOST) {
    return sshHost
  }

  let hostName = sshHost
  try {
    // `-G` prints the settings ssh would use and connects to nothing
    const { stdout } = await $.process.run(['ssh', '-G', '--', sshDestination], { timeoutMs: COMMAND_TIMEOUT_MS })
    hostName = /^hostname (\S+)$/m.exec(stdout)?.[1] ?? sshHost
  } catch {
    // Without ssh, the host as spelled is the best guess
  }

  return hostName === GITHUB_SSH_OVER_HTTPS_HOST ? GITHUB_WEB_HOST : hostName
}
