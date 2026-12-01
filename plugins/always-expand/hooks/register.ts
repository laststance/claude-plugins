import type { EngineInterface, Register } from 'claude-code'

import { EXPAND_COMMAND, EXPANDED_BY_MOD_KEY, VERBOSE_CONFIG_KEY } from './constants'

/**
 * Whether this session's rows are unfolded because of `/expand`.
 *
 * Kept per session because each session draws by its own copy of the setting, read as it starts: the saved setting and
 * its record, which all sessions share, say nothing about the rows of this one.
 */
const UNFOLDED_BY_MOD = { plugin: 'always-expand', key: 'isUnfoldedByMod' } as const

/** The `/expand` output line for each way a toggle can end. */
type ToggleExpandResultText =
  | 'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.'
  | 'Always expand: off. Long output folds again (ctrl+o to expand).'
  | `Could not turn always-expand ${'on' | 'off'}: ${string}`

/**
 * Reads whether this session draws rows in full now, from the `verbose` row of `/config`; called by {@link toggleExpand}.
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
 * Reads whether Verbose output is saved as on, whatever this session draws; called by {@link undoExpand} and
 * {@link adoptRecord}.
 *
 * @param $ - The engine interface, for `$.settings.read`.
 * @returns
 * - `true` when a session that starts now draws every row in full
 * - `false` otherwise
 * @example
 * await readIsSavedOn($) // ~/.claude/settings.json holds "verbose": true
 * // => true
 */
async function readIsSavedOn($: EngineInterface): Promise<boolean> {
  const saved = await $.settings.read({ source: 'user' })
  return saved[VERBOSE_CONFIG_KEY] === true
}

/**
 * Forgets that `/expand` unfolded rows, so turning the mod off has nothing to undo; called by {@link toggleExpand},
 * {@link undoExpand} and the `config.set` hook of {@link register}.
 *
 * @param $ - The engine interface.
 * @returns Nothing.
 * @example
 * await forgetExpand($) // the person turned Verbose output on in /config
 * // => turning the mod off leaves it on
 */
async function forgetExpand($: EngineInterface): Promise<void> {
  await $.store.delete(EXPANDED_BY_MOD_KEY)
  await $.state.set(UNFOLDED_BY_MOD, false)
}

/**
 * Flips Claude Code's `verbose` setting, which draws tool output and thinking in full as ctrl+o does; run by the `/expand` command of {@link register}.
 *
 * The setting is Claude Code's own, so the choice lasts across sessions until `/expand` runs again or the mod is turned
 * off, and rows already on screen are redrawn at once.
 *
 * @param $ - The engine interface of the command's hook.
 * @returns
 * - `Always expand: on. …` after turning it on
 * - `Always expand: off. …` after turning it off
 * - `Could not turn always-expand on|off: <reason>` when the setting refused the change (a managed setting, for one) or
 *   another mod answered with a value of its own
 * @example
 * await toggleExpand($) // Verbose output was off
 * // => "Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them."
 */
async function toggleExpand($: EngineInterface): Promise<ToggleExpandResultText> {
  const shouldExpand = !(await readIsExpanded($))
  // Recorded before the change: if recording fails, the setting is not left on with nothing to undo it
  if (shouldExpand) await $.store.set(EXPANDED_BY_MOD_KEY, true)

  const written = await $.config.set({ key: VERBOSE_CONFIG_KEY, value: shouldExpand })
  // A refused change leaves the rows as they were, and another mod may have changed the value on its way
  const isExpanded = written.deny === undefined ? written.value === true : !shouldExpand
  if (!isExpanded) await forgetExpand($)
  // Rows that a refused fold leaves unfolded may be the person's own: only /expand's are recorded
  if (isExpanded && shouldExpand) {
    // Again: a session that started in between saw the record without its setting, and dropped it
    await $.store.set(EXPANDED_BY_MOD_KEY, true)
    await $.state.set(UNFOLDED_BY_MOD, true)
  }
  const failed = `Could not turn always-expand ${shouldExpand ? 'on' : 'off'}` as const
  if (written.deny !== undefined) return `${failed}: ${written.deny}`
  if (isExpanded !== shouldExpand) return `${failed}: another mod keeps Verbose output ${isExpanded ? 'on' : 'off'}.`

  return shouldExpand
    ? 'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.'
    : 'Always expand: off. Long output folds again (ctrl+o to expand).'
}

/**
 * Turns Verbose output off again if `/expand` had turned it on; run by the `session.end` hook of {@link register}
 * when the mod is turned off or uninstalled.
 *
 * Without it the setting outlives the mod, and rows stay unfolded in every session with nothing left to fold them.
 * Each session that has the mod loaded runs it for its own rows; the first one also turns the saved setting off.
 *
 * @param $ - The engine interface of the `session.end` hook, which answers until that hook returns.
 * @returns Nothing. Verbose output the person turned on in `/config` has no record and stays on.
 * @example
 * await undoExpand($) // after `/expand` turned rows on
 * // => /config shows Verbose output: false
 */
async function undoExpand($: EngineInterface): Promise<void> {
  const isRecorded = (await $.store.get(EXPANDED_BY_MOD_KEY)) === true
  const { value: isUnfoldedHere = false } = await $.state.get(UNFOLDED_BY_MOD)
  if (!isRecorded && !isUnfoldedHere) return
  // Another session undid it or the person chose in /config there: saved as on now, it is the person's own
  if (!isRecorded && (await readIsSavedOn($))) return

  // Written even if this session draws its rows folded: the saved setting is the one that outlives the mod
  const written = await $.config.set({ key: VERBOSE_CONFIG_KEY, value: false })
  // Refused (a managed setting, for one): the record stays, so the mod can still undo it when it is on again
  if (written.deny !== undefined) return
  await forgetExpand($)
}

/**
 * Takes over, as a session starts, what `/expand` did before it: run by the `session.start` hook of {@link register}.
 *
 * Exists because a session that starts with Verbose output saved as on draws its rows unfolded, and has to fold them
 * itself when the mod is turned off. A record without its setting is left over from a time when the mod was off.
 *
 * @param $ - The engine interface of the `session.start` hook.
 * @returns Nothing.
 * @example
 * await adoptRecord($) // `/expand` was run in an earlier session
 * // => turning the mod off folds this session's rows too
 */
async function adoptRecord($: EngineInterface): Promise<void> {
  if ((await $.store.get(EXPANDED_BY_MOD_KEY)) !== true) return

  // The person folded the rows in /config while the mod was off: there is nothing left to undo
  if (await readIsSavedOn($)) await $.state.set(UNFOLDED_BY_MOD, true)
  else await $.store.delete(EXPANDED_BY_MOD_KEY)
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
    // After the command: a store or a setting that cannot be read does not take `/expand` away
    await adoptRecord($)

    return next(e)
  }).catch(($, e, next) => next(e))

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
    if (isChosenByPerson && result.deny === undefined) await forgetExpand($)

    return result
  }).catch(($, e, next) => next(e))

  // `unload` is raised for a mod turned off or uninstalled, never for a reload, an update or the end of the session
  on('session.end', { reason: 'unload' }, async ($, e, next) => {
    await undoExpand($)

    return next(e)
  }).catch(($, e, next) => next(e))
}
