import type { Register } from 'claude-code'

import { openRepository } from './utils/openRepository'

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
