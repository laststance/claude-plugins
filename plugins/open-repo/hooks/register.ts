import type { EngineInterface, Register } from 'claude-code'

import { COMMAND_TIMEOUT_MS, FAILURE_TOAST_MS } from './constants'
import { findRepositoryUrl } from './utils/findRepositoryUrl'

/**
 * Opens the repository page of the session's project in the default browser; run by the `/repo` hook from {@link register}.
 *
 * It never throws: the outcome is a toast, which no request to the model carries.
 *
 * @param $ - The engine interface of the hook that runs the command.
 * @returns Nothing. The toast reads
 * - When `open` exits 0: `Opened <url>`
 * - When there is no repository, no `origin` with a web page, or `open` fails: `Could not open the repository: <reason>`
 * @example
 * await openRepository($)
 * // toast: "Opened https://github.com/me/app"
 * await openRepository($) // `git init`, no remote yet
 * // toast: "Could not open the repository: error: No such remote 'origin'"
 */
async function openRepository($: EngineInterface): Promise<void> {
  try {
    const repositoryUrl = await findRepositoryUrl($, await $.session.root())
    // Without `-a`, `open` hands an http(s) address to the default browser
    const { exitCode, stderr } = await $.process.run(['open', repositoryUrl], { timeoutMs: COMMAND_TIMEOUT_MS })
    if (exitCode !== 0) {
      throw new Error(stderr.trim() || `open exited with code ${exitCode}`)
    }
    $.ui.toast(`Opened ${repositoryUrl}`)
  } catch (error) {
    // No page to open, or a process that failed, could not start or outlived the timeout
    const failureReason = error instanceof Error ? error.message : String(error)
    $.ui.toast(`Could not open the repository: ${failureReason}`, { timeoutMs: FAILURE_TOAST_MS })
  }
}

/**
 * Registers `/repo` and answers it; the engine calls it at load and on every reload.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 * @returns Nothing; the hooks it adds are the mod.
 * @example
 * // typing `/repo` in a session started in a clone of laststance/claude-plugins
 * // => the browser opens https://github.com/laststance/claude-plugins, and a toast says so
 */
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'repo',
      description: "Open this project's GitHub repository in the default browser",
      // Opening a page touches nothing of the turn, so it need not wait for it
      immediate: true,
    })

    return next(e)
  })

  on('command.run', { command: 'repo' }, async $ => {
    await openRepository($)
    // Any `text` makes the engine record the command, and the next request then carries `/repo`,
    // even with `isTextDisplayOnly`; an answer without one leaves no row at all
    return {}
  })
}
