/** Where a git remote points, without its credentials. */
export type RemoteLocation = {
  /** Whether git reaches it over SSH, so `host` may be an alias from `~/.ssh/config`. */
  isSsh: boolean
  /** `http:` only for a remote that is itself plain HTTP; `https:` for all others. */
  webProtocol: 'http:' | 'https:'
  /** The host, with its port for an HTTP(S) remote only: an SSH port serves no web pages. */
  host: string
  /** `owner/name`, without `.git` and outer slashes. */
  repositoryPath: string
}

/**
 * Splits a git remote URL into the parts its web page is built from; `findRepositoryUrl` calls it on each `/repo`.
 *
 * Git accepts both URLs and the scp-like `user@host:path`, which `URL` cannot read.
 *
 * @param remoteUrl - What `git remote get-url` printed, trimmed.
 * @returns
 * - For an HTTP(S), SSH or git remote: its {@link RemoteLocation}, credentials left out
 * - For a local path, a `file:` URL or anything else with no web page: `null`
 * @example
 * parseRemoteUrl('git@github.com:laststance/claude-plugins.git')
 * // => { isSsh: true, webProtocol: 'https:', host: 'github.com', repositoryPath: 'laststance/claude-plugins' }
 * parseRemoteUrl('/Users/me/backup/app.git')
 * // => null
 */
export function parseRemoteUrl(remoteUrl: string): RemoteLocation | null {
  // With `://` it is a URL; without, git reads `host:path` as scp-like SSH
  if (!remoteUrl.includes('://')) {
    // A slash before the first colon makes it a local path, as git reads it
    const scpLike = /^(?:[^@/:]+@)?([^@/:]+):(.+)$/.exec(remoteUrl)
    return scpLike ? locate(true, 'https:', scpLike[1], scpLike[2]) : null
  }

  let url: URL
  try {
    url = new URL(remoteUrl)
  } catch {
    // Not a URL after all, such as one with a broken port
    return null
  }

  switch (url.protocol) {
    case 'https:':
    case 'http:':
      return locate(false, url.protocol, url.host, url.pathname)
    case 'ssh:':
    case 'git+ssh:':
    case 'ssh+git:':
      return locate(true, 'https:', url.hostname, url.pathname)
    case 'git:':
      return locate(false, 'https:', url.hostname, url.pathname)
    default:
      // `file:` and remote helpers have no web page
      return null
  }
}

/**
 * Builds the {@link RemoteLocation} once {@link parseRemoteUrl} knows the parts.
 *
 * @returns
 * - When host and path both hold something: the location, its path cleaned of `.git` and outer slashes
 * - When either is empty: `null`
 * @example
 * locate(false, 'https:', 'github.com', '/laststance/claude-plugins.git')
 * // => { isSsh: false, webProtocol: 'https:', host: 'github.com', repositoryPath: 'laststance/claude-plugins' }
 */
function locate(
  isSsh: boolean,
  webProtocol: RemoteLocation['webProtocol'],
  host: string | undefined,
  path: string | undefined,
): RemoteLocation | null {
  const repositoryPath = (path ?? '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/, '')

  return host && repositoryPath ? { isSsh, webProtocol, host, repositoryPath } : null
}
