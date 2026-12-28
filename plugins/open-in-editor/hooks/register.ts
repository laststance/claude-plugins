import type { EngineInterface, Register } from 'claude-code'

import { EDITORS, FAILURE_TOAST_MS, OPEN_TIMEOUT_MS } from './constants'
import type { Editor } from './constants'

/**
 * Opens the session's project root in one editor; run by each editor command's `command.run` hook from {@link register}.
 *
 * It never throws once the root is known: the outcome is a toast, which no request to the model carries.
 *
 * @param $ - The engine interface of the hook that runs the command.
 * @param editor - The editor the typed command names, one of {@link EDITORS}.
 * @returns Nothing. The toast reads
 * - When `open -a` exits 0: `Opened <root> in <label>`
 * - When the app is missing, `open` fails or times out: `Could not open <root> in <label>: <reason>`
 * @example
 * await openProject($, { command: 'zed', label: 'Zed', app: 'Zed' })
 * // toast: "Opened /Users/me/work/app in Zed"
 * await openProject($, { command: 'zed', label: 'Zed', app: 'Zed' }) // Zed.app not installed
 * // toast: "Could not open /Users/me/work/app in Zed: Unable to find application named 'Zed'"
 */
async function openProject($: EngineInterface, editor: Editor): Promise<void> {
  const projectRoot = await $.session.root()

  try {
    // `open` hands the folder to LaunchServices and exits at once; no shell, so the path needs no quoting
    const { exitCode, stderr } = await $.process.run(['open', '-a', editor.app, projectRoot], {
      timeoutMs: OPEN_TIMEOUT_MS,
    })
    // `open` ran but found or started no app, so the toast must not say `Opened`
    if (exitCode !== 0) {
      throw new Error(stderr.trim() || `open exited with code ${exitCode}`)
    }
    $.ui.toast(`Opened ${projectRoot} in ${editor.label}`)
  } catch (error) {
    // The app did not open, or the process could not start or outlived the timeout
    const failureReason = error instanceof Error ? error.message : String(error)
    $.ui.toast(`Could not open ${projectRoot} in ${editor.label}: ${failureReason}`, { timeoutMs: FAILURE_TOAST_MS })
  }
}

/**
 * Registers one slash command per editor in {@link EDITORS}; the engine calls it at load and on every reload.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 * @returns Nothing; the hooks it adds are the mod.
 * @example
 * // typing `/zed` in a session started in /Users/me/work/app
 * // => Zed opens the folder, and a toast says "Opened /Users/me/work/app in Zed"
 */
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    for (const editor of EDITORS) {
      await $.command.register({
        name: editor.command,
        description: `Open this project in ${editor.label}`,
        // Opening an editor touches nothing of the turn, so it need not wait for it
        immediate: true,
      })
    }

    return next(e)
  })

  // One answering hook per command, so validate reads each as answering its own command
  for (const editor of EDITORS) {
    on('command.run', { command: editor.command }, async $ => {
      await openProject($, editor)
      // Any `text` makes the engine record the command, and the next request then carries `/zed`,
      // even with `isTextDisplayOnly`; an answer without one leaves no row at all
      return {}
    })
  }
}
