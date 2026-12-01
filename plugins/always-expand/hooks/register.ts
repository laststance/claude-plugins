import type { EngineInterface, Register } from 'claude-code'

import { EXPAND_COMMAND, EXPANDED_BY_MOD_KEY, VERBOSE_CONFIG_KEY } from './constants'

/** The `/expand` output line for each way a toggle can end. */
type ToggleExpandResultText =
  | 'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.'
  | 'Always expand: off. Long output folds again (ctrl+o to expand).'
  | `Could not turn always-expand ${'on' | 'off'}: ${string}`

/**
 * Reads whether rows are drawn in full now, from the `verbose` row of `/config`; called by {@link toggleExpand} and {@link undoExpand}.
 *
 * @param $ - The engine interface, for `$.config.list`.
 * @returns
 * - `true` when Verbose output is on (every row drawn in full)
 * - `false` when it is off, or the row is missing
 * @example
 * await readIsExpanded($) // /config shows Verbose output: true
 * // => true
 */
async function readIsExpanded($: EngineInterface): Promise<boolean> {
  const configRows = await $.config.list()
  const verboseRow = configRows.find(row => row.key === VERBOSE_CONFIG_KEY)
  return verboseRow?.value === true
}

/**
 * Flips Claude Code's `verbose` setting, which draws tool output and thinking in full as ctrl+o does; run by the `/expand` command of {@link register}.
 *
 * The setting is Claude Code's own, so the choice lasts across sessions until `/expand` runs again,
 * and rows already on screen are redrawn at once.
 *
 * @param $ - The engine interface of the command's hook.
 * @returns
 * - `Always expand: on. …` after turning it on
 * - `Always expand: off. …` after turning it off
 * - `Could not turn always-expand on|off: <reason>` when the setting refused the change (a managed setting, for one)
 * @example
 * await toggleExpand($) // Verbose output was off
 * // => "Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them."
 */
async function toggleExpand($: EngineInterface): Promise<ToggleExpandResultText> {
  const shouldExpand = !(await readIsExpanded($))
  // Recorded before the change: if recording fails, the setting is not left on with nothing to undo it
  if (shouldExpand) await $.store.set(EXPANDED_BY_MOD_KEY, true)

  const written = await $.config.set({ key: VERBOSE_CONFIG_KEY, value: shouldExpand })
  // Rows are folded now, or the change was refused: either way this mod turned nothing on
  if (!shouldExpand || written.deny !== undefined) await $.store.delete(EXPANDED_BY_MOD_KEY)
  if (written.deny !== undefined) {
    return `Could not turn always-expand ${shouldExpand ? 'on' : 'off'}: ${written.deny}`
  }

  return shouldExpand
    ? 'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.'
    : 'Always expand: off. Long output folds again (ctrl+o to expand).'
}

/**
 * Turns Verbose output off again if `/expand` had turned it on; run by the `session.end` hook of {@link register}
 * when the mod is turned off or uninstalled.
 *
 * Without it the setting outlives the mod, and rows stay unfolded in every session with nothing left to fold them.
 *
 * @param $ - The engine interface of the `session.end` hook, which answers until that hook returns.
 * @returns Nothing. Verbose output the person turned on in `/config` has no record and stays on.
 * @example
 * await undoExpand($) // after `/expand` turned rows on
 * // => /config shows Verbose output: false
 */
async function undoExpand($: EngineInterface): Promise<void> {
  if ((await $.store.get(EXPANDED_BY_MOD_KEY)) !== true) return

  // Another session may have folded the rows already; a second write would only raise the change again
  if (await readIsExpanded($)) {
    const written = await $.config.set({ key: VERBOSE_CONFIG_KEY, value: false })
    // Refused (a managed setting, for one): the record stays, so the mod can still undo it when it is on again
    if (written.deny !== undefined) return
  }
  await $.store.delete(EXPANDED_BY_MOD_KEY)
}

/**
 * Registers `/expand` and what undoes it; the engine calls it at load and on every reload.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 * @returns Nothing; the hooks it adds are the mod.
 * @example
 * // `/expand` in a session with Verbose output off
 * // => every collapsed row ("… +12 lines (ctrl+o to expand)", "Thought for 3s") is drawn in full
 */
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: EXPAND_COMMAND,
      description: 'Toggle always-expanded tool output and thinking (as ctrl+o shows them)',
      // Flipping a display setting touches nothing of the turn, so it need not wait for it
      immediate: true,
    })

    return next(e)
  })

  on('command.run', { command: 'expand' }, async $ => ({
    text: await toggleExpand($),
    // The model has no use for this line, so it stays out of requests
    isTextDisplayOnly: true,
  }))

  // A change the person made in /config is theirs to keep: turning the mod off must not undo it
  on('config.set', { key: 'verbose' }, async ($, e, next) => {
    const result = await next(e)
    // `composer` is the person at the terminal, `bridge` a phone or the web. A write of this mod's own carries neither
    const isChosenByPerson = e.origin?.kind === 'composer' || e.origin?.kind === 'bridge'
    if (isChosenByPerson && result.deny === undefined) await $.store.delete(EXPANDED_BY_MOD_KEY)

    return result
  }).catch(($, e, next) => next(e))

  // `unload` is raised for a mod turned off or uninstalled, never for a reload, an update or the end of the session
  on('session.end', { reason: 'unload' }, async ($, e, next) => {
    await undoExpand($)

    return next(e)
  }).catch(($, e, next) => next(e))
}
