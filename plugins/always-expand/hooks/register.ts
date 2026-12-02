import type { EngineInterface, Register } from 'claude-code'

import { EXPAND_COMMAND, EXPANDED_BY_MOD_KEY, FOLD_TRUST_MS, VERBOSE_CONFIG_KEY } from './constants'

/**
 * Whether this session's rows are unfolded because of `/expand`, run in it or before it began.
 *
 * Kept per session because each session draws by its own copy of the setting, read as it starts: the saved setting and
 * its record, which all sessions share, say nothing about the rows of this one.
 */
let isUnfoldedHere = false

/** What the mod saves under {@link EXPANDED_BY_MOD_KEY} once it has saved Verbose output as off. */
type FoldRecord = {
  /** When the mod saved Verbose output as off, in milliseconds since the epoch. */
  foldedAt: number
  /** Present when `/expand` folded the person's own Verbose output, which the next `/expand` gives back to them. */
  isPersons?: true
}

/**
 * What the store holds under {@link EXPANDED_BY_MOD_KEY}:
 * - `true` while Verbose output is saved as on because of `/expand`, which turning the mod off undoes
 * - a {@link FoldRecord} once the mod has saved it as off
 * - `undefined` when the mod never did, or the person has chosen in `/config` since
 */
type ExpandRecord = true | FoldRecord | undefined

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
 * Reads whether Verbose output is saved as on, from this session's copy of the settings; called by
 * {@link readIsSavedOnTrustingFold}.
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
 * Tells whether a value read back from the store is a {@link FoldRecord}; called by {@link readRecord}.
 *
 * @param stored - What `$.store.get` read back.
 * @returns
 * - `true` for an object whose `foldedAt` is a number
 * - `false` for anything else
 * @example
 * isFoldRecord({ foldedAt: 1764590400000 }) // => true
 * isFoldRecord(true) // => false
 */
function isFoldRecord(stored: unknown): stored is FoldRecord {
  return typeof stored === 'object' && stored !== null && 'foldedAt' in stored && typeof stored.foldedAt === 'number'
}

/**
 * Reads what the mod last saved about Verbose output; called by {@link toggleExpand}, {@link undoExpand} and the
 * `session.start` hook of {@link register}.
 *
 * @param $ - The engine interface, for `$.store.get`.
 * @returns
 * - `true` while Verbose output is saved as on because of `/expand`
 * - a {@link FoldRecord} once the mod has saved it as off
 * - `undefined` when nothing is recorded, or the store holds nothing the mod writes
 * @example
 * await readRecord($) // the store holds expandedByMod: { foldedAt: 1764590400000 }
 * // => { foldedAt: 1764590400000 }
 */
async function readRecord($: EngineInterface): Promise<ExpandRecord> {
  const stored = await $.store.get(EXPANDED_BY_MOD_KEY)
  if (stored === true) return true
  return isFoldRecord(stored) ? stored : undefined
}

/**
 * Reads whether Verbose output is saved as on, taking a fold the mod saved in the last {@link FOLD_TRUST_MS} over this
 * session's copy of the settings; called by {@link toggleExpand} and {@link undoExpand}.
 *
 * The copy shows another session's write 1 to 1.5 s late: sessions that let the mod go together, or an `/expand` right
 * after another session's, would read the setting as on although the mod has just saved it as off.
 *
 * @param $ - The engine interface, for `$.clock.now` and `$.settings.read`.
 * @param record - What the store holds, as {@link readRecord} read it.
 * @returns
 * - `false` within {@link FOLD_TRUST_MS} after the mod saved Verbose output as off
 * - otherwise what {@link readIsSavedOn} reads
 * @example
 * await readIsSavedOnTrustingFold($, { foldedAt: 1764590400000 }) // 800 ms later, this session's copy still says on
 * // => false
 */
async function readIsSavedOnTrustingFold($: EngineInterface, record: ExpandRecord): Promise<boolean> {
  if (typeof record === 'object') {
    const foldAgeMs = (await $.clock.now()) - record.foldedAt
    // A fold time ahead of now, as after the clock was set back, is not trusted
    if (foldAgeMs >= 0 && foldAgeMs < FOLD_TRUST_MS) return false
  }
  return readIsSavedOn($)
}

/**
 * Saves that the mod has just saved Verbose output as off; called by {@link toggleExpand} and {@link undoExpand}.
 *
 * Sessions that read the setting in the next {@link FOLD_TRUST_MS} take it over their own copy of the settings.
 *
 * @param $ - The engine interface, for `$.clock.now` and `$.store.set`.
 * @param isPersons - Whether the Verbose output folded was the person's own, which the next `/expand` gives back.
 * @returns Nothing.
 * @example
 * await recordFold($, false) // at 2025-12-01T12:00:00Z
 * // => the store holds expandedByMod: { foldedAt: 1764590400000 }
 */
async function recordFold($: EngineInterface, isPersons: boolean): Promise<void> {
  const foldedAt = await $.clock.now()
  const record: FoldRecord = isPersons ? { foldedAt, isPersons: true } : { foldedAt }
  await $.store.set(EXPANDED_BY_MOD_KEY, record)
}

/**
 * Forgets what `/expand` did, so turning the mod off has nothing to undo; called by the `config.set` hook of
 * {@link register} when the person chooses Verbose output in `/config`.
 *
 * @param $ - The engine interface.
 * @returns Nothing.
 * @example
 * await forgetExpand($) // the person turned Verbose output on in /config
 * // => turning the mod off leaves it on
 */
async function forgetExpand($: EngineInterface): Promise<void> {
  isUnfoldedHere = false
  await $.store.delete(EXPANDED_BY_MOD_KEY)
}

/**
 * Flips Claude Code's `verbose` setting, which draws tool output and thinking in full as ctrl+o does; run by the `/expand` command of {@link register}.
 *
 * The setting is Claude Code's own, so the choice lasts across sessions until `/expand` runs again or the mod is turned
 * off, and rows already on screen are redrawn at once. Verbose output the person turned on stays theirs when `/expand`
 * folds it and turns it on again.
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
  // A store that cannot be read does not take `/expand` away: it reads as if nothing were recorded
  const record = await readRecord($).catch(() => undefined)
  const isSavedOn = await readIsSavedOnTrustingFold($, record)
  // `/expand` folded the person's own Verbose output: turned on again, it is theirs, with nothing to undo
  const isPersonsFolded = typeof record === 'object' && record.isPersons === true
  // Saved as on already, it stays whose it is: the person's, or `/expand`'s of another session, which has recorded it
  const shouldRecord = shouldExpand && !isSavedOn && !isPersonsFolded
  // Recorded before the change: if recording fails, the setting is not left on with nothing to undo it
  if (shouldRecord) await $.store.set(EXPANDED_BY_MOD_KEY, true)

  const written = await $.config
    .set({ key: VERBOSE_CONFIG_KEY, value: shouldExpand })
    .catch((error: unknown) => ({ deny: String(error), value: undefined }))
  // Refused, or answered by another mod with a value of its own: the rows and what is saved are as they were
  if (written.deny !== undefined || written.value !== shouldExpand) {
    // What the store held before goes back, another session's record included
    if (shouldRecord) {
      await (record === undefined
        ? $.store.delete(EXPANDED_BY_MOD_KEY)
        : $.store.set(EXPANDED_BY_MOD_KEY, record))
    }
    const reason = written.deny ?? `another mod keeps Verbose output ${shouldExpand ? 'off' : 'on'}.`
    return `Could not turn always-expand ${shouldExpand ? 'on' : 'off'}: ${reason}`
  }
  isUnfoldedHere = shouldExpand
  // The rows are as asked even if the store cannot be written; turning the mod off then folds them once more
  if (shouldExpand && isPersonsFolded) await $.store.delete(EXPANDED_BY_MOD_KEY).catch(() => undefined)
  // Saved as on with no record of `/expand`'s, what is folded now is the person's own
  if (!shouldExpand) await recordFold($, isPersonsFolded || (record !== true && isSavedOn)).catch(() => undefined)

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
 * @returns Nothing. Verbose output the person turned on in `/config` has no record and stays on; when the setting
 *   cannot be turned off, a line in the transcript says so.
 * @example
 * await undoExpand($) // after `/expand` turned rows on
 * // => /config shows Verbose output: false
 */
async function undoExpand($: EngineInterface): Promise<void> {
  const record = await readRecord($)
  const isRecorded = record === true
  // Nothing in this session is `/expand`'s doing
  if (!isRecorded && !isUnfoldedHere) return
  // Undone by another session, or changed there in /config: saved as on now, it is the person's own choice
  if (!isRecorded && (await readIsSavedOnTrustingFold($, record))) return

  // Written even if this session draws its rows folded: the saved setting is the one that outlives the mod
  const written = await $.config
    .set({ key: VERBOSE_CONFIG_KEY, value: false })
    .catch((error: unknown) => ({ deny: String(error), value: undefined }))
  // Refused, failed, or kept on by another mod: the record stays, so the mod can still undo it when it is on again
  if (written.deny !== undefined || written.value === true) {
    const reason = written.deny ?? 'another mod keeps Verbose output on'
    $.ui.log(`always-expand could not fold the rows /expand unfolded (${reason}). Turn Verbose output off in /config to fold them.`)
    return
  }
  isUnfoldedHere = false
  // Sessions that let the mod go in the next few seconds still read the setting as on: the fold tells them it was `/expand`'s
  if (isRecorded) await recordFold($, false).catch(() => undefined)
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
    isUnfoldedHere = (await readRecord($)) === true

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
