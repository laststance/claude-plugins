/** How long `git`, `ssh -G` or `open` may each take before the run counts as failed. */
export const COMMAND_TIMEOUT_MS = 15_000

/**
 * GitHub's SSH host for networks that block port 22; it serves no web pages.
 *
 * `~/.ssh/config` often maps `github.com` to it, so `ssh -G` can answer it.
 */
export const GITHUB_SSH_OVER_HTTPS_HOST = 'ssh.github.com'

/** The host that serves GitHub's repository pages. */
export const GITHUB_WEB_HOST = 'github.com'

/** How long a failure toast stays; its reason takes longer to read than the default 4 seconds give. */
export const FAILURE_TOAST_MS = 10_000
