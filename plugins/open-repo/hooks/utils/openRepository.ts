import type { EngineInterface } from 'claude-code'

import { COMMAND_TIMEOUT_MS, FAILURE_TOAST_MS } from '../constants'
import { findRepositoryUrl } from './findRepositoryUrl'

/**
 * Opens the repository page of the session's project in the default browser; {@link register} runs it for each `/repo`.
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
export async function openRepository($: EngineInterface): Promise<void> {
  try {
    const repositoryUrl = await findRepositoryUrl($, await $.session.root())
    // Without `-a`, `open` hands an http(s) address to the default browser
    const { exitCode, stderr } = await $.process.run(['open', repositoryUrl], { timeoutMs: COMMAND_TIMEOUT_MS })
    // `open` ran but handed the address to no browser, so the toast must not say `Opened`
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
