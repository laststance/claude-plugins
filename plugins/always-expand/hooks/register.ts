import type { EngineInterface, Register } from 'claude-code'

import { EXPAND_COMMAND, EXPANDED_BY_MOD_KEY, VERBOSE_CONFIG_KEY } from './constants'

/**
 * Whether this session's rows are unfolded because of `/expand`, run in it or before it began.
 *
 * Kept per session because each session draws by its own copy of the setting, read as it starts: the saved setting and
 * its record, which all sessions share, say nothing about the rows of this one. Kept twice, because each copy survives
 * what the other does not: this one /clear and /resume, the one at {@link UNFOLDED_HERE} a reload of the module.
 */
let isUnfoldedHere = false

/** Where the session holds {@link isUnfoldedHere} for a module that is loaded anew. */
const UNFOLDED_HERE = { plugin: 'always-expand', key: 'isUnfoldedHere' } as const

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
 * Reads whether Verbose output is saved as on, whatever this session draws; called by {@link recordExpand} and
 * {@link undoExpand}.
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
 * Records, before `/expand` unfolds rows, that turning the mod off has to fold them; called by {@link toggleExpand}.
 *
 * @param $ - The engine interface.
 * @returns
 * - the version of the record this call wrote
 * - `undefined` when there was nothing to record: Verbose output is saved as on already, by `/expand` in another
 *   session, which has recorded it, or by the person, whose choice it stays
 * @example
 * await recordExpand($) // Verbose output was off everywhere
 * // => 1
 */
async function recordExpand($: EngineInterface): Promise<number | undefined> {
  if (await readIsSavedOn($)) return undefined

  const { isSet, version } = await $.store.set(EXPANDED_BY_MOD_KEY, true, { ifVersion: 0 })
  // Not set: the record is there, of `/expand` in another session
  return isSet ? version : undefined
}

/**
 * Notes whether this session's rows are unfolded because of `/expand`; called by {@link toggleExpand},
 * {@link forgetExpand} and the `session.start` hook of {@link register}.
 *
 * @param $ - The engine interface.
 * @param isUnfolded - What to note.
 * @returns Nothing.
 * @example
 * await markRows($, true) // `/expand` unfolded them
 * // => turning the mod off folds them, even when another session has turned the saved setting off first
 */
async function markRows($: EngineInterface, isUnfolded: boolean): Promise<void> {
  isUnfoldedHere = isUnfolded
  await $.state.set(UNFOLDED_HERE, isUnfolded)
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
  await markRows($, false)
  await $.store.delete(EXPANDED_BY_MOD_KEY)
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
  const version = shouldExpand ? await recordExpand($) : undefined

  const written = await $.config.set({ key: VERBOSE_CONFIG_KEY, value: shouldExpand })
  // Refused, or answered by another mod with a value of its own: the rows are as they were
  if (written.deny !== undefined || written.value !== shouldExpand) {
    // So is the record: what this call wrote goes, unless `/expand` in another session has written it since
    if (version !== undefined) await $.store.delete(EXPANDED_BY_MOD_KEY, { ifVersion: version })
    const reason = written.deny ?? `another mod keeps Verbose output ${shouldExpand ? 'off' : 'on'}.`
    return `Could not turn always-expand ${shouldExpand ? 'on' : 'off'}: ${reason}`
  }
  if (shouldExpand) await markRows($, true)
  // The rows are folded even if the record cannot be deleted; turning the mod off then folds them once more
  else await forgetExpand($).catch(() => undefined)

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
  // A record that cannot be read is taken to be there if this session knows of it
  const isRecorded = (await $.store.get(EXPANDED_BY_MOD_KEY).catch(() => isUnfoldedHere)) === true
  if (!isRecorded && !isUnfoldedHere) return
  // Undone by another session, or changed there in /config: saved as on now, it is the person's own choice
  if (!isRecorded && (await readIsSavedOn($))) return

  // Written even if this session draws its rows folded: the saved setting is the one that outlives the mod
  const written = await $.config.set({ key: VERBOSE_CONFIG_KEY, value: false })
  // Refused, or kept on by another mod: the record stays, so the mod can still undo it when it is on again
  if (written.deny !== undefined || written.value === true) return
  await forgetExpand($)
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
    // After the command: a store that cannot be read does not take `/expand` away. A session that starts while the
    // record is there draws its rows unfolded, and has to fold them itself when the mod is turned off
    const isRecorded = (await $.store.get(EXPANDED_BY_MOD_KEY)) === true
    await markRows($, isRecorded || (await $.state.get(UNFOLDED_HERE)).value === true)

    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'expand' }, async $ => ({
    text: await toggleExpand($),
    // The model has no use for this line, so it stays out of requests
    isTextDisplayOnly: true,
  })).catch(() => ({
    text: 'Could not turn always-expand on or off: Claude Code could not read or write its settings or the mod\'s store.',
    isTextDisplayOnly: true,
  }))

  // A change the person made in /config is theirs to keep: turning the mod off must not undo it
  on('config.set', { key: 'verbose' }, async ($, e, next) => {
    const result = await next(e)
    // `composer` is the person at the terminal, `bridge` a phone or the web. A write of this mod's own carries neither
    const isChosenByPerson = e.origin?.kind === 'composer' || e.origin?.kind === 'bridge'
    // Refused, or answered by another mod with a value of its own: nothing was chosen
    const isDone = result.deny === undefined && result.value === e.value
    if (isChosenByPerson && isDone) await forgetExpand($)

    return result
  }).catch(($, e, next) => next(e))

  // `unload` is raised as the session lets the mod go: turned off, uninstalled, or moved (/cd) to a folder where it is
  // off. Never for a reload, an update or the end of the session
  on('session.end', { reason: 'unload' }, async ($, e, next) => {
    await undoExpand($)

    return next(e)
  }).catch(($, e, next) => next(e))
}
