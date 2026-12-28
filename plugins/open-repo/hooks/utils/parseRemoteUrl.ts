/** Where a git remote points, without its password or token. */
export type RemoteLocation = {
  /** `http:` only for a remote that is itself plain HTTP; `https:` for all others. */
  webProtocol: 'http:' | 'https:'
  /** The host, with its port for an HTTP(S) remote only: an SSH port serves no web pages. */
  host: string
  /** `owner/name`, without `.git` and outer slashes. */
  repositoryPath: string
  /** What git hands to `ssh`, such as `git@github-work`, whose host may be an alias; `null` when git uses no SSH. */
  sshDestination: string | null
}

/**
 * Splits a git remote URL into the parts its web page is built from; {@link findRepositoryUrl} calls it on each `/repo`.
 *
 * Git accepts both URLs and the scp-like `user@host:path`, which `URL` cannot read.
 *
 * @param remoteUrl - What `git remote get-url` printed, trimmed.
 * @returns
 * - For an HTTP(S), SSH or git remote: its {@link RemoteLocation}
 * - For a local path, a `file:` URL or anything else with no web page: `null`
 * @example
 * parseRemoteUrl('git@github.com:laststance/claude-plugins.git')
 * // => { webProtocol: 'https:', host: 'github.com', repositoryPath: 'laststance/claude-plugins', sshDestination: 'git@github.com' }
 * parseRemoteUrl('/Users/me/backup/app.git')
 * // => null
 */
export function parseRemoteUrl(remoteUrl: string): RemoteLocation | null {
  let url: URL
  try {
    // `host:path` is git's short form of `ssh://host/path`; a slash before the colon makes it a local path instead
    url = new URL(remoteUrl.includes('://') ? remoteUrl : remoteUrl.replace(/^([^/:]+):\/*(?=.)/, 'ssh://$1/'))
  } catch {
    // A local path, or a URL with a broken part
    return null
  }

  const repositoryPath = url.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '')
  // Without both there is no `https://<host>/<owner>/<name>` to open
  if (!url.hostname || !repositoryPath) {
    return null
  }

  // The protocol decides which port and which user name mean something to a browser or to ssh
  switch (url.protocol) {
    case 'https:':
    case 'http:':
      return { webProtocol: url.protocol, host: url.host, repositoryPath, sshDestination: null }
    case 'ssh:':
    case 'git+ssh:':
    case 'ssh+git:':
      return {
        webProtocol: 'https:',
        host: url.hostname,
        repositoryPath,
        sshDestination: url.username ? `${url.username}@${url.hostname}` : url.hostname,
      }
    case 'git:':
      return { webProtocol: 'https:', host: url.hostname, repositoryPath, sshDestination: null }
    default:
      // `file:` and remote helpers have no web page
      return null
  }
}
