import type { Register } from 'claude-code'

import { KEPT_KIND, MASK, MAX_SHOWN_CHARS, SHELL_TOOLS, UNTOUCHED_DOORS } from './constants'
import { describeFound, findLiteralSecret, type Masked, type MaskedValue, maskSecrets, mergeFound } from './mask'
import { type Engine, keepValue, maskKeptValues, removeKept } from './vault'

/** A block of a row, as the Messages API spells it: a `type` and that type's own fields. */
type Block = { type: string; [field: string]: unknown }

/** A value that is an object with named fields. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The command of a shell tool's call; undefined for a call of any other tool. */
function shellCommand(call: { tool: string }): string | undefined {
  if (!SHELL_TOOLS.has(call.tool)) return undefined
  const command = (call as { command?: unknown }).command
  return typeof command === 'string' ? command : undefined
}

/**
 * Why a command was refused, in words the model can act on. It names the kind and never the value.
 *
 * @param plugin - This plugin's name, so the person can tell who refused.
 * @param kind - What the command spells out ("API key").
 * @returns The refusal the model reads in place of the command's result.
 */
function refusal(plugin: string, kind: string): string {
  const article = /^[aeiou]/i.test(kind) ? 'an' : 'a'
  return (
    `${plugin}: this command spells out ${article} ${kind}. A command is shown on screen and stays in the ` +
    'transcript, so read the value inside the command instead (an environment variable, a private file, a ' +
    `password manager such as "$(op read 'op://vault/item/field')") and run it again.`
  )
}

/**
 * What the model is told beside a result that had values masked, so that it neither takes `•••` for
 * the real value nor writes it back.
 *
 * @param plugin - This plugin's name.
 * @param found - What was masked, from {@link maskSecrets}.
 * @param kept - The values kept for a command to read, from {@link keepValues}; none when keeping is off.
 * @returns One paragraph for the model.
 */
function reminder(plugin: string, found: ReadonlyMap<string, number>, kept: readonly Kept[] = []): string {
  const masked = `${plugin} masked ${describeFound(found)} in this result as ${MASK} before you or the transcript received it. `
  if (kept.length === 0) {
    return (
      masked +
      `The real value is unchanged where it lives. Never write ${MASK} back as a value; to use the secret, refer to ` +
      'it without printing it (an environment variable, a file, a password manager).'
    )
  }
  const references = kept.map(({ kind, shown, path }) =>
    shown === ''
      ? `${kind}: the whole value is "$(cat '${path}')"`
      : `${kind} shown as ${shown}: replace ${MASK} with "$(cat '${path}')"`,
  )
  return (
    masked +
    `Never write ${MASK} back as a value. Each value is kept in a private file that a shell command can read: use ` +
    `the reference below, and never print the value. ${references.join('; ')}. ` +
    'The files are removed when this session ends.'
  )
}

/** A masked value that was kept: its kind, what the masked text shows for it, and the file that holds it. */
type Kept = { kind: string; shown: string; path: string }

/**
 * Masks a text: secrets by their shape, then any value kept earlier, whatever it looks like.
 *
 * Why it exists: a kept value that a command reads back (`cat` of its file) has nothing around it that a
 * shape could go by. Called for every text the hooks mask.
 *
 * @param text - What a tool returned, or the text of a row.
 * @param values - Receives each value masked by shape, for {@link keepValues}.
 * @returns The masked text and what was masked in it.
 */
function maskAll(text: string, values: MaskedValue[]): Masked {
  const firstNew = values.length
  const byShape = maskSecrets(text, values)
  const again = maskKeptValues(byShape.text)
  if (again.count > 0) byShape.found.set(KEPT_KIND, (byShape.found.get(KEPT_KIND) ?? 0) + again.count)
  for (let index = firstNew; index < values.length; index += 1) {
    const value = values[index]
    // A later rule masked more of this place: the text no longer shows where the value goes, so it is not kept
    if (value !== undefined && value.shown !== '' && !again.text.includes(value.shown)) values[index] = { ...value, value: '' }
  }
  return { text: again.text, found: byShape.found }
}

/**
 * Shortens what a masked text shows for a value to what fits in a reminder.
 *
 * @param shown - The text that took the value's place (`Bearer •••`); it can be long.
 * @returns The end of its last line, where the mask and the name beside it are.
 *
 * @example
 * labelOf('Bearer •••') // 'Bearer •••'
 */
function labelOf(shown: string): string {
  const line = shown.trim().split('\n').pop() ?? ''
  return line.length > MAX_SHOWN_CHARS ? `…${line.slice(-MAX_SHOWN_CHARS)}` : line
}

/**
 * Keeps each masked value in a private file, so that a command can use what the model cannot read.
 *
 * Why it exists: masking alone puts a value that a tool returned for the next step (an upload token, a
 * signed header) out of reach. Called by both hooks after they masked a result.
 *
 * @param $ - The engine, which runs the program that writes a file.
 * @param values - What {@link maskAll} collected.
 * @returns One entry for each value that was kept, in the order they were masked.
 */
async function keepValues($: Engine, values: readonly MaskedValue[]): Promise<Kept[]> {
  const kept: Kept[] = []
  for (const { kind, value, shown } of values) {
    // A value that holds the mask was masked before it came here: the real text is gone
    if (value === '' || value.includes(MASK)) continue
    const path = await keepValue($, value)
    // The same value twice in one result is one reference
    if (path === undefined || kept.some(entry => entry.path === path)) continue
    kept.push({ kind, shown: labelOf(shown), path })
  }
  return kept
}

/**
 * Masks the texts of a tool's own result record: what the screen draws and the transcript stores.
 *
 * Why it exists: the conversation's row of a result is masked by the `session.append` hook, but the
 * record a tool returns beside it (a shell's `stdout`, a read file's `content`) is stored and drawn as
 * the tool made it. For the tools whose record is their text, it is masked here.
 *
 * @param tool - The tool's name.
 * @param result - The record the tool returned.
 * @param found - Receives what was masked.
 * @param values - Receives the values themselves, for {@link keepValues}.
 * @returns The record with its texts masked, or undefined when this tool's record is left alone
 *   or holds nothing to mask.
 */
function maskRecord(tool: string, result: unknown, found: Map<string, number>, values: MaskedValue[]): unknown {
  if (!isRecord(result)) return undefined
  // A shell's output; an image's bytes are not text
  if (SHELL_TOOLS.has(tool) && result.isImage !== true) {
    const fields: Record<string, string> = {}
    for (const name of ['stdout', 'stderr']) {
      const text = result[name]
      if (typeof text !== 'string') continue
      const masked = maskAll(text, values)
      if (masked.found.size === 0) continue
      mergeFound(found, masked.found)
      fields[name] = masked.text
    }
    return Object.keys(fields).length === 0 ? undefined : { ...result, ...fields }
  }
  // A file read as text
  if (tool === 'Read' && result.type === 'text' && isRecord(result.file) && typeof result.file.content === 'string') {
    const masked = maskAll(result.file.content, values)
    if (masked.found.size === 0) return undefined
    mergeFound(found, masked.found)
    return { ...result, file: { ...result.file, content: masked.text } }
  }
  return undefined
}

/**
 * Masks the text of one block of a row: a text block, or a tool result's text.
 *
 * @param block - A block as the Messages API spells it.
 * @param found - Receives what was masked.
 * @param values - Receives the values themselves, for {@link keepValues}.
 * @returns The block, or a copy with its text masked.
 */
function maskBlock(block: Block, found: Map<string, number>, values: MaskedValue[]): Block {
  const maskText = (text: string): string => {
    const masked = maskAll(text, values)
    mergeFound(found, masked.found)
    return masked.text
  }
  if (block.type === 'text' && typeof block.text === 'string') return { ...block, text: maskText(block.text) }
  if (block.type !== 'tool_result') return block
  // A tool result holds its text as one string or as text blocks
  if (typeof block.content === 'string') return { ...block, content: maskText(block.content) }
  if (!Array.isArray(block.content)) return block
  return {
    ...block,
    content: block.content.map((part: unknown) =>
      isRecord(part) && part.type === 'text' && typeof part.text === 'string' ? { ...part, text: maskText(part.text) } : part,
    ),
  }
}

/** What a row is, in the words of the notice: "the result of Bash", "an attachment". */
function describeRow(door: string, origin: unknown): string {
  if (door === 'tool-result' || door === 'tool-message') {
    const tool = isRecord(origin) && typeof origin.tool === 'string' ? origin.tool : 'a tool'
    return `the result of ${tool}`
  }
  const words: Record<string, string> = {
    response: "Claude's reply",
    attachment: 'an attachment',
    delivery: 'a delivered message',
    'hook-context': "a hook's context",
    compaction: 'the compaction summary',
    command: "a command's output",
    note: "a plugin's note",
  }
  return words[door] ?? 'a row of the conversation'
}

/**
 * Registers the hooks that keep secrets out of the conversation; the engine calls it at load and on every reload.
 *
 * - `tool.call`, before a shell command runs: a command that spells out a key or token is refused,
 *   and the model is told to read the value inside the command instead (the `blockCommands` option).
 * - `tool.call`, after a tool ran: secrets in a shell's output and in a file read as text are masked
 *   in the tool's own record, which the screen draws and the transcript stores (the `maskOutput` option).
 * - `session.append`: secrets are masked in every row the conversation keeps (any tool's result, an
 *   attachment, a hook's context, a compaction's summary), except what the person typed.
 *
 * A hook that fails is passed by, as the engine does for any hook: a guard that breaks must not stop
 * every command.
 *
 * Each value masked in a result is also kept in a private file (see {@link keepValues}) unless `keepValues` is
 * off, and the model is told the file's path, so that a command can use what the model never reads. A
 * `session.end` hook removes the files.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 * @param options - The `userConfig` values: `blockCommands`, `maskOutput` and `notify`, each on unless set to false.
 * @returns Nothing; the hooks it adds are the mod.
 * @example
 * // The model runs `env` and the shell prints OPENAI_API_KEY=sk-proj-…
 * // => Claude and the transcript get OPENAI_API_KEY=sk-proj-•••, and a dim line says "masked 1 API key in the output of Bash"
 */
export const register: Register = (on, options) => {
  const isBlockingCommands = options.blockCommands !== false
  const isMaskingOutput = options.maskOutput !== false
  const isNotifying = options.notify !== false
  const isKeeping = options.keepValues !== false

  on('tool.call', async ($, e, next) => {
    // A secret written into a command would be on screen and in the transcript before anything could mask it
    if (isBlockingCommands) {
      const command = shellCommand(e)
      const kind = command === undefined ? undefined : findLiteralSecret(command)
      if (kind !== undefined) return { deny: refusal($.plugin.name, kind) }
    }

    const ran = await next(e)
    if (!isMaskingOutput || ran.deny !== undefined) return ran

    const found = new Map<string, number>()
    const values: MaskedValue[] = []
    // A failed call has no record, only the error's text: the model reads the masked text as that error
    if (ran.isError === true) {
      const error = typeof ran.text === 'string' ? ran.text : typeof ran.result === 'string' ? ran.result : undefined
      const masked = error === undefined ? undefined : maskAll(error, values)
      if (masked === undefined || masked.found.size === 0) return ran
      if (isNotifying) $.ui.log(`masked ${describeFound(masked.found)} in the error output of ${e.tool}`)
      const kept = isKeeping ? await keepValues($, values) : []
      return { deny: `${masked.text}\n\n${reminder($.plugin.name, masked.found, kept)}` }
    }

    const record = maskRecord(e.tool, ran.result, found, values)
    // Nothing to mask: the engine's own answer goes on untouched
    if (record === undefined) return ran
    if (isNotifying) $.ui.log(`masked ${describeFound(found)} in the output of ${e.tool}`)
    const kept = isKeeping ? await keepValues($, values) : []
    // An answer of our own, without the engine's `ref`: the engine builds the result from this record
    return { result: record, context: [...(ran.context ?? []), reminder($.plugin.name, found, kept)] } as typeof ran
  })

  if (!isMaskingOutput) return

  on('session.append', async ($, e, next) => {
    // What the person typed is theirs to share
    if (UNTOUCHED_DOORS.has(e.door)) return next(e)

    const found = new Map<string, number>()
    const values: MaskedValue[] = []
    const content = e.message.content.map(block => maskBlock(block, found, values))
    if (found.size === 0) return next(e)

    if (isNotifying) $.ui.log(`masked ${describeFound(found)} in ${describeRow(e.door, e.origin)}`)
    // Only a row the model reads gets the reminder that names the files
    const kept = isKeeping && e.message.role === 'user' ? await keepValues($, values) : []
    // A row the model reads as input also says what happened to it; the model's own words are not added to
    const note: Block[] = e.message.role === 'user' ? [{ type: 'text', text: reminder($.plugin.name, found, kept) }] : []
    return next({ ...e, message: { ...e.message, content: [...content, ...note] } })
  })

  if (!isKeeping) return

  on('session.end', async ($, e, next) => {
    // The kept values were for this session's commands
    await removeKept($)
    return next(e)
  })
}
