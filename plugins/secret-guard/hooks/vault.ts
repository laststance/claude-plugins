import { KEPT_RUN_TIMEOUT_MS, MASK, MAX_KEPT_CHARS, MAX_SCANNED_CHARS, MIN_REMASKED_CHARS } from './constants'

/** The part of the engine this file uses: running a program, with no shell in between. */
export type Engine = {
  process: {
    run(argv: string[], options?: Record<string, unknown>): Promise<{ exitCode: number; stdout: string }>
  }
}

/**
 * How a value reaches the program that writes it: in its environment, or on its standard input (an
 * option that engines name `stdin` or `input`). Never in its arguments, which every account on the
 * machine can list.
 */
type Channel = 'env' | 'stdin' | 'input'

/** This session's folder of kept values, and the channel a value is written through. */
type Folder = { path: string; channel: Channel }

/** A text that is no secret, sent through a channel to learn whether this engine has it. */
const PROBE = 'secret-guard-probe'

/** Prints the variable a value travels in: what comes back tells whether the engine passed it on. */
const ECHO_VARIABLE = 'printf %s "$SG_KEPT_VALUE"'

/** Prints standard input, unless it is the person's terminal. */
const ECHO_INPUT = '[ -t 0 ] || /bin/cat'

/** Writes the variable to the file named by the first argument, for this account alone; fails on an empty file. */
const WRITE_VARIABLE = 'umask 077; printf %s "$SG_KEPT_VALUE" > "$1" && [ -s "$1" ]'

/** Writes standard input to the file named by the first argument, for this account alone; fails on an empty file. */
const WRITE_INPUT = 'umask 077; [ -t 0 ] || /bin/cat > "$1"; [ -s "$1" ]'

/** Removes this account's folders that a killed session left a week ago, then makes one only this account can open. */
const MAKE_FOLDER =
  'umask 077; root="${TMPDIR:-/tmp}"; root="${root%/}"; find "$root" -maxdepth 1 -type d -name "secret-guard-*" -user "$(id -u)" -mtime +7 -exec rm -rf {} + 2>/dev/null; mktemp -d "$root/secret-guard-XXXXXX"'

/** What a folder made by {@link MAKE_FOLDER} is called: nothing else is written into, or removed. */
const FOLDER_PATH = /^\/[^'\n]*\/secret-guard-[A-Za-z0-9]+$/

/** The folder, made the first time a value is kept; it resolves to undefined when this machine cannot keep values. */
let opening: Promise<Folder | undefined> | undefined

/** Each kept value and the file it is in, or will be in. */
const keeping = new Map<string, Promise<string | undefined>>()

/** How many files were started: the next file's name. */
let filesMade = 0

/** The values kept in this process that are long enough to be masked by their own text. */
const remasked = new Set<string>()

/**
 * Runs a program and gives what it printed.
 *
 * Called by every step of keeping a value, so that one that fails or is refused keeps nothing and
 * breaks nothing.
 *
 * @param $ - The engine.
 * @param argv - The program and its arguments. A secret never goes here.
 * @param given - What the program gets beside its arguments: an environment, or its standard input.
 * @returns What it printed; undefined when it failed, timed out or could not be started.
 */
async function run($: Engine, argv: string[], given: Record<string, unknown> = {}): Promise<string | undefined> {
  try {
    const { exitCode, stdout } = await $.process.run(argv, { ...given, timeoutMs: KEPT_RUN_TIMEOUT_MS })
    return exitCode === 0 ? stdout : undefined
  } catch {
    return undefined
  }
}

/**
 * Finds a way to hand a value to a program without writing it into the program's arguments.
 *
 * Why it exists: which options `process.run` takes is the engine's business, so each is tried with a
 * text that is no secret. Called once, by {@link openFolder}.
 *
 * @param $ - The engine.
 * @returns The first channel that carried the text; undefined when none did.
 */
async function findChannel($: Engine): Promise<Channel | undefined> {
  // The environment first: a program that only reads it cannot wait on anything
  if ((await run($, ['/bin/sh', '-c', ECHO_VARIABLE], { env: { SG_KEPT_VALUE: PROBE } })) === PROBE) return 'env'
  for (const channel of ['stdin', 'input'] as const) {
    if ((await run($, ['/bin/sh', '-c', ECHO_INPUT], { [channel]: PROBE })) === PROBE) return channel
  }
  return undefined
}

/**
 * Makes this session's folder of kept values.
 *
 * Called once, by {@link keepValue}, when the first value is kept.
 *
 * @param $ - The engine.
 * @returns The folder and the channel to write through; undefined without `/bin/sh` or a channel.
 */
async function openFolder($: Engine): Promise<Folder | undefined> {
  const channel = await findChannel($)
  if (channel === undefined) return undefined
  const path = (await run($, ['/bin/sh', '-c', MAKE_FOLDER]))?.trim()
  return path !== undefined && FOLDER_PATH.test(path) ? { path, channel } : undefined
}

/**
 * Writes one value to a new file of the folder.
 *
 * @param $ - The engine.
 * @param value - The text that `•••` stands for.
 * @param name - The file's name in the folder.
 * @returns The file's path; undefined when nothing was written.
 */
async function write($: Engine, value: string, name: number): Promise<string | undefined> {
  opening ??= openFolder($)
  const folder = await opening
  if (folder === undefined) return undefined
  const path = `${folder.path}/${name}`
  const given = folder.channel === 'env' ? { env: { SG_KEPT_VALUE: value } } : { [folder.channel]: value }
  const script = folder.channel === 'env' ? WRITE_VARIABLE : WRITE_INPUT
  return (await run($, ['/bin/sh', '-c', script, 'sh', path], given)) === undefined ? undefined : path
}

/**
 * Keeps a masked value in a file that only this account can read, so that a command can use it.
 *
 * Called by the hooks of `register.ts` for each value they masked in a result.
 *
 * @param $ - The engine.
 * @param value - The text that `•••` stands for.
 * @returns The file's path; undefined when the value could not be kept.
 *
 * @example
 * await keepValue($, 'a1b2c3d4…') // '/tmp/secret-guard-x7Qk2a/1'
 */
export async function keepValue($: Engine, value: string): Promise<string | undefined> {
  if (value.length > MAX_KEPT_CHARS) return undefined
  // One file for one value: the same result is often stored in more than one row
  const known = keeping.get(value)
  if (known !== undefined) return known
  filesMade += 1
  const kept = write($, value, filesMade)
  keeping.set(value, kept)
  const path = await kept
  if (path === undefined) keeping.delete(value)
  else if (value.length >= MIN_REMASKED_CHARS) remasked.add(value)
  return path
}

/**
 * Masks the values kept in this process wherever a text spells them out.
 *
 * Why it exists: a kept value that a command prints (`cat` of its file) has no prefix and no name beside
 * it, so no shape recognizes it. Called by `register.ts` on every text after the shapes were masked.
 *
 * @param text - A text that was already masked by shape.
 * @returns The text with each kept value replaced by `•••`, and how many were replaced.
 *
 * @example
 * maskKeptValues('a1b2c3d4…') // { text: '•••', count: 1 }, once that value was kept
 */
export function maskKeptValues(text: string): { text: string; count: number } {
  if (remasked.size === 0 || text.length > MAX_SCANNED_CHARS) return { text, count: 0 }
  let shown = text
  let count = 0
  for (const value of remasked) {
    const parts = shown.split(value)
    if (parts.length === 1) continue
    count += parts.length - 1
    shown = parts.join(MASK)
  }
  return { text: shown, count }
}

/**
 * Removes this session's folder of kept values.
 *
 * Called by the `session.end` hook of `register.ts`. The values stay masked by their own text.
 *
 * @param $ - The engine.
 */
export async function removeKept($: Engine): Promise<void> {
  const folder = await opening
  opening = undefined
  keeping.clear()
  if (folder !== undefined) await run($, ['/bin/rm', '-rf', folder.path])
}
