import type { EngineInterface, Register } from 'claude-code'

import {
  EXPAND_COMMAND,
  EXPANDED_BY_MOD_KEY,
  FOLD_CONFIRM_MS,
  FOLD_CONFIRM_POLL_MS,
  FOLD_NOT_SAVED_TEXT,
  MAX_LOGGED_REASON_CHARS,
  RECORD_ATTEMPTS,
  SAVE_TRUST_MS,
  VERBOSE_CONFIG_KEY,
} from './constants'

/**
 * Whether this session's rows are unfolded because of `/expand`, run in it or before it began (or before the mod was
 * reloaded in it).
 *
 * Kept per session because each session draws by its own copy of the setting, read as it starts: the saved setting and
 * its record, which all sessions share, say nothing about the rows of this one.
 */
let isUnfoldedHere = false

/**
 * Whether the person chose Verbose output on in `/config` in this session, the store could not keep the choice, and
 * `/expand` has not changed it since.
 *
 * Kept per session for that case alone: the store then still says `/expand` turned the setting on, and turning the mod off
 * would fold the person's choice. Once the store holds the choice, what another session saves after it counts, and the
 * flag is down.
 */
let isOnChosenHere = false

/**
 * What the mod saves under {@link EXPANDED_BY_MOD_KEY} once Verbose output is saved as off, by `/expand`, by turning the mod
 * off, or by the person in `/config`.
 */
type FoldRecord = {
  /** When Verbose output was saved as off, in milliseconds since the epoch. */
  foldedAt: number
  /** Present when `/expand` folded the person's own Verbose output, which the next `/expand` gives back to them. */
  isPersons?: true
}

/** What the mod saves under {@link EXPANDED_BY_MOD_KEY} once the person's own Verbose output is saved as on. */
type PersonsOnRecord = {
  /** When Verbose output was saved as on, in milliseconds since the epoch. */
  personsOnAt: number
}

/**
 * What the store holds under {@link EXPANDED_BY_MOD_KEY}:
 * - `true` while Verbose output is saved as on because of `/expand`, which turning the mod off undoes
 * - a {@link FoldRecord} once it is saved as off
 * - a {@link PersonsOnRecord} once the person's own is saved as on, which turning the mod off leaves alone
 * - `undefined` when nothing is recorded, or the store holds nothing the mod writes
 */
type ExpandRecord = true | FoldRecord | PersonsOnRecord | undefined

/** What the store holds under {@link EXPANDED_BY_MOD_KEY} and the version it stands at, as a conditional write needs it. */
type HeldRecord = {
  record: ExpandRecord
  /** `undefined` when the store could not be read, so there is no version to hold a write to. */
  version: number | undefined
}

/** A write of the saved Verbose output that the store knows of, and what it saved. */
type KnownWrite = {
  /** When it was saved, in milliseconds since the epoch. */
  at: number
  /** Whether Verbose output was saved as on. */
  isOn: boolean
}

/** What a save of the record answers: whether it landed, and the version the key stands at then. */
type SaveOutcome = {
  isSet: boolean
  /** `undefined` for a save made outright, which does not say. */
  version: number | undefined
}

/** What `/expand` reads before it changes Verbose output. */
type ToggleContext = {
  held: HeldRecord
  /** Whether Verbose output is saved as on now, by the latest write the store knows of, else this session's copy. */
  isSavedOn: boolean
  /** Whether `/expand` folded the person's own Verbose output, which turning it on again gives back. */
  isPersonsFolded: boolean
}

/** The `/expand` output line for each way a toggle can end. */
type ToggleExpandResultText =
  | 'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.'
  | 'Always expand: off. Long output folds again (ctrl+o to expand).'
  | typeof FOLD_NOT_SAVED_TEXT
  | `Could not turn always-expand ${'on' | 'off'}: ${string}`

/**
 * Reads whether this session draws rows in full now, from the `verbose` row of `/config`; called by {@link toggleExpand}
 * and the `session.start` hook of {@link register}.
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
 * {@link readIsSavedOnTrustingRecord} and {@link confirmFoldSaved}.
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
 * Tells whether a value read back from the store is a {@link FoldRecord}; called by {@link parseRecord}.
 *
 * @param stored - What `$.store.get` read back.
 * @returns
 * - `true` for an object whose `foldedAt` is a number
 * - `false` for anything else
 * @example
 * isFoldRecord({ foldedAt: 1_764_590_400_000 }) // => true
 * isFoldRecord(true) // => false
 */
function isFoldRecord(stored: unknown): stored is FoldRecord {
  return typeof stored === 'object' && stored !== null && 'foldedAt' in stored && typeof stored.foldedAt === 'number'
}

/**
 * Tells whether a value read back from the store is a {@link PersonsOnRecord}; called by {@link parseRecord}.
 *
 * @param stored - What `$.store.get` read back.
 * @returns
 * - `true` for an object whose `personsOnAt` is a number
 * - `false` for anything else
 * @example
 * isPersonsOnRecord({ personsOnAt: 1_764_590_400_000 }) // => true
 * isPersonsOnRecord({ foldedAt: 1_764_590_400_000 }) // => false
 */
function isPersonsOnRecord(stored: unknown): stored is PersonsOnRecord {
  return typeof stored === 'object' && stored !== null && 'personsOnAt' in stored && typeof stored.personsOnAt === 'number'
}

/**
 * Keeps what the mod wrote and drops anything else; called by {@link readRecord} and {@link readHeldRecord}.
 *
 * @param stored - What `$.store.get` read back, which another version of the mod may have written.
 * @returns The {@link ExpandRecord} in it, or `undefined` for a shape this version does not know.
 * @example
 * parseRecord({ foldedAt: '2026-12-01' }) // a shape this version does not know
 * // => undefined
 */
function parseRecord(stored: unknown): ExpandRecord {
  if (stored === true) return true
  if (isFoldRecord(stored) || isPersonsOnRecord(stored)) return stored
  return undefined
}

/**
 * Reads what the mod last saved about Verbose output; called by the `session.start` hook of {@link register}.
 *
 * @param $ - The engine interface, for `$.store.get`.
 * @returns The {@link ExpandRecord} the store holds; rejects when the store cannot be read.
 * @example
 * await readRecord($) // the store holds expandedByMod: { foldedAt: 1_764_590_400_000 }
 * // => { foldedAt: 1_764_590_400_000 }
 */
async function readRecord($: EngineInterface): Promise<ExpandRecord> {
  return parseRecord(await $.store.get(EXPANDED_BY_MOD_KEY))
}

/**
 * Reads what the mod last saved about Verbose output and the version it stands at, so the write that follows lands only
 * while no other session has written since; called by {@link readToggleContext} and {@link undoExpand}.
 *
 * @param $ - The engine interface, for `$.store.get`.
 * @returns The {@link HeldRecord}; rejects when the store cannot be read.
 * @example
 * await readHeldRecord($) // nothing is recorded yet
 * // => { record: undefined, version: 0 }
 */
async function readHeldRecord($: EngineInterface): Promise<HeldRecord> {
  const { value, version } = await $.store.get(EXPANDED_BY_MOD_KEY, { isVersioned: true })
  return { record: parseRecord(value), version }
}

/**
 * Reads the write the store knows of in a record, if it holds one; called by {@link readIsSavedOnTrustingRecord}.
 *
 * @param record - What the store holds.
 * @returns
 * - the time and the value of a {@link FoldRecord} (off) or a {@link PersonsOnRecord} (on)
 * - `undefined` for `true`, which carries no time, and for no record
 * @example
 * readKnownWrite({ foldedAt: 1_764_590_400_000 }) // => { at: 1_764_590_400_000, isOn: false }
 */
function readKnownWrite(record: ExpandRecord): KnownWrite | undefined {
  if (isFoldRecord(record)) return { at: record.foldedAt, isOn: false }
  if (isPersonsOnRecord(record)) return { at: record.personsOnAt, isOn: true }
  return undefined
}

/**
 * Reads whether Verbose output is saved as on, taking a write the store knows of in the last {@link SAVE_TRUST_MS} over
 * this session's copy of the settings; called by {@link readToggleContext} and {@link undoExpand}.
 *
 * The copy shows another session's write 1 to 1.5 s late: a session that lets the mod go, or an `/expand`, right after
 * another session's fold or the person's choice in `/config` there would read the setting as it was before.
 *
 * @param $ - The engine interface, for `$.clock.now` and `$.settings.read`.
 * @param record - What the store holds, as {@link readHeldRecord} read it.
 * @returns
 * - the value of the write within {@link SAVE_TRUST_MS} of now: `false` after a fold, `true` after the person turned it on
 * - otherwise what {@link readIsSavedOn} reads
 * @example
 * await readIsSavedOnTrustingRecord($, { foldedAt: 1_764_590_400_000 }) // 800 ms later, this session's copy still says on
 * // => false
 */
async function readIsSavedOnTrustingRecord($: EngineInterface, record: ExpandRecord): Promise<boolean> {
  const knownWrite = readKnownWrite(record)
  if (knownWrite !== undefined) {
    const writeAgeMs = (await $.clock.now()) - knownWrite.at
    // A write time ahead of now, as after the clock was set back, is not trusted
    if (writeAgeMs >= 0 && writeAgeMs < SAVE_TRUST_MS) return knownWrite.isOn
  }
  return readIsSavedOn($)
}

/**
 * Saves the record, but only while the key still stands at `version`, so the record of a session that wrote since is not
 * overwritten; called by {@link turnExpand}, {@link recordFold}, {@link recordPersonsOn} and {@link restoreRecord}.
 *
 * @param $ - The engine interface, for `$.store.set`.
 * @param record - What to save.
 * @param version - What {@link readHeldRecord} read, or the version an earlier save answered; `undefined` when the store
 *   could not be read, which saves the record outright.
 * @returns The {@link SaveOutcome}; rejects when the store cannot be written.
 * @example
 * await saveRecord($, true, 4) // another session wrote at version 5 in between
 * // => { isSet: false, version: 5 }
 */
async function saveRecord($: EngineInterface, record: Exclude<ExpandRecord, undefined>, version: number | undefined): Promise<SaveOutcome> {
  // The store could not be read, so there is no version to hold the save to
  if (version === undefined) {
    await $.store.set(EXPANDED_BY_MOD_KEY, record)
    return { isSet: true, version: undefined }
  }
  return $.store.set(EXPANDED_BY_MOD_KEY, record, { ifVersion: version })
}

/**
 * Puts back what the store held before `/expand` recorded, unless another session has recorded since; called by
 * {@link applyToggle} when the change is refused.
 *
 * @param $ - The engine interface, for `$.store.set` and `$.store.delete`.
 * @param record - What the store held before.
 * @param version - What the store's save of `/expand` answered; the record of a session that wrote after it stays.
 * @returns Nothing; rejects when the store cannot be written.
 * @example
 * await restoreRecord($, undefined, 7) // nothing was recorded before, and nobody has recorded since
 * // => the key is removed
 */
async function restoreRecord($: EngineInterface, record: ExpandRecord, version: number | undefined): Promise<void> {
  if (record !== undefined) {
    await saveRecord($, record, version)
    return
  }
  // Nothing was recorded before: only the record `/expand` made goes
  if (version === undefined) await $.store.delete(EXPANDED_BY_MOD_KEY)
  else await $.store.delete(EXPANDED_BY_MOD_KEY, { ifVersion: version })
}

/**
 * Saves that Verbose output has just been saved as off, which sessions that read the setting in the next
 * {@link SAVE_TRUST_MS} take over their own copy of the settings; called by {@link applyToggle} and {@link undoExpand}.
 *
 * @param $ - The engine interface, for `$.clock.now` and `$.store.set`.
 * @param version - What {@link readHeldRecord} read; a record another session saved since stays.
 * @param isPersons - Whether the Verbose output folded was the person's own, which the next `/expand` gives back.
 * @returns Nothing; rejects when the store cannot be written.
 * @example
 * await recordFold($, 4, false) // at 2025-12-01T12:00:00Z
 * // => the store holds expandedByMod: { foldedAt: 1_764_590_400_000 }
 */
async function recordFold($: EngineInterface, version: number | undefined, isPersons: boolean): Promise<void> {
  const foldedAt = await $.clock.now()
  await saveRecord($, isPersons ? { foldedAt, isPersons: true } : { foldedAt }, version)
}

/**
 * Saves that the person's own Verbose output has just been given back as on, so no session takes it for what `/expand`
 * turned on; called by {@link applyToggle} when `/expand` turns on what it had folded.
 *
 * @param $ - The engine interface, for `$.clock.now` and `$.store.set`.
 * @param version - What {@link readHeldRecord} read; a record another session saved since stays.
 * @returns Nothing; rejects when the store cannot be written.
 * @example
 * await recordPersonsOn($, 4) // at 2025-12-01T12:00:00Z
 * // => the store holds expandedByMod: { personsOnAt: 1_764_590_400_000 }
 */
async function recordPersonsOn($: EngineInterface, version: number | undefined): Promise<void> {
  await saveRecord($, { personsOnAt: await $.clock.now() }, version)
}

/**
 * Keeps the person's choice of Verbose output in `/config`, where every session reads it at once, instead of the late
 * copy of the settings; called by the `config.set` hook of {@link register}.
 *
 * The session notes the choice first, and keeps the note only if the store cannot be written: turning the mod off then
 * honours the choice although the store still says `/expand` turned the setting on. Once the store holds the choice, a
 * record that another session saves after it (an `/expand` there) is read as it stands.
 *
 * A choice of off that Claude Code did not save (an unwritable `settings.json`) is not recorded: the record stays as it
 * was, so turning the mod off still undoes what `/expand` left on.
 *
 * @param $ - The engine interface, for `$.clock.now`, `$.settings.read` and `$.store.set`.
 * @param isOn - What the person chose.
 * @returns Nothing; rejects when the store cannot be written.
 * @example
 * await rememberChoice($, true) // the person turned Verbose output on in /config
 * // => turning the mod off leaves it on
 */
async function rememberChoice($: EngineInterface, isOn: boolean): Promise<void> {
  isUnfoldedHere = false
  isOnChosenHere = isOn
  // `$.config.set` answers before settings.json is written: a choice of off that did not read back as off was not saved, so
  // the record stays as it was (`true` is still there for turning the mod off to undo)
  if (!isOn && !(await confirmFoldSaved($))) return
  const savedAt = await $.clock.now()
  // Replaces whatever `/expand` recorded: the person's choice is the latest write, whatever was read before it
  await $.store.set(EXPANDED_BY_MOD_KEY, isOn ? { personsOnAt: savedAt } : { foldedAt: savedAt })
  // The store carries the choice now, so the session's own note is not needed any more
  isOnChosenHere = false
}

/**
 * Tells whether this session's rows are unfolded because of `/expand`, from what the store holds and what the session draws
 * now; called by the `session.start` hook of {@link register}, which a reload of the mod runs again.
 *
 * @param record - What the store holds.
 * @param isRowOn - Whether this session draws rows in full now.
 * @returns
 * - `true` while `/expand` has the setting saved as on, or when it was saved as off while this session still draws in full
 * - `false` for rows the person unfolded, or when the session draws its rows folded
 * @example
 * isUnfoldedByExpand({ foldedAt: 1_764_590_400_000 }, true) // another session folded the setting; these rows are still unfolded
 * // => true
 */
function isUnfoldedByExpand(record: ExpandRecord, isRowOn: boolean): boolean {
  if (record === true) return true
  // The rows are `/expand`'s when the mod folded the setting and they stayed unfolded; the person's own are theirs
  return isRowOn && isFoldRecord(record) && record.isPersons !== true
}

/**
 * Words a failure for the person: the engine's own message where it gave one.
 *
 * @param error - What was thrown.
 * @returns The message of an `Error`, else the error as text.
 * @example
 * describeFailure(new Error('the store is locked')) // => 'the store is locked'
 */
function describeFailure(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Reads what `/expand` has to know before it changes Verbose output; called by {@link turnExpand}, once more for each
 * time another session wrote while it decided.
 *
 * @param $ - The engine interface.
 * @param isExpandedNow - Whether this session draws rows in full now.
 * @returns The {@link ToggleContext}. A store or settings that cannot be read do not take `/expand` away: the store then
 *   reads as if nothing were recorded, and the settings as this session's own rows.
 * @example
 * await readToggleContext($, false) // saved as on by the person, nothing recorded
 * // => { held: { record: undefined, version: 0 }, isSavedOn: true, isPersonsFolded: false }
 */
async function readToggleContext($: EngineInterface, isExpandedNow: boolean): Promise<ToggleContext> {
  const held = await readHeldRecord($).catch((): HeldRecord => ({ record: undefined, version: undefined }))
  const isSavedOn = await readIsSavedOnTrustingRecord($, held.record).catch(() => isExpandedNow)
  // `/expand` folded the person's own Verbose output: turned on again, it is theirs, with nothing to undo
  const isPersonsFolded = isFoldRecord(held.record) && held.record.isPersons === true
  return { held, isSavedOn, isPersonsFolded }
}

/**
 * Changes Verbose output once `/expand` has recorded what it needs, and settles the record after; called by
 * {@link turnExpand}.
 *
 * @param $ - The engine interface.
 * @param shouldExpand - Whether `/expand` turns rows on.
 * @param context - What {@link readToggleContext} read.
 * @param recorded - What the store's save of `true` answered, when `/expand` saved it before the change.
 * @returns The `/expand` output line: {@link FOLD_NOT_SAVED_TEXT} when a fold did not read back as off in the saved settings,
 *   with the record left as it was.
 * @example
 * await applyToggle($, true, context, { isSet: true, version: 7 }) // Verbose output was off
 * // => "Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them."
 */
async function applyToggle(
  $: EngineInterface,
  shouldExpand: boolean,
  context: ToggleContext,
  recorded: SaveOutcome | undefined,
): Promise<ToggleExpandResultText> {
  const { held, isSavedOn, isPersonsFolded } = context
  const written = await $.config
    .set({ key: VERBOSE_CONFIG_KEY, value: shouldExpand })
    .catch((error: unknown) => ({ deny: describeFailure(error), value: undefined }))
  // Refused, or answered by another mod with a value of its own: the rows and what is saved are as they were
  if (written.deny !== undefined || written.value !== shouldExpand) {
    // What the store held before goes back, unless another session has recorded since
    if (recorded !== undefined) await restoreRecord($, held.record, recorded.version).catch(() => undefined)
    const reason = written.deny ?? `another mod keeps Verbose output ${shouldExpand ? 'off' : 'on'}.`
    return `Could not turn always-expand ${shouldExpand ? 'on' : 'off'}: ${reason}`
  }
  isUnfoldedHere = shouldExpand
  // The setting is `/expand`'s to undo, or the person's choice given back; no longer a choice made here in /config
  isOnChosenHere = false
  // The rows are as asked even if the store cannot be written; turning the mod off then folds them once more
  if (shouldExpand && isPersonsFolded) await recordPersonsOn($, held.version).catch(() => undefined)
  if (!shouldExpand) {
    // `$.config.set` answers before settings.json is written: a fold that did not read back as off was not saved, so the record
    // stays as it was (`true` is still there for turning the mod off to undo) and the person is told
    if (!(await confirmFoldSaved($))) return FOLD_NOT_SAVED_TEXT
    // Saved as on with no record of `/expand`'s, what is folded now is the person's own
    await recordFold($, held.version, isPersonsFolded || (held.record !== true && isSavedOn)).catch(() => undefined)
  }

  return shouldExpand
    ? 'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.'
    : 'Always expand: off. Long output folds again (ctrl+o to expand).'
}

/**
 * Flips Claude Code's `verbose` setting, which draws tool output and thinking in full as ctrl+o does; run by the `/expand` command of {@link register}.
 *
 * @param $ - The engine interface of the command's hook.
 * @returns What {@link turnExpand} answers for the side this session's rows are not on now.
 * @example
 * await toggleExpand($) // Verbose output was off
 * // => "Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them."
 */
async function toggleExpand($: EngineInterface): Promise<ToggleExpandResultText> {
  return turnExpand($, !(await readIsExpanded($)))
}

/**
 * Turns always-expanded rows on as `/expand` does, and says so in the transcript; called by the `session.start` hook of
 * {@link register} in the first interactive session that loads the mod, so installing it is enough to unfold the rows.
 *
 * It records `true` as `/expand` does, so turning the mod off folds the rows again.
 *
 * @param $ - The engine interface of the `session.start` hook.
 * @returns Nothing. The transcript line says the rows are on and how to fold them, or why they could not be turned on.
 * @example
 * await expandOnFirstLoad($) // nothing recorded, Verbose output off
 * // => the transcript shows "always-expand turned Verbose output on: … Run /expand to fold them."
 */
async function expandOnFirstLoad($: EngineInterface): Promise<void> {
  const resultText = await turnExpand($, true)
  // Turned on: tell the person what changed and how to fold it. Any other answer is the reason, on one line
  $.ui.log(
    resultText === 'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.'
      ? 'always-expand turned Verbose output on: tool output and thinking are shown in full. Run /expand to fold them.'
      : toLogReason(resultText),
  )
}

/**
 * Turns Claude Code's `verbose` setting from the side this session's rows are on to the other; called by
 * {@link toggleExpand} (`/expand`) and {@link expandOnFirstLoad} (the first interactive session that loads the mod).
 *
 * The setting is Claude Code's own, so the choice lasts across sessions until `/expand` runs again or the mod is turned
 * off, and rows already on screen are redrawn at once. Verbose output the person turned on stays theirs when `/expand`
 * folds it and turns it on again.
 *
 * What it records, it records only while no other session has recorded since it read: if one did, it reads and decides again.
 *
 * @param $ - The engine interface of the calling hook.
 * @param shouldExpand - Whether to turn rows on; this session draws them the other way now.
 * @returns
 * - `Always expand: on. …` after turning it on
 * - `Always expand: off. …` after turning it off
 * - `Always expand: off in this session only. …` when the rows folded but the saved Verbose output did not read back as off
 * - `Could not turn always-expand on|off: <reason>` when the setting refused the change (a managed setting, for one),
 *   another mod answered with a value of its own, the store could not record it, or other sessions kept changing the record
 * @example
 * await turnExpand($, true) // Verbose output was off
 * // => "Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them."
 */
async function turnExpand($: EngineInterface, shouldExpand: boolean): Promise<ToggleExpandResultText> {
  const isExpandedNow = !shouldExpand
  const direction = shouldExpand ? 'on' : 'off'

  for (let attempt = 1; attempt <= RECORD_ATTEMPTS; attempt++) {
    const context = await readToggleContext($, isExpandedNow)
    const { held, isSavedOn, isPersonsFolded } = context
    // Saved as on by `/expand` already, it is written again all the same: a fold of another session that read the record
    // before this write then finds it changed, and leaves it
    const shouldRecord = shouldExpand && !isPersonsFolded && (held.record === true || !isSavedOn)
    if (!shouldRecord) return applyToggle($, shouldExpand, context, undefined)

    // Recorded before the change: if recording fails, the setting is not left on with nothing to undo it
    let recorded: SaveOutcome
    try {
      recorded = await saveRecord($, true, held.version)
    } catch (error) {
      // The record is there already, so the rows can go on without this write
      if (held.record !== true) return `Could not turn always-expand ${direction}: ${describeFailure(error)}`
      recorded = { isSet: true, version: undefined }
    }
    if (recorded.isSet) return applyToggle($, shouldExpand, context, recorded)
    // Another session recorded since the read: read, and decide, again
  }
  return `Could not turn always-expand ${direction}: another session keeps changing what the mod saved. Run /expand again.`
}

/**
 * Waits for the settings to show Verbose output as off, which shows that Claude Code saved the fold; called by
 * {@link applyToggle} (`/expand` folding) and {@link undoExpand}.
 *
 * `$.config.set` answers before `settings.json` is written and does not report a failed save: the settings read back the
 * new value within {@link FOLD_CONFIRM_MS} when the file was written, and never when it was not.
 *
 * @param $ - The engine interface, for `$.settings.read` and `$.clock.sleep`.
 * @returns
 * - `true` once the saved setting reads as off
 * - `false` when it still reads as on (or cannot be read) after {@link FOLD_CONFIRM_MS}
 * @example
 * await confirmFoldSaved($) // the file cannot be written
 * // => false, after 500 ms
 */
async function confirmFoldSaved($: EngineInterface): Promise<boolean> {
  for (let waitedMs = 0; ; waitedMs += FOLD_CONFIRM_POLL_MS) {
    // Settings that cannot be read confirm nothing
    const isSavedOn = await readIsSavedOn($).catch(() => true)
    if (!isSavedOn) return true
    if (waitedMs >= FOLD_CONFIRM_MS) return false
    // A clock that cannot sleep ends the wait early: the read-back then counts as it stands
    await $.clock.sleep(FOLD_CONFIRM_POLL_MS).catch(() => undefined)
  }
}

/**
 * Turns Verbose output off again if `/expand` had turned it on; run by the `session.end` hook of {@link register}
 * when the mod is turned off or uninstalled.
 *
 * Without it the setting outlives the mod, and rows stay unfolded in every session with nothing left to fold them.
 * Each session that has the mod loaded runs it for its own rows; the first one also turns the saved setting off.
 *
 * @param $ - The engine interface of the `session.end` hook, which answers until that hook returns.
 * @returns Nothing. Verbose output the person turned on in `/config` stays on; when the setting cannot be turned off,
 *   Claude Code does not save the fold, or the store cannot be read while Verbose output is on, a line in the transcript says so.
 * @example
 * await undoExpand($) // after `/expand` turned rows on
 * // => /config shows Verbose output: false
 */
async function undoExpand($: EngineInterface): Promise<void> {
  // The person chose Verbose output on in this session and the store could not keep it: theirs, whatever the store says
  if (isOnChosenHere) return
  let held: HeldRecord
  try {
    held = await readHeldRecord($)
  } catch (error) {
    // Nothing says whether `/expand` turned Verbose output on, so it is left as it is, and the person is told if it is on
    await logUnreadableStore($, describeFailure(error))
    return
  }
  const isRecorded = held.record === true
  // Nothing in this session is `/expand`'s doing
  if (!isRecorded && !isUnfoldedHere) return
  // Undone by another session, or changed there in /config: saved as on now, it is the person's own choice
  if (!isRecorded && (await readIsSavedOnTrustingRecord($, held.record))) return

  // Written even if this session draws its rows folded: the saved setting is the one that outlives the mod
  const written = await $.config
    .set({ key: VERBOSE_CONFIG_KEY, value: false })
    .catch((error: unknown) => ({ deny: describeFailure(error), value: undefined }))
  // Refused, failed, or kept on by another mod: the record stays, so the mod can still undo it when it is on again
  if (written.deny !== undefined || written.value === true) {
    logFoldFailure($, written.deny ?? 'another mod keeps Verbose output on')
    return
  }
  isUnfoldedHere = false
  // Rows only: the saved setting was off already, and there is no record to settle
  if (!isRecorded) return
  // The record says the fold is saved only once the settings show it; else it stays, and the next turn-off tries again
  if (!(await confirmFoldSaved($))) {
    logFoldFailure($, 'the saved setting did not read back as off')
    return
  }
  // Sessions that let the mod go in the next few seconds still read the setting as on: the fold tells them it was `/expand`'s
  await recordFold($, held.version, false).catch(() => undefined)
}

/**
 * Makes an engine message fit one transcript line: control characters (a newline or an escape code in a parse error that
 * quotes the file) become spaces, and a long message is cut; called by {@link logUnreadableStore}, {@link logFoldFailure} and
 * {@link expandOnFirstLoad}.
 *
 * @param reason - What the engine gave as the reason.
 * @returns The reason on one line, at most {@link MAX_LOGGED_REASON_CHARS} characters and an ellipsis.
 * @example
 * toLogReason('bad\nline') // => 'bad line'
 */
function toLogReason(reason: string): string {
  const oneLine = reason.replace(/\p{Cc}+/gu, ' ').trim()
  return oneLine.length > MAX_LOGGED_REASON_CHARS ? `${oneLine.slice(0, MAX_LOGGED_REASON_CHARS)}…` : oneLine
}

/**
 * Says in the transcript that turning the mod off could not read what `/expand` saved, when Verbose output is on; called by
 * {@link undoExpand}.
 *
 * Without the record there is no telling whether `/expand` turned Verbose output on or the person did, so the setting is
 * left alone and the person decides. Nothing is said while it is saved as off: there is nothing to fold.
 *
 * @param $ - The engine interface, for `$.settings.read` and `$.ui.log`.
 * @param reason - Why the store could not be read, as the engine words it.
 * @returns Nothing.
 * @example
 * await logUnreadableStore($, 'the store file is not valid JSON') // Verbose output is saved as on
 * // => the transcript shows "always-expand could not read what /expand saved (the store file is not valid JSON), so it left Verbose output on. …"
 */
async function logUnreadableStore($: EngineInterface, reason: string): Promise<void> {
  // Settings that cannot be read say nothing about it being off, so the person is told
  const isSavedOn = await readIsSavedOn($).catch(() => true)
  if (!isSavedOn) return
  $.ui.log(
    `always-expand could not read what /expand saved (${toLogReason(reason)}), so it left Verbose output on. If /expand turned it on, turn Verbose output off in /config to fold the rows.`,
  )
}

/**
 * Says in the transcript that turning the mod off could not fold the rows; called by {@link undoExpand}.
 *
 * @param $ - The engine interface, for `$.ui.log`.
 * @param reason - Why the setting stays on.
 * @returns Nothing.
 * @example
 * logFoldFailure($, 'set by your organization')
 * // => the transcript shows "always-expand could not fold the rows /expand unfolded (set by your organization). …"
 */
function logFoldFailure($: EngineInterface, reason: string): void {
  $.ui.log(`always-expand could not fold the rows /expand unfolded (${toLogReason(reason)}). Turn Verbose output off in /config to fold them.`)
}

/**
 * Registers `/expand`, the turn-on of the first interactive session, and what undoes them; the engine calls it at load and
 * on every reload.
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
    // record is there, or whose rows are still unfolded after another session folded the setting (as after a reload of
    // the mod), draws its rows unfolded, and has to fold them itself when the mod is turned off
    const record = await readRecord($)
    const isRowOn = await readIsExpanded($).catch(() => false)
    isUnfoldedHere = isUnfoldedByExpand(record, isRowOn)
    // Nothing recorded means `/expand` never ran and no /config choice was seen: the first session a person types in turns
    // rows on, as installing the mod promises. Verbose output already on is the person's, and stays so
    if (e.isInteractive && record === undefined && !isRowOn) await expandOnFirstLoad($)

    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'expand' }, async $ => ({
    text: await toggleExpand($),
    // The model has no use for this line, so it stays out of requests
    isTextDisplayOnly: true,
  })).catch(($, e, next) => ({
    text: `Could not turn always-expand on or off: ${next.error.message ?? "Claude Code could not read or write its settings or the mod's store."}`,
    isTextDisplayOnly: true,
  }))

  // A change the person made in /config is theirs to keep: turning the mod off must not undo it
  on('config.set', { key: 'verbose' }, async ($, e, next) => {
    const result = await next(e)
    // `composer` is the person at the terminal, `bridge` a phone or the web. A write of this mod's own carries neither
    const isChosenByPerson = e.origin?.kind === 'composer' || e.origin?.kind === 'bridge'
    // Refused, or answered by another mod with a value of its own: nothing was chosen
    const isDone = result.deny === undefined && result.value === e.value
    // The session keeps the choice even if the store cannot be written
    if (isChosenByPerson && isDone) await rememberChoice($, e.value === true).catch(() => undefined)

    return result
  }).catch(($, e, next) => next(e))

  // `unload` is raised as the session lets the mod go: turned off, uninstalled, or moved (/cd) to a folder where it is
  // off. Never for a reload, an update or the end of the session
  on('session.end', { reason: 'unload' }, async ($, e, next) => {
    await undoExpand($)

    return next(e)
  }).catch(($, e, next) => next(e))
}
