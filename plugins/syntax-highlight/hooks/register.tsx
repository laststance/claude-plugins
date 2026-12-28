import type { EngineInterface, Register, RenderElement, SessionMessage } from 'claude-code'

import { hasColour, planOutput, type OutputPlan } from '../outputs.mjs'

/** One styled stretch of a line, as tokenize.mjs prints it. */
type Run = { t: string; fg: string | null; b: boolean; i: boolean; u: boolean }
/** What tokenize.mjs prints: the lines of the text, and whose theme coloured them. */
type Result = { lines: Run[][]; editor: string; theme: string }
/** A Bash call's Output block to colour: the part within the colouring cap, its command and call, and its plan. */
type OutputPayload = { output: string; command: string; id: string; plan: OutputPlan }
/** What tokenize.mjs is asked to colour: a Bash command, a snippet in a language, or a command's Output block. */
type Payload = { command: string } | { code: string; language: string } | OutputPayload
/**
 * A payload's colours while cached: the lines; still being made; failed, or an Output block with nothing coloured (both
 * left for Claude Code to draw).
 */
type Colours = Result | 'pending' | 'failed' | 'plain'
/**
 * Why one run of the colouring worker came to nothing. `message` is for the debug log; `reason` is a fixed short phrase for
 * the toast (a worker's stderr can hold a private path, and a toast reaches remote hosts). `kind` says what to do:
 * `cannot-start` (`node` missing, or not runnable: the same on every run), `deterministic` (output the engine cut or of
 * another shape: the same for this payload on every run, and no sign that the worker is unwell) or `transient` (a timeout,
 * a kill, a crash, a start that failed for want of a process or descriptor).
 */
type WorkerFailure = { message: string; reason: string; kind: 'cannot-start' | 'deterministic' | 'transient' | 'skipped' }
/** What one run of the colouring worker came to: its colours, or why it failed. */
type WorkerRun = { result: Result } | { failure: WorkerFailure }
type Options = { editor: string; theme: string; strength: number; codeStrength: number; outputStrength: number; collapsedLines: number }
/** The fields of a Bash result this mod reads; the rest it leaves to Claude Code. */
type BashOutput = {
  stdout?: unknown
  stderr?: unknown
  interrupted?: unknown
  isImage?: unknown
  backgroundTaskId?: unknown
  returnCodeInterpretation?: unknown
  bashEditDiff?: unknown
  viewedImagePaths?: unknown
}
/**
 * What of a Bash result this mod draws: the stdout it colours, and the rows Claude Code has of its own under it (the
 * stderr as it is drawn, and whether there are rows whose height this mod cannot count: an edit diff, images).
 */
type Colourable = { stdout: string; stderr: string; hasUncountedRows: boolean; hasSiblings: boolean }

const SHOW_CODE = 'mcp__syntax-highlight__show_code'
const DIM_TO = '#999999'
const MAX_CACHED = 200
// Calls kept track of: each call's command, whether its result waits for it, and whether its rows were coloured once.
// A short string or a flag each, so far more than MAX_CACHED: a call forgotten while its rows are still drawn would be
// coloured again on every redraw, without end, once more rows are drawn than this keeps
const MAX_CALLS = 20_000
// At most this many colouring workers run at once: a resumed session draws many rows together, and each worker is a
// node process that loads the grammars
const MAX_WORKERS = 4
// How long a colouring worker may run before the engine kills it (and `$.process.run` rejects)
const WORKER_TIMEOUT_MS = 8000
// A worker that failed for a reason that may pass (a timeout on a busy machine, a kill, a crash) waits this long, then
// its payload is tried once more. A program that cannot start is not: it cannot start again
const WORKER_RETRY_DELAY_MS = 1000
// This many payloads in a row whose worker failed even after its retry, with no worker succeeding between them, are a
// lasting failure and the user is told once. One killed worker is not; while the failures last, no payload is retried
const LASTING_FAILURES = 3
// How long the notice that the worker cannot run stays on screen
const WORKER_NOTICE_MS = 12_000
// The errors with which the engine fails to start `node` that no retry changes: not found, not permitted, not executable, a
// path that is no folder, a link loop, a name too long
const CANNOT_START_CODES = new Set(['ENOENT', 'EACCES', 'ENOEXEC', 'ENOTDIR', 'EPERM', 'ELOOP', 'EISDIR', 'ENAMETOOLONG', 'E2BIG'])
// The errors that may pass: no process, descriptor or memory free for the moment. Any other code is not shown to the user:
// a toast can reach a remote host, and an error text is not the mod's to forward
const BUSY_START_CODES = new Set(['EAGAIN', 'EMFILE', 'ENFILE', 'ENOMEM', 'EBUSY'])
// The nodes an Output block's rows may take in one drawn tree. The engine refuses a tree past 20,000 (index.d.ts,
// ClientElements), and the rest of this one (the ⎿, the fold, the sibling rows) takes a few more. An expanded block
// past it (some 5,000 short lines, or fewer with many colours each) is drawn by Claude Code
const MAX_DRAWN_NODES = 15_000
// The characters of text an Output block's rows may show in one drawn tree. The engine draws the first 100,000 and cuts
// the rest with no mark, and the rest of the tree (the ⎿, the fold) shows a few more. An expanded block past it (with
// BASH_MAX_OUTPUT_LENGTH raised) is drawn by Claude Code, whole
const MAX_DRAWN_CHARACTERS = 95_000
// The rows Claude Code keeps on the main screen below the transcript: the prompt box, its hints and the status line
const PROMPT_ROWS = 8
// characters a drawn Text refuses: the C0 controls but tab, newline and carriage return, DEL and C1 (an ANSI colour's
// ESC). A tree holding one is refused whole
const REFUSED_IN_TEXT = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/
// An Output block is coloured up to this many lines or characters; the rest is drawn as it is
const MAX_OUTPUT_LINES = 2000
const MAX_OUTPUT_CHARS = 200_000
// How long a finished Bash call waits for its Output block to be coloured, so the block is ready when first drawn
const OUTPUT_WAIT_MS = 1500
// How long a Command row or a show_code panel waits for its colours before Claude Code draws it. While a ToolUse hook has
// not answered, Claude Code paints nothing of the row's new state, so colours back within the wait are the row's first
// drawing; the call itself runs meanwhile
const ROW_WAIT_MS = 1500
// How many of a resumed conversation's newest rows are read at session start to find the Bash calls to colour: a call
// takes two rows (its tool_use and its tool_result), and the blocks drawn last are the ones a person looks at
const WARM_ROWS = 200
// How many of those calls (the newest) have their command and Output block coloured at session start
const WARM_CALLS = 12
// Claude Code's own fold of a collapsed result: rows shown, and the columns its indent takes from the width
const FOLD_ROWS = 3
const FOLD_INDENT = 10
// What Claude Code draws in front of a result's first row: two spaces, `⎿`, a space and a no-break space (seen on 2.1.351,
// in its own Bash and MCP rows). The mod draws the same characters, so a text capture of its row equals Claude Code's
const RESULT_MARKER = '  ⎿ \u00a0'
// What a Command row draws around each command line's runs (the line's Text, and at most a `(` and a `)` Text with their
// texts), and the cells `⏺ Bash` takes before the column of lines: every line, and every row a long one wraps into,
// starts after them
const COMMAND_LINE_NODES = 5
const COMMAND_INDENT = 6
// What the rest of a grouped row takes in its tree beside its command and output rows: its boxes, the dot, `Bash`, the
// brackets, the ⎿ and both fold hints, as nodes and as characters
const ROW_FRAME_NODES = 18
const ROW_FRAME_CHARACTERS = 120
// A redraw asked for a grouped row (its group folded or unfolded, or was learned after the row was drawn) waits this
// long, so the group events of one drawing pass ask for one redraw between them
const REGROUP_REDRAW_DELAY_MS = 50
// A call asks for at most this many such redraws in one burst: two views of one call that each undid the other's record
// would otherwise redraw without end
const MAX_REGROUP_REDRAWS = 20
// A burst ends once no such redraw has been asked for this long, and every call may ask again: a person folding and
// unfolding a group does so seconds apart, a loop of redraws milliseconds apart
const REGROUP_QUIET_MS = 2000

// the colours of commands and snippets, by their text
const cache = new Map<string, Colours>()
// commands and snippets whose colours are being made, by their text, each with the run making them: kept out of `cache`,
// whose bound could push one out while it waits for a worker, before its row is ever coloured, and every redraw would
// then queue it again. Every ask of the text meanwhile takes that run (see highlight)
const colouring = new Map<string, Promise<void>>()
// command and snippet rows whose colours were made, by call, drawn in colour or kept as first drawn: one whose colours
// were pushed out of `cache` since is drawn by Claude Code rather than coloured again, so redrawing more rows than
// `cache` holds cannot start workers without end
const colouredRows = new Map<string, true>()
// calls whose expanded Output block Claude Code drew first and the main screen cannot redraw whole (see
// isTooTallToRedraw): the block stays as Claude Code drew it while expanded
const keptAsDrawn = new Map<string, true>()
// standalone Command rows and MCP rows Claude Code drew on the main screen because their colours were not back (the wait
// ran out) or before this mod was loaded (a resumed call), by call: once the colours are back, such a row is drawn in colour only if the screen can
// redraw it whole
const drawnPlain = new Map<string, true>()
// standalone Command rows and MCP rows Claude Code drew that the main screen could not redraw whole once their colours were
// back (see isCommandTooTallToRedraw and isMcpRowTooTallToRedraw), by call: each stays as Claude Code drew it there for good
const rowsKeptAsDrawn = new Map<string, true>()
// MCP calls whose row was asked for while `props.output` was still undefined (the call ran), by call: the result that comes
// later waits for its colours, as a Command row does, because Claude Code paints nothing of the row's new state until the
// hook answers. A row first asked with its result (a resumed session) was painted before the mod could answer, and is not
// waited for
const askedBeforeResult = new Map<string, true>()
// calls read from a resumed conversation at session start: Claude Code drew their rows before this mod was loaded (ADR 0004),
// so colours that are ready when a drawing first asks for one still come after a drawing the screen may not be able to redo
const resumedCalls = new Map<string, true>()
// the first drawing of a resumed call's block (by call) that was measured on the main screen, and of its grouped row (by `row:` and
// call; those are drawn on the main screen only), is the one the resume rule decides on: a block that fitted and was coloured is not taken back when the terminal
// shrinks later, and one first drawn folded had no tall expanded drawing before it, so expanding it later is no redraw of one
const resumedDecided = new Map<string, true>()
// the colours of Output blocks, per call and plan, each with the text it was made from: a lookup for any other text
// misses (another mod can rewrite a call's record after the tool.call hook coloured it, as secret-guard masks secrets),
// and the key stays short. Two versions are kept, so two drawings of one call's text (the record before and after a
// rewrite, two surfaces) do not push each other out and start workers in turn
const outputColours = new Map<string, Array<{ source: string; colours: Colours }>>()
// Output blocks whose colours are being made, by call, plan and exact text, each with the run making them: kept out of
// `outputColours`, whose bound could push out a version still waiting for its worker, and a redraw would then colour it
// again
const colouringOutputs = new Map<string, Promise<void>>()
const pendingKey = (payload: OutputPayload) => `${outputKey(payload)}\u0000${payload.output}`
// Output blocks whose colours were made and then pushed out of a full outputColours: Claude Code draws them as they
// are, as colouring one again would push out another, and with more blocks drawn than it holds every redraw would start
// workers without end
const pushedOut = new Map<string, true>()
// each call's command, which plans its Output block
const commands = new Map<string, string>()
// outputPayload's answers, per call and command, each with the capped text it was planned from, so a redraw does not
// plan the same block again
const payloads = new Map<string, { head: string; payload: OutputPayload | null }>()
// calls whose Output block was drawn before their command was known (a resumed session draws results first)
const waitingForCommand = new Map<string, true>()
// Bash calls and MCP calls drawn as rows of a group on the terminal's main screen, by call: true when Claude Code drew the
// group collapsed and this mod unfolded it (the row folds its command and output), false when Claude Code expanded it
// (ctrl+o, verbose). A grouped row draws its result itself; no ToolResult is drawn for it
const grouped = new Map<string, boolean>()
// expanded Bash rows with a result that were answered before any group named them: a group that names one later asks
// for a redraw, so the row gains its output (verbose mode draws a resumed group's rows before the group)
const drawnBare = new Map<string, true>()
// how many redraws each call has asked for as a grouped row in the current burst, against MAX_REGROUP_REDRAWS
const regroupRedraws = new Map<string, number>()
// every such request made, counted or refused: each one waits REGROUP_QUIET_MS and, when none came after it, ends the burst
let regroupAsks = 0
// whether a redraw for grouped rows is already waiting out its delay
let isRegroupRedrawAsked = false
// grouped rows first drawn before their colours were back and too tall for the main screen to redraw, by call and
// fold state: such a row keeps its plain styling in that state (its text is still read from each drawing's record)
const keptPlain = new Map<string, true>()
// payloads in a row whose worker failed even after its retry, since a worker last succeeded (see LASTING_FAILURES)
let workerFailuresInARow = 0
// whether the user was told that the worker cannot run: once a session is enough
let isWorkerNoticeShown = false
let options: Options = { editor: 'auto', theme: '', strength: 0.55, codeStrength: 1, outputStrength: 0.75, collapsedLines: 3 }

/**
 * A theme colour as its red, green and blue channels, or null when it is not a hex colour.
 *
 * Themes write colours as `#RRGGBB`, and also as `#RGB` and `#RGBA` (vesper, laserwave, synthwave-84) or `#RRGGBBAA`
 * (light-plus): the short forms are widened and an alpha is dropped, as a terminal draws text opaque. Called by
 * {@link soften}.
 *
 * @param hex - The colour as the theme wrote it.
 * @returns `[r, g, b]` from 0 to 255, or null for anything else
 * @example
 * channels('#fff') // => [255, 255, 255]
 * channels('#000000ff') // => [0, 0, 0]
 */
const channels = (hex: string) => {
  const digits = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex)?.[1]
  if (digits === undefined) return null
  // #RGB and #RGBA repeat each digit; the alpha, last, is dropped either way
  const full = digits.length <= 4 ? [...digits].map(d => d + d).join('') : digits
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16))
}

// pulls a theme colour toward grey: strength 1 keeps it, 0 makes it grey
const soften = (hex: string, strength: number) => {
  const colour = channels(hex)
  // a colour that is not hex is drawn as the theme wrote it
  if (strength >= 1 || colour === null) return hex
  const grey = channels(DIM_TO) ?? [0, 0, 0]
  const mixed = colour.map((c, n) => {
    const g = grey[n] ?? 0
    return Math.round(g + (c - g) * strength)
  })
  return `#${mixed.map(c => c.toString(16).padStart(2, '0')).join('')}`
}

// a command's or a snippet's colours are found by its text
const keyOf = (payload: Exclude<Payload, OutputPayload>) => ('code' in payload ? `code:${payload.language}:${payload.code}` : `cmd:${payload.command}`)

// an Output block's colours are kept per call and plan: a command learned later (a resumed session) plans it differently
const outputKey = (payload: OutputPayload) => `${payload.id}:${payload.plan.language ?? ''}:${payload.plan.shapes.join(',')}`

/**
 * Keeps a bounded map from growing past `max` entries ({@link MAX_CACHED} unless given), oldest out first.
 *
 * @param onPushOut - Told the key of an entry pushed out to make room.
 */
const remember = <V,>(map: Map<string, V>, key: string, value: V, max = MAX_CACHED, onPushOut?: (key: string) => void) => {
  map.set(key, value)
  if (map.size <= max) return
  const oldest = map.keys().next().value as string
  map.delete(oldest)
  onPushOut?.(oldest)
}

/**
 * The colours cached for a payload: a command's or a snippet's by its text, an Output block's only when they were made
 * from the same text, and `'plain'` for an Output block whose colours were pushed out of the cache.
 *
 * Called by every hook before it colours or draws.
 *
 * @param payload - What was asked to be coloured.
 * @returns the cached colours, or undefined when none were made for this text
 * @example
 * coloursOf({ command: 'ls -la' }) // => { lines: [[{ t: 'ls', fg: '#8cb6ff', ... }, ...]], editor: 'vscode', theme: '...' }
 */
const coloursOf = (payload: Payload): Colours | undefined => {
  if (!('output' in payload)) {
    const key = keyOf(payload)
    return colouring.has(key) ? 'pending' : cache.get(key)
  }
  // a version waiting for its worker is answered first, whatever the bounded cache kept
  if (colouringOutputs.has(pendingKey(payload))) return 'pending'
  const key = outputKey(payload)
  const kept = outputColours.get(key)
  // colours of the same call and plan made from other text (the record before another mod rewrote it) are no answer
  if (kept !== undefined) return kept.find(version => version.source === payload.output)?.colours
  // coloured once and pushed out since: Claude Code draws it, so redrawing many blocks cannot start workers forever
  return pushedOut.has(key) ? 'plain' : undefined
}

/**
 * Caches a payload's colours where {@link coloursOf} finds them, or notes the run making them while it lasts. Called by
 * {@link highlight} as a run starts and by {@link makeColours} as it ends.
 *
 * @param colours - The colours made, or the run still making them, which every later ask of the payload takes.
 * @example
 * keepColours({ command: 'ls -la' }, makeColours($, { command: 'ls -la' })) // coloursOf({ command: 'ls -la' }) => 'pending'
 * keepColours({ command: 'ls -la' }, 'failed') // coloursOf({ command: 'ls -la' }) => 'failed'
 */
const keepColours = (payload: Payload, colours: Exclude<Colours, 'pending'> | Promise<void>) => {
  if ('output' in payload) {
    // a version waiting for its worker stays apart; only made colours take one of the two places per call and plan
    if (colours instanceof Promise) {
      colouringOutputs.set(pendingKey(payload), colours)
      return
    }
    colouringOutputs.delete(pendingKey(payload))
    const key = outputKey(payload)
    // this text's version replaces its older self; of the other versions, the newest stays
    const others = (outputColours.get(key) ?? []).filter(version => version.source !== payload.output)
    remember(outputColours, key, [...others.slice(-1), { source: payload.output, colours }], MAX_CACHED, pushed => remember(pushedOut, pushed, true, MAX_CALLS))
  } else {
    const key = keyOf(payload)
    // a command waiting for its colours stays apart until they are made; then they join the bounded cache
    if (colours instanceof Promise) colouring.set(key, colours)
    else {
      colouring.delete(key)
      remember(cache, key, colours)
    }
  }
}

/**
 * Whether JSON the worker printed is the colouring of the text it was asked for: one line of runs for each line of the text,
 * each run an object with a string `t`, and the runs of a line together giving the line back.
 *
 * Called by {@link runWorker} on what it parsed, so a line that is `null`, a run with no text, or too few lines (a command
 * drawn as nothing) never reaches the code that reads them (`isColoured`, the row drawing), which would throw past the
 * failure handling and leave the payload pending, or hide the text.
 *
 * @param printed - What `JSON.parse` returned.
 * @param text - What the worker was asked to colour.
 * @returns true when `printed` is that text's colouring
 * @example
 * isResultFor({ lines: [[{ t: 'ls', fg: '#fff' }]] }, 'ls') // => true
 * isResultFor({ lines: [null] }, 'ls') // => false
 * isResultFor({ lines: [] }, 'ls') // => false
 */
const isResultFor = (printed: unknown, text: string): printed is Result => {
  if (typeof printed !== 'object' || printed === null || !('lines' in printed) || !Array.isArray(printed.lines)) return false
  const wanted = text.split('\n')

  return (
    printed.lines.length === wanted.length &&
    printed.lines.every(
      (runs, n) => Array.isArray(runs) && runs.every(run => typeof run === 'object' && run !== null && typeof run.t === 'string') && runs.map(run => run.t).join('') === wanted[n],
    )
  )
}

// whether any run of a result has a colour or a style
const isColoured = (result: Result) => result.lines.some(runs => runs.some(r => r.fg !== null || r.b || r.i || r.u))

let workersRunning = 0
// highlights waiting for a worker slot, the newest first: in a resumed session the rows drawn last are the ones the
// screen can still redraw, and a call that just returned is waiting for its colours
const workersWaiting: Array<() => void> = []

/** Takes a worker slot, waiting while {@link MAX_WORKERS} are taken. Called by {@link highlight}. */
const startWork = (): Promise<void> => {
  if (workersRunning < MAX_WORKERS) {
    workersRunning++
    return Promise.resolve()
  }
  return new Promise(go => workersWaiting.push(go))
}

/** Gives a worker slot back: to the newest highlight waiting for one, else to the pool. Called by {@link highlight}. */
const endWork = () => {
  const next = workersWaiting.pop()
  if (next !== undefined) next()
  else workersRunning--
}

/**
 * Runs the colouring worker (tokenize.mjs) once for a payload and says what came of it.
 *
 * Holds one of the {@link MAX_WORKERS} slots only while the process runs, so the wait before a retry takes none. Called
 * by {@link highlight}, once for each attempt.
 *
 * @param $ - The engine interface, for `$.process.run`.
 * @param payload - What to colour.
 * @param shouldStart - Asked once a slot is taken, just before the process starts: a retry that waited for a slot while
 *   other payloads brought the failures to lasting says no, and nothing is started.
 * @returns
 * - `{ result }`: the worker's colours
 * - `{ failure: { message, reason, kind } }`: the program could not start (`kind: 'cannot-start'` for a missing or unusable
 *   `node`, else `transient`), the worker overran {@link WORKER_TIMEOUT_MS} (the engine kills it and rejects), exited
 *   non-zero or printed text that is not JSON (`transient`), or printed more than the engine hands back or JSON of the
 *   wrong shape (`deterministic`: the same input prints the same again). A child ended by a signal reads as exit code 1
 * - `{ failure: { kind: 'skipped' } }`: `shouldStart` said no, and nothing was started
 * @example
 * await runWorker($, { command: 'ls -la' }) // => { result: { lines: [[{ t: 'ls', ... }]], editor: 'vscode', theme: '...' } }
 * // with no node on the PATH
 * await runWorker($, { command: 'ls -la' }) // => { failure: { message: '... failed to start: ENOENT: ...', reason: 'ENOENT', kind: 'cannot-start' } }
 */
const runWorker = async ($: EngineInterface, payload: Payload, shouldStart: () => boolean = () => true): Promise<WorkerRun> => {
  await startWork()

  try {
    // checked here, after the wait for a slot: failures may have become lasting while this run queued
    if (!shouldStart()) return { failure: { message: 'not started: the failures became lasting while it waited', reason: 'skipped', kind: 'skipped' } }
    // the worker plans an Output block itself; the call id and the hook's plan are only for the cache
    const { id: _id, plan: _plan, ...asked } = payload as Payload & { id?: string; plan?: OutputPlan }
    let done
    try {
      // in the mod's own folder: the session's, where the engine runs it by default, may be gone (a removed worktree), and
      // the spawn would then fail as if node were missing
      done = await $.process.run(['node', `${$.plugin.root}/tokenize.mjs`], {
        cwd: $.plugin.root,
        stdin: JSON.stringify({ ...asked, editor: options.editor, theme: options.theme }),
        timeoutMs: WORKER_TIMEOUT_MS,
      })
    } catch (error) {
      // the engine rejects when the program cannot start ("failed to start: ENOENT ...") and when it overruns the limit
      // ("aborted: still running after 8000ms")
      const failed = String(error)
      const code = /failed to start: (E[A-Z0-9]+)/.exec(failed)?.[1]
      if (code !== undefined && CANNOT_START_CODES.has(code)) return { failure: { message: failed, reason: code, kind: 'cannot-start' } }
      // the reason is one of a fixed few, never text taken from the error
      const reason = /still running after/.test(failed) ? 'timed out' : code !== undefined && BUSY_START_CODES.has(code) ? `could not start, ${code}` : code !== undefined ? 'could not start' : 'failed'
      return { failure: { message: failed, reason, kind: 'transient' } }
    }
    if (done.exitCode !== 0) return { failure: { message: `Error: ${done.stderr.slice(0, 300) || `the worker exited with ${done.exitCode}`}`, reason: `exit code ${done.exitCode}`, kind: 'transient' } }
    // stdout the engine cut at its limit (a dense block can print more than 4 MiB of JSON) is cut the same way on every run
    if (done.isStdoutTruncated) return { failure: { message: 'the worker printed more than the engine hands back', reason: 'output too large', kind: 'deterministic' } }
    let printed: unknown
    try {
      printed = JSON.parse(done.stdout)
    } catch (error) {
      return { failure: { message: String(error), reason: 'unexpected output', kind: 'transient' } }
    }
    // JSON of another shape would throw in the caller, past the failure handling, and leave the payload pending for good
    if (!isResultFor(printed, 'output' in asked ? asked.output : 'code' in asked ? asked.code : asked.command)) return { failure: { message: 'the worker printed JSON that is not the coloured lines of its text', reason: 'unexpected output', kind: 'deterministic' } }
    return { result: printed }
  } finally {
    endWork()
  }
}

/**
 * The text of the notice that tells the user the worker cannot run.
 *
 * The toast already carries the plugin's name, and on a terminal that prints into its scrollback it is one line on the
 * notification bar, cut at the screen's width: what happened and what to do come first. Called by
 * {@link noteWorkerFailure} when the failure is lasting.
 *
 * @param failure - The failure that settled it: a program that cannot start, or the last of several in a row.
 * @returns one short line to show in a toast, with a fixed reason and nothing the worker printed
 * @example
 * workerNotice({ message: 'HooksError: ... failed to start: ENOENT: Executable not found in $PATH: "node"', reason: 'ENOENT', kind: 'cannot-start' })
 * // => 'cannot start node (ENOENT), so commands and their output stay uncoloured. Put node on your PATH, then restart Claude Code.'
 */
const workerNotice = (failure: WorkerFailure) => {
  if (failure.kind === 'cannot-start') return `cannot start node (${failure.reason}), so commands and their output stay uncoloured. Put node on your PATH, then restart Claude Code.`
  return `the colouring worker failed ${workerFailuresInARow} times in a row (${failure.reason}), so commands and their output may stay uncoloured.`
}

/**
 * Counts a payload whose worker failed even after its retry, and tells the user once when the failure is lasting.
 *
 * `highlight` writes a failure to the debug log only, so with no `node` on the PATH every row stayed uncoloured and
 * nothing on screen said why. A program that cannot start is a lasting failure at once. A transient failure is one only
 * when {@link LASTING_FAILURES} payloads in a row failed, so a single killed worker raises no notice. A deterministic one
 * (output the engine cut) belongs to its payload and says nothing about the worker, so it counts for nothing. Called by
 * {@link highlight}.
 *
 * @param $ - The engine interface, for `$.ui.toast`.
 * @param failure - The failure of the payload's last attempt.
 */
const noteWorkerFailure = ($: EngineInterface, failure: WorkerFailure) => {
  if (failure.kind === 'deterministic') return
  workerFailuresInARow++
  // one notice a session; a failure that may be a one-off stays quiet until it repeats
  if (isWorkerNoticeShown || (failure.kind === 'transient' && workerFailuresInARow < LASTING_FAILURES)) return
  isWorkerNoticeShown = true
  $.ui.toast(workerNotice(failure), { timeoutMs: WORKER_NOTICE_MS })
}

/**
 * Makes a payload's colours in the node worker (tokenize.mjs) and caches the lines, then redraws.
 *
 * A worker that failed for a reason that may pass (a timeout, a kill, a crash) is run once more after
 * {@link WORKER_RETRY_DELAY_MS}; a program that cannot start, or output that is cut or of another shape, is not, and
 * while {@link LASTING_FAILURES} payloads in a row have failed no payload is retried. A failure that stays is cached, so
 * the row stays as Claude Code draws it (and is not retried on every redraw), and so is an Output block the worker leaves
 * uncoloured (a Language with no grammar, `cat notes.zzunknown`). Called by {@link highlight}, which notes the run while
 * it lasts, so the payload stays `pending` across the retry and a redraw in between starts no second worker.
 *
 * @param $ - The engine interface, for `$.process.run`.
 * @param payload - What to colour.
 * @returns once the lines are cached (or the failure is)
 * @example
 * await makeColours($, { command: 'ls -la' })
 * coloursOf({ command: 'ls -la' }) // => { lines: [[{ t: 'ls', fg: '#8cb6ff', ... }, ...]], editor: 'vscode', theme: '...' }
 */
const makeColours = async ($: EngineInterface, payload: Payload) => {
  let run = await runWorker($, payload)
  if ('failure' in run) {
    $.ui.log(`syntax-highlight: ${run.failure.message}`, { to: 'debug' })
    // a failure that may pass is tried once more, after a pause for a busy machine; not one that repeats by nature
    if (run.failure.kind === 'transient' && workerFailuresInARow < LASTING_FAILURES) {
      try {
        await $.clock.sleep(WORKER_RETRY_DELAY_MS)
      } catch {
        // a pause that fails still ends in the retry
      }
      // other payloads may fail while this one waits, for the pause or for a slot: once the failures are lasting, no worker is
      // started for a retry (runWorker asks again after the slot is taken)
      if (workerFailuresInARow < LASTING_FAILURES) {
        const retry = await runWorker($, payload, () => workerFailuresInARow < LASTING_FAILURES)
        // a retry that was not started leaves the first run's failure as it was
        if (!('failure' in retry && retry.failure.kind === 'skipped')) {
          run = retry
          if ('failure' in run) $.ui.log(`syntax-highlight: ${run.failure.message} (second attempt)`, { to: 'debug' })
        }
      }
    }
  }
  if ('failure' in run) {
    keepColours(payload, 'failed')
    noteWorkerFailure($, run.failure)
  } else {
    workerFailuresInARow = 0
    // an Output block with nothing coloured is Claude Code's to draw, as a block with nothing to colour is
    keepColours(payload, 'output' in payload && !isColoured(run.result) ? 'plain' : run.result)
  }
  $.ui.invalidate('ui.render')
}

/**
 * Colours a payload in the node worker: starts the run that makes its colours, or hands back the run already making them,
 * so no two asks send one text to two workers.
 *
 * Called when a Bash call starts (its command), when it ends (its Output block), when `show_code` runs, by a render hook
 * that finds nothing cached yet, and by {@link coloursInTime}, which waits for the run.
 *
 * @param $ - The engine interface, for the worker.
 * @param payload - What to colour.
 * @returns the run, which settles once the lines are cached (or the failure is)
 * @example
 * await highlight($, { command: 'ls -la' })
 * coloursOf({ command: 'ls -la' }) // => { lines: [[{ t: 'ls', fg: '#8cb6ff', ... }, ...]], editor: 'vscode', theme: '...' }
 */
const highlight = ($: EngineInterface, payload: Payload): Promise<void> => {
  const underWay = 'output' in payload ? colouringOutputs.get(pendingKey(payload)) : colouring.get(keyOf(payload))
  // a text whose colours are being made goes to no second worker: the ask takes the run under way
  if (underWay !== undefined) return underWay
  const run = makeColours($, payload)
  // noted before the run can end, as it awaits the worker first: every ask from here on finds it
  keepColours(payload, run)
  return run
}

/**
 * A payload's colours for a row about to be drawn, once a run has made them, waiting at most {@link ROW_WAIT_MS}.
 *
 * While a `ToolUse` hook has not answered, Claude Code paints nothing of the row's new state, so colours back within the
 * wait are the row's first drawing. A row answered before them is painted plain first, and the main screen cannot
 * repaint the rows of it that scroll off: a tall Command row kept that plain top above its coloured rest (#57). The call
 * itself is not held: its command runs meanwhile. Called by the `ToolUse` hook for a Bash row with a command, a grouped
 * one too, and for a `show_code` row with code.
 *
 * @param $ - The engine interface, for the worker and the clock.
 * @param payload - What to colour.
 * @returns the colours as {@link coloursOf} has them once the run or the wait ended:
 * - the lines, `failed` or `plain`: at once when they were cached, else once the run ended within the wait
 * - `pending`: the wait ran out or the clock refused it, or no wait was made because the worker keeps failing
 *   ({@link LASTING_FAILURES} payloads in a row)
 * @example
 * await coloursInTime($, { command: 'ls -la' }) // => { lines: [[{ t: 'ls', ... }]], editor: 'vscode', theme: '...' }
 * // with a worker that takes longer than 1.5 s
 * await coloursInTime($, { command: 'ls -la' }) // => 'pending'
 */
const coloursInTime = async ($: EngineInterface, payload: Payload) => {
  const cached = coloursOf(payload)
  // made, failed or left plain: nothing to wait for
  if (cached !== undefined && cached !== 'pending') return cached
  const run = highlight($, payload)
  // while the worker keeps failing, no row is held for colours that are not coming
  if (workerFailuresInARow >= LASTING_FAILURES) return coloursOf(payload)
  // a wait the clock refuses ends at once, as one that ran out does
  const waited = $.clock.sleep(ROW_WAIT_MS).catch(() => undefined)
  await Promise.race([run, waited])
  return coloursOf(payload)
}

/**
 * The stderr Claude Code's Bash renderer draws: without the `<sandbox_violations>` reports Claude Code appends to it
 * and takes out again before drawing (2.1.332), trimmed.
 *
 * Read with indexOf rather than a lazy regex, so an unclosed report in a long stderr stays linear. Called by
 * {@link colourableResult}.
 *
 * @param stderr - A Bash result's stderr.
 * @returns the stderr as drawn; empty when only reports or blank space were in it
 * @example
 * shownStderr('\n<sandbox_violations>\nnetwork denied\n</sandbox_violations>') // => ''
 */
const shownStderr = (stderr: string) => {
  const OPEN = '<sandbox_violations>'
  const CLOSE = '</sandbox_violations>'
  let shown = ''
  let from = 0
  // cut out each report, from its opening tag to the first closing tag after it; an unclosed one stays, as in Claude Code
  for (let open = stderr.indexOf(OPEN); open !== -1; open = stderr.indexOf(OPEN, from)) {
    const close = stderr.indexOf(CLOSE, open + OPEN.length)
    if (close === -1) break
    shown += stderr.slice(from, open)
    from = close + CLOSE.length
  }
  return (shown + stderr.slice(from)).trim()
}

/**
 * The part of a Bash result this mod colours, and whether Claude Code still has sibling rows to draw under it.
 *
 * Sibling rows are what Claude Code's own Bash renderer draws after the stdout: stderr (in practice only its
 * "Shell cwd was reset to …" notice, since a command's own stderr is merged into stdout), an edit diff and viewed
 * images. The `ToolResult` hook draws the coloured stdout and lets Claude Code draw those rows beneath it. A
 * persisted-output note alone is not one, nor a stderr holding only Claude Code's sandbox-violations report: for an
 * emptied stdout with nothing else, Claude Code draws "(No output)". Nor is an exit code's explanation (`diff` exiting
 * 1 for "Files differ"), which Claude Code draws only in place of an empty stdout. Called by the `tool.call` hook (to
 * colour before the first draw) and the `ToolResult` hook.
 *
 * @param output - The tool's result record.
 * @returns the stdout with its trailing blank space cut and the sibling rows (the stderr as drawn, whether an edit diff
 *   or images follow, whether any sibling row exists), or null when Claude Code should draw the whole result (an
 *   interrupt, an image, a background task, no stdout, or a character a drawn Text refuses, as an ANSI colour's ESC)
 * @example
 * colourableResult({ stdout: 'a\nb\n', stderr: '' })
 * // => { stdout: 'a\nb', stderr: '', hasUncountedRows: false, hasSiblings: false }
 * colourableResult({ stdout: 'a', stderr: '\nShell cwd was reset to /x' })
 * // => { stdout: 'a', stderr: 'Shell cwd was reset to /x', hasUncountedRows: false, hasSiblings: true }
 * colourableResult({ stdout: 'a', interrupted: true }) // => null
 */
const colourableResult = (output: unknown): Colourable | null => {
  const out = output as BashOutput | null
  if (out === null || typeof out !== 'object' || typeof out.stdout !== 'string') return null
  if (out.interrupted === true || out.isImage === true || out.backgroundTaskId) return null
  // trimEnd, not a /\s+$/ replace: that retries from every space of a long run inside the text, quadratic in its length
  const stdout = out.stdout.trimEnd()
  // a tree holding a character Text refuses is refused, and with the sibling rows asked for, their drawing would stand
  // alone with the stdout taken out
  if (stdout === '' || REFUSED_IN_TEXT.test(stdout)) return null
  const stderr = typeof out.stderr === 'string' ? shownStderr(out.stderr) : ''
  const hasImages = Array.isArray(out.viewedImagePaths) && out.viewedImagePaths.length > 0
  // an edit diff and images take rows that only Claude Code, which draws them, can count
  const hasUncountedRows = Boolean(out.bashEditDiff) || hasImages
  return { stdout, stderr, hasUncountedRows, hasSiblings: stderr !== '' || hasUncountedRows }
}

/**
 * Splits an Output block into the part that is coloured and the rest, past {@link MAX_OUTPUT_LINES} lines or
 * {@link MAX_OUTPUT_CHARS} characters.
 *
 * @param stdout - The block's text.
 * @returns `head`, the text sent to the worker, and `rest`, the lines drawn as they are
 */
const capOutput = (stdout: string) => {
  const lines = stdout.split('\n')
  let chars = 0
  let n = 0
  // count whole lines until either cap is reached
  while (n < lines.length && n < MAX_OUTPUT_LINES && chars + (lines[n] ?? '').length <= MAX_OUTPUT_CHARS) {
    chars += (lines[n] ?? '').length + 1
    n++
  }
  return { head: lines.slice(0, n).join('\n'), rest: lines.slice(n) }
}

/**
 * The payload that colours a Bash call's Output block, or null when nothing of the block takes a colour.
 *
 * Memoized per call and command in {@link payloads}, for the capped text it was planned from: a redraw of an unchanged
 * result does not plan its block again, while a command learned later (a resumed session) or a record another mod
 * rewrote after the `tool.call` hook saw it (secret-guard masks its secrets) misses the memo and plans afresh. Called
 * by the `tool.call` hook and the `ToolResult` hook.
 *
 * @param id - The call's `tool_use_id`.
 * @param head - The part of the block within the colouring cap, from {@link capOutput}.
 * @returns the payload, or null when nothing takes a colour or not even the first line fits the cap (the worker would
 *   hand back one empty row, a row the command never printed)
 */
const outputPayload = (id: string, head: string): OutputPayload | null => {
  const command = commands.get(id) ?? ''
  const memoKey = `${id}\u0000${command}`
  const memo = payloads.get(memoKey)
  // the record drawn can differ from the one the tool.call hook saw (a mod outside this one rewrote it)
  if (memo !== undefined && memo.head === head) return memo.payload
  const plan = planOutput(command, head)
  // nothing fits the cap, or nothing in it takes a colour: Claude Code draws the block
  const payload = head === '' || !hasColour(head.split('\n'), plan) ? null : { output: head, command, id, plan }
  remember(payloads, memoKey, { head, payload })
  return payload
}

/**
 * Starts the colours of the newest Bash calls of a conversation, from what the transcript stored for them.
 *
 * A resumed session draws its old rows at once, and a row whose colours are not ready is drawn as Claude Code draws it
 * and again when they are. This takes each Bash call's command and result from the conversation instead of waiting for
 * its rows to be drawn: every command is remembered (so a result drawn before its command row is planned at once), and
 * the command and the Output block of the newest {@link WARM_CALLS} calls are coloured from the text a drawing will
 * carry. It does not hold anything back: on Claude Code 2.1.335 the first drawing of a resumed transcript is made before
 * the plugins are loaded and a render hook cannot hold it, so every call it reads is noted in {@link resumedCalls}, and an
 * expanded block of one that is taller than the main screen stays as Claude Code drew it even when its colours are ready
 * by the time it is first asked for (see {@link isTooTallToRedraw}). Called by {@link warmFromConversation}.
 *
 * @param $ - The engine interface, for the workers.
 * @param rows - The conversation's rows, oldest first, as `$.session.messages` returns them.
 * @example
 * warmColours($, await $.session.messages({ last: 200 }))
 * // the commands and results of the newest twelve Bash calls start being coloured
 */
const warmColours = ($: EngineInterface, rows: readonly SessionMessage[]) => {
  const newest: Array<{ id: string; command: string; stdout: string }> = []
  // newest first, to pick the calls the screen can still redraw and a person looks at
  for (const row of [...rows].reverse()) {
    // one malformed row is skipped, not the rows after it
    if (!Array.isArray(row?.toolUses)) continue
    for (const use of [...row.toolUses].reverse()) {
      if (use?.tool !== 'Bash' || typeof use.input?.command !== 'string' || typeof use.tool_use_id !== 'string') continue
      const command = use.input.command.trimEnd()
      remember(commands, use.tool_use_id, command, MAX_CALLS)
      remember(resumedCalls, use.tool_use_id, true, MAX_CALLS)
      if (newest.length >= WARM_CALLS) continue
      // a call that errored or has no stored result is drawn by Claude Code, or is still running
      const result = use.isError === true ? null : colourableResult(use.result)
      if (result !== null) newest.push({ id: use.tool_use_id, command, stdout: result.stdout })
    }
  }
  // the first few start at once, on the free slots, newest call first; the rest wait for a slot, and the queue serves the one
  // that joined it last first, so those are started oldest first: the newest calls are coloured first throughout
  const payloads: Payload[] = []
  for (const { id, command, stdout } of newest) {
    if (command !== '' && coloursOf({ command }) === undefined) payloads.push({ command })
    const output = outputPayload(id, capOutput(stdout).head)
    if (output !== null && coloursOf(output) === undefined) payloads.push(output)
  }
  for (const payload of [...payloads.slice(0, MAX_WORKERS), ...payloads.slice(MAX_WORKERS).reverse()]) void highlight($, payload)
}

/**
 * Reads the conversation the session holds and starts the colours of its newest Bash calls.
 *
 * Called by the `session.start` hook, not awaited: a resumed session (`claude --resume`, `--continue`) is readable there,
 * a new one holds no rows. It never fails: a read that is refused or a conversation that cannot be coloured leaves its
 * rows to be coloured as they are drawn, as before.
 *
 * @param $ - The engine interface, for `$.session.messages`.
 * @example
 * void warmFromConversation($)
 */
const warmFromConversation = async ($: EngineInterface) => {
  try {
    const rows = await $.session.messages({ last: WARM_ROWS })
    // a refusal comes back as `{ deny }`, not as rows
    if (Array.isArray(rows)) warmColours($, rows)
  } catch (error) {
    $.ui.log(`syntax-highlight: could not read the conversation to colour it: ${String(error)}`, { to: 'debug' })
  }
}

// how many terminal cells a character takes: two for wide (CJK, full-width, emoji), else one
const WIDE = /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|[\u{1F300}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}\u{20000}-\u{3FFFD}]/u
const cellsOf = (ch: string) => (WIDE.test(ch) ? 2 : 1)

/**
 * Whether an expanded Output block on the terminal's main screen is too tall for the screen to redraw whole.
 *
 * The main screen cannot rewrite rows that have scrolled off it, so a block Claude Code drew before its colours were
 * back (a resumed session, a slow worker) and then redrawn in colour would leave the scrolled-off rows of the first
 * drawing above the new one, doubled. The sibling rows under the stdout are part of that drawing: stderr's rows are
 * counted with the stdout's, and a block with an edit diff or images, whose rows cannot be counted here, is taken as
 * too tall. Collapsed, a block takes a few rows; in fullscreen the screen redraws all of itself. Called by the
 * `ToolResult` hook whenever Claude Code draws a block it colours.
 *
 * @param drawn - The block's stdout and its sibling rows, from {@link colourableResult}.
 * @param isExpanded - Whether every line is drawn (ctrl+o, verbose), not the fold.
 * @param viewport - The render event's screen size and kind; absent where no surface has measured.
 * @returns true when the block's wrapped rows, its sibling rows and the prompt below them pass the main screen's height
 * @example
 * const mainScreen = { columns: 80, rows: 24, isFullscreen: false }
 * isTooTallToRedraw({ stdout: fortyLines, stderr: '', hasUncountedRows: false, hasSiblings: false }, true, mainScreen) // => true
 * isTooTallToRedraw({ stdout: 'a', stderr: '', hasUncountedRows: true, hasSiblings: true }, true, mainScreen) // => true
 */
const isTooTallToRedraw = (drawn: Colourable, isExpanded: boolean, viewport: { columns: number; rows: number; isFullscreen?: boolean } | undefined) => {
  if (!isExpanded || viewport === undefined || viewport.isFullscreen !== false) return false
  if (drawn.hasUncountedRows) return true
  const width = Math.max(viewport.columns - FOLD_INDENT, 10)
  let rows = PROMPT_ROWS
  // add each line's wrapped rows, the stdout's and then the stderr's, in the cells a terminal gives it (two for a wide
  // character), stopping once past the screen
  for (const line of (drawn.stderr === '' ? drawn.stdout : `${drawn.stdout}\n${drawn.stderr}`).split('\n')) {
    let cells = 0
    for (const ch of line) cells += cellsOf(ch)
    rows += Math.max(1, Math.ceil(cells / width))
    if (rows > viewport.rows) return true
  }
  return false
}

/**
 * Folds coloured lines the way Claude Code folds a collapsed result: each line broken into rows of the result's
 * width, the first {@link FOLD_ROWS} rows shown, and all four when only one would be left.
 *
 * @param lines - The coloured lines.
 * @param width - The cells a row holds (the view's columns less the result's indent).
 * @returns the rows to draw, and how many rows were left out
 * @example
 * foldRows(fiveShortLines, 80) // => { rows: [first three], hidden: 2 }
 */
const foldRows = (lines: Run[][], width: number) => {
  const rows: Run[][] = []
  let total = 0
  // a finished row is kept while it may be shown (the first FOLD_ROWS, and a fourth); the rest are only counted
  const endRow = (row: Run[]) => {
    total++
    if (rows.length <= FOLD_ROWS) rows.push(row)
  }
  for (const runs of lines) {
    let row: Run[] = []
    let used = 0
    // break the line into rows of `width` cells, splitting a run where a row ends
    for (const run of runs) {
      let part = ''
      for (const ch of run.t) {
        const cells = cellsOf(ch)
        if (used + cells > width && used > 0) {
          if (part !== '') row.push({ ...run, t: part })
          endRow(row)
          row = []
          used = 0
          part = ''
        }
        part += ch
        used += cells
      }
      if (part !== '') row.push({ ...run, t: part })
    }
    endRow(row)
  }
  const hidden = total - FOLD_ROWS
  if (hidden === 1) return { rows, hidden: 0 }
  return { rows: rows.slice(0, FOLD_ROWS), hidden: Math.max(0, hidden) }
}

/**
 * Lines of text as uncoloured rows, one run each (an empty line, no run), as {@link renderRuns} takes them.
 *
 * Called for the part of an Output block past the colouring cap, and by {@link groupedRow} for a command or an output
 * whose colours are not back.
 *
 * @param lines - The lines of text.
 * @returns one row of runs per line
 * @example
 * plainRows(['a', '']) // => [[{ t: 'a', fg: null, b: false, i: false, u: false }], []]
 */
const plainRows = (lines: string[]): Run[][] => lines.map(line => (line === '' ? [] : [{ t: line, fg: null, b: false, i: false, u: false }]))

/**
 * How many terminal rows lines of text take once wrapped, counted up to a limit.
 *
 * Called by {@link groupedRow} to tell whether its whole row passes the main screen's height.
 *
 * @param lines - The lines of text.
 * @param width - The cells a row holds.
 * @param limit - Counting stops once the rows pass this many.
 * @returns the rows the lines take, or a number past `limit` once they pass it
 * @example
 * wrappedRows(['abcdef', ''], 4, 100) // => 3
 */
const wrappedRows = (lines: string[], width: number, limit: number) => {
  let rows = 0
  // each line takes at least one row, and one more for every `width` cells past the first (two cells for a wide character)
  for (const line of lines) {
    let cells = 0
    for (const ch of line) cells += cellsOf(ch)
    rows += Math.max(1, Math.ceil(cells / width))
    if (rows > limit) break
  }
  return rows
}

/**
 * The hover scope of a call's rows. The engine takes a scope of 1 to 64 characters and refuses a tree holding a
 * longer one, so a long call id (a gateway's) keeps only its last 40 characters, where ids differ. Called by the
 * `ToolResult` and `ToolUse` hooks.
 *
 * @param kind - `out:` for an Output block, '' for a command row.
 * @param id - The call's tool_use_id.
 * @returns a scope of at most 61 characters
 * @example
 * scopeOf('out:', 'toolu_01AbC') // => 'syntax-highlight:out:toolu_01AbC'
 */
const scopeOf = (kind: string, id: string) => `syntax-highlight:${kind}${id.slice(-40)}`

/**
 * How many nodes an Output block's rows take in a drawn tree: each row is a Text, and each of its runs a Text holding
 * its text (an empty row, one run of a space), as {@link renderRuns} draws them.
 *
 * The `ToolResult` hook checks it against {@link MAX_DRAWN_NODES} before drawing: the engine refuses a tree past its
 * bound, and Claude Code's drawing then stands in its place.
 *
 * @param rows - The rows to be drawn, each a list of runs.
 * @returns the nodes the rows take
 * @example
 * drawnNodes([[{ t: 'a', fg: null, b: false, i: false, u: false }], []]) // => 6
 */
const drawnNodes = (rows: Run[][]) => rows.reduce((sum, runs) => sum + 1 + 2 * Math.max(runs.length, 1), 0)

/**
 * How many characters of text an Output block's rows show in a drawn tree, counted as the engine counts its 100,000:
 * an empty row draws one space ({@link renderRuns}).
 *
 * The `ToolResult` hook checks it against {@link MAX_DRAWN_CHARACTERS} before drawing: past it, the engine would cut the
 * block's end with no mark, where Claude Code draws it whole.
 *
 * @param rows - The rows to be drawn, each a list of runs.
 * @returns the characters the rows show
 * @example
 * drawnCharacters([[{ t: 'abc', fg: null, b: false, i: false, u: false }], []]) // => 3
 */
const drawnCharacters = (rows: Run[][]) => rows.reduce((sum, runs) => sum + (runs.length === 0 ? 1 : runs.reduce((n, run) => n + run.t.length, 0)), 0)

/**
 * Draws runs as Text: a coloured run pulled toward grey by `strength`, brightened while hovered.
 *
 * @param Text - The surface's Text element.
 * @param runs - One line's runs.
 * @param strength - 1 keeps the theme's colours, 0 makes them grey.
 * @param scope - The hover scope that brightens the line's runs together.
 * @param dimPlain - Whether uncoloured text is dimmed too (Bash commands: yes; Output blocks: no, they read as text).
 */
const renderRuns = (Text: any, runs: Run[], strength: number, scope: string, dimPlain = strength < 1) =>
  runs.length === 0
    ? [<Text> </Text>]
    : runs.map(r =>
        r.fg === null && !r.b && !r.i && !r.u ? (
          dimPlain ? <Text dimColor hover={{ scope, dimColor: false }}>{r.t}</Text> : <Text>{r.t}</Text>
        ) : (
          <Text color={r.fg === null ? undefined : soften(r.fg, strength)} dimColor={r.fg === null && dimPlain} bold={r.b} italic={r.i} underline={r.u}
            hover={{ scope, ...(r.fg === null ? { dimColor: false } : { color: r.fg }) }}>
            {r.t}
          </Text>
        ),
      )

/**
 * Draws an Output block as Claude Code draws a result: behind `⎿`, one Text per row, and the fold's hint when rows
 * were left out.
 *
 * Called by the `ToolResult` hook for a standalone row's block and by {@link groupedRow} for a grouped row's, once the
 * caller has checked the rows against the tree's bounds.
 *
 * @param Box - The surface's Box element.
 * @param Text - The surface's Text element.
 * @param rows - The rows to draw, folded or not.
 * @param hidden - How many rows the fold left out; 0 draws no hint.
 * @param scope - The hover scope of the block's rows.
 * @returns the block's tree
 */
const drawOutput = (Box: any, Text: any, rows: Run[][], hidden: number, scope: string) => (
  <Box flexDirection="row">
    <Text dimColor>{RESULT_MARKER}</Text>
    <Box flexDirection="column">
      {rows.map(runs => (
        <Text wrap="wrap" hover={{ scope }}>{renderRuns(Text, runs, options.outputStrength, scope, false)}</Text>
      ))}
      {hidden > 0 ? <Text dimColor>{`… +${hidden} line${hidden === 1 ? '' : 's'} (ctrl+o to expand)`}</Text> : null}
    </Box>
  </Box>
)

/**
 * The colour of a tool row's dot, as Claude Code draws it: `error` for a call that errored or was interrupted, else
 * `inactive` (grey) until the call has a result and `success` (green) once it has one.
 *
 * Read from the result, as Claude Code reads it (seen on 2.1.350), not from `isRunning`: a call with no result yet is grey
 * whether it runs or not. Called by the `ToolUse` hook for a standalone row and a `show_code` panel, and by
 * {@link groupedRow}.
 *
 * @param props - The row's props.
 * @returns the theme colour of the dot
 * @example
 * dotColourOf({ isErrored: false, isInterrupted: false, output: undefined }) // => 'inactive'
 * dotColourOf({ isErrored: false, isInterrupted: false, output: { stdout: 'a' } }) // => 'success'
 * dotColourOf({ isErrored: false, isInterrupted: true, output: undefined }) // => 'error'
 */
const dotColourOf = (props: { isErrored: boolean; isInterrupted: boolean; output?: unknown }) =>
  props.isErrored || props.isInterrupted ? 'error' : props.output === undefined ? 'inactive' : 'success'

/**
 * Draws a Bash command's lines as Claude Code draws a tool row: the dot and `Bash`, then a column holding the command's
 * lines, the first opened by `(` and the last closed by `)`, and the fold's hint when lines were left out.
 *
 * In the column, lines after the first and the rows a long line wraps into start {@link COMMAND_INDENT} cells in, under
 * the bracket, so the text sits in the same cells as in Claude Code's own drawing of the row.
 *
 * Called by the `ToolUse` hook for a standalone row and by {@link groupedRow} for a grouped one.
 *
 * @param Box - The surface's Box element.
 * @param Text - The surface's Text element.
 * @param shown - The command's lines to draw.
 * @param hidden - How many lines the fold left out; 0 draws no hint.
 * @param dot - The colour of the row's dot, from {@link dotColourOf}.
 * @param scope - The hover scope of the row's lines.
 * @returns the row's elements, to be put in a column
 */
const drawCommand = (Box: any, Text: any, shown: Run[][], hidden: number, dot: string, scope: string) => [
  <Box flexDirection="row">
    <Text color={dot}>⏺ </Text>
    <Text weight="bold">Bash</Text>
    <Box flexDirection="column">
      {shown.map((runs, n) => (
        <Text wrap="wrap" hover={{ scope }}>
          {n === 0 ? <Text dimColor>(</Text> : null}
          {renderRuns(Text, runs, options.strength, scope)}
          {n === shown.length - 1 && hidden === 0 ? <Text dimColor>)</Text> : null}
        </Text>
      ))}
    </Box>
  </Box>,
  hidden > 0 ? <Text dimColor>{`      … +${hidden} line${hidden === 1 ? '' : 's'}) (ctrl+o to expand)`}</Text> : null,
]

/** What of a render event tells where it is drawn; the terminal always says whether it is fullscreen. */
type DrawnOn = { surface: string; viewport?: { columns: number; rows: number; isFullscreen?: boolean } }

/**
 * Whether a render event is drawn on the terminal's main screen, the one place grouped rows draw their output.
 *
 * In fullscreen the ctrl+o transcript draws a group's calls as standalone rows, each with its own `ToolResult`, and
 * nothing in a `ToolUse` event tells that view from the main one, where the same calls are grouped rows: a row that
 * drew its output there would show it twice. Other surfaces are not known to raise groups the same way. Called by the
 * `ToolGroup`, `ToolResult` and `ToolUse` hooks.
 *
 * @param e - The render event.
 * @returns true on the terminal when it is not fullscreen
 */
const isMainScreen = (e: DrawnOn) => e.surface === 'terminal' && e.viewport?.isFullscreen === false

/**
 * Whether a tool is an MCP tool whose row this mod may draw: any tool of an MCP server except `show_code`, the one this
 * mod registers and draws itself.
 *
 * Called by the `ToolGroup` hook to record a group's MCP calls beside its Bash calls, by the `ToolResult` hook to let a
 * call that gets a result block of its own go, and by the `ToolUse` hook to draw the row.
 *
 * @param tool - The tool's name as Claude Code gives it.
 * @returns true for `mcp__<server>__<tool>` other than {@link SHOW_CODE}
 * @example
 * isMcpTool('mcp__notes__read_note') // => true
 * isMcpTool('mcp__syntax-highlight__show_code') // => false
 * isMcpTool('Bash') // => false
 */
const isMcpTool = (tool: string) => tool.startsWith('mcp__') && tool !== SHOW_CODE

/**
 * Whether an expanded Command row and the prompt below it take more rows than the screen has, so the terminal's main
 * screen could not redraw the row whole.
 *
 * The main screen cannot rewrite rows that have scrolled off it, so a row Claude Code drew there while its colours were
 * not back (a slow worker, a resumed session) and then redrawn in colour would leave the scrolled-off rows of the first
 * drawing above the new one. The row is counted as Claude Code lays it out: the blank row above it, the command with its
 * brackets wrapped in the column {@link COMMAND_INDENT} cells in, and the prompt below it. Collapsed, a row takes a few
 * rows. Called by the `ToolUse` hook on the main screen, once the colours of a row it left to Claude Code are back.
 *
 * @param command - The row's command, its trailing blank space cut.
 * @param isExpanded - Whether every line of the command is drawn (ctrl+o, verbose), not the fold.
 * @param viewport - The render event's screen size; absent where no surface has measured.
 * @returns true when the expanded row and the prompt below it pass the screen's height
 * @example
 * isCommandTooTallToRedraw(fortyLines, true, { columns: 80, rows: 24 }) // => true
 * isCommandTooTallToRedraw('cd /tmp/site &&\n  cat notes.md', true, { columns: 80, rows: 24 }) // => false
 */
const isCommandTooTallToRedraw = (command: string, isExpanded: boolean, viewport: { columns: number; rows: number } | undefined) => {
  if (!isExpanded || viewport === undefined) return false
  const width = Math.max(viewport.columns - COMMAND_INDENT, 10)
  return 1 + wrappedRows(`(${command})`.split('\n'), width, viewport.rows) + PROMPT_ROWS > viewport.rows
}

/**
 * Whether an MCP row with the text it shows, and the prompt below it, take more rows than the screen has, so the
 * terminal's main screen could not redraw the row whole.
 *
 * The reason is the one {@link isCommandTooTallToRedraw} gives: rows that scrolled off the main screen cannot be rewritten,
 * so a row Claude Code drew first and then redrawn in colour would leave the scrolled-off rows of the first drawing above
 * the new one. The row is counted as Claude Code lays it out: the blank row above it, its title, every line of the text
 * (blank ones too) wrapped in the width the `⎿` leaves, and the prompt below. Called by {@link mcpRow} for a row Claude
 * Code painted before the mod could answer.
 *
 * @param text - The MCP result's text, whole and untrimmed.
 * @param viewport - The render event's screen size.
 * @returns true when the row and the prompt below it pass the screen's height
 * @example
 * isMcpRowTooTallToRedraw(fortyLines, { columns: 80, rows: 24 }) // => true
 * isMcpRowTooTallToRedraw('## Status\n- item\n', { columns: 80, rows: 24 }) // => false
 */
const isMcpRowTooTallToRedraw = (text: string, viewport: { columns: number; rows: number }) => {
  const width = Math.max(viewport.columns - FOLD_INDENT, 10)
  return 2 + wrappedRows(text.split('\n'), width, viewport.rows) + PROMPT_ROWS > viewport.rows
}

/**
 * Asks for one redraw of the drawn rows on behalf of grouped calls whose record changed, after a short delay that
 * gathers the requests of one drawing pass.
 *
 * Called by the `ToolGroup` hook (a group folded or unfolded, or named a row already drawn without its output) and by
 * the `ToolResult` hook (a call drawn standalone after all). Each call may ask {@link MAX_REGROUP_REDRAWS} times in a
 * burst; past that its record still changes and its row keeps its last drawing until another redraw reaches it. A
 * burst ends once {@link REGROUP_QUIET_MS} pass with no request, so ctrl+o pressed seconds apart is never refused,
 * while requests that keep coming (two views undoing each other's record) stop at the bound.
 *
 * @param $ - The engine interface, for the delay and the redraw.
 * @param ids - The calls whose rows need the redraw.
 * @example
 * askRegroupRedraw($, ['toolu_01AbC']) // one `$.ui.invalidate('ui.render')` some 50 ms later
 */
const askRegroupRedraw = ($: EngineInterface, ids: string[]) => {
  const ask = ++regroupAsks
  // each request waits out the quiet time on its own; the last one of a burst finds no later request and lets every
  // call ask again
  void (async () => {
    try {
      await $.clock.sleep(REGROUP_QUIET_MS)
      if (regroupAsks === ask) regroupRedraws.clear()
    } catch {
      // a wait that fails leaves the counts as they are; a later request ends the burst
    }
  })()
  let isAllowed = false
  // count the request against each call; one call still under its bound is enough to ask
  for (const id of ids) {
    const asked = regroupRedraws.get(id) ?? 0
    if (asked >= MAX_REGROUP_REDRAWS) continue
    remember(regroupRedraws, id, asked + 1, MAX_CALLS)
    isAllowed = true
  }
  if (!isAllowed || isRegroupRedrawAsked) return
  isRegroupRedrawAsked = true
  void (async () => {
    try {
      await $.clock.sleep(REGROUP_REDRAW_DELAY_MS)
    } catch {
      // a delay that fails still ends in the redraw
    } finally {
      isRegroupRedrawAsked = false
    }
    $.ui.invalidate('ui.render')
  })()
}

/** The part of a `ToolUse` render event {@link groupedRow} reads. */
type GroupedRowEvent = DrawnOn & { props: { isErrored: boolean; isInterrupted: boolean; output?: unknown } }

/**
 * Draws a Bash call that is a row of a group: its command and, once it has one, its result under it.
 *
 * A group's rows draw their result inline; Claude Code raises no `ToolResult` for them, so a row holding only the
 * command would show no output. The row is drawn in Claude Code's layout: folded like a collapsed standalone row
 * (the command to `collapsedLines`, the output to three rows) when this mod unfolded the group, in full when Claude
 * Code expanded it. A part whose colours are not back is drawn plain, with the rows it will have once coloured.
 * Called by the `ToolUse` hook for a call the `ToolGroup` hook recorded, on the terminal's main screen only.
 *
 * @param $ - The engine interface, to start colouring what has no colours yet.
 * @param e - The row's render event.
 * @param elements - The surface's Box and Text elements.
 * @param id - The call's `tool_use_id`.
 * @param command - The call's command, its trailing blank space cut.
 * @param isFolded - Whether the group was collapsed when Claude Code asked for it (see `grouped`).
 * @returns the row's tree, or null when Claude Code should draw the whole row: an error, an interrupt, a result
 *   {@link colourableResult} hands back or one with sibling rows (only Claude Code can draw them, and only with the row),
 *   an empty command, or a row past the bounds of one tree
 */
const groupedRow = ($: EngineInterface, e: GroupedRowEvent, elements: { Box: any; Text: any }, id: string, command: string, isFolded: boolean) => {
  if (e.props.isErrored || e.props.isInterrupted || command.trim() === '' || e.viewport === undefined) return null
  const hasOutput = e.props.output !== undefined
  const result = hasOutput ? colourableResult(e.props.output) : null
  if (hasOutput && (result === null || result.hasSiblings)) return null
  const { head, rest } = result === null ? { head: '', rest: [] } : capOutput(result.stdout)
  // not even the first line fits the colouring cap: Claude Code draws the row
  if (result !== null && head === '') return null

  // a command pushed out of the cache after its row was coloured is not coloured again (see colouredRows)
  const commandColours = coloursOf({ command }) ?? (colouredRows.has(id) ? 'plain' : undefined)
  if (commandColours === undefined) void highlight($, { command })
  const payload = result === null ? null : outputPayload(id, head)
  const outputColours = payload === null ? 'plain' : coloursOf(payload)
  if (payload !== null && outputColours === undefined) void highlight($, payload)

  const commandText = command.split('\n')
  const outputText = result === null ? [] : [...head.split('\n'), ...rest]
  const commandWidth = Math.max(e.viewport.columns - COMMAND_INDENT, 10)
  const outputWidth = Math.max(e.viewport.columns - FOLD_INDENT, 10)
  // a row whose colours are still to come is drawn again once they are back: one too tall for the main screen to redraw
  // whole keeps its plain styling in this fold state, so no scrolled-off rows of this drawing are left above a new one
  const kept = `${id}:${isFolded ? 'folded' : 'full'}`
  // (a call read from the resumed conversation was drawn by Claude Code before this mod was loaded: its colours, ready or
  // not, come after a drawing too)
  const isResumedFirstDrawing = resumedCalls.has(id) && !resumedDecided.has(`row:${id}`)
  if (isResumedFirstDrawing) remember(resumedDecided, `row:${id}`, true, MAX_CALLS)
  // (a row first drawn folded is decided too: it fits the screen, so it is kept plain by no rule, and expanding it later
  // redraws no tall expanded drawing of Claude Code's)
  const isStillColouring = isResumedFirstDrawing || [commandColours, outputColours].some(colours => colours === undefined || colours === 'pending')
  if (isStillColouring && !keptPlain.has(kept)) {
    const shownCommand = isFolded ? commandText.slice(0, options.collapsedLines) : commandText
    // the blank line above the row and both fold hints are counted, as the prompt below is
    let rows = PROMPT_ROWS + 3 + wrappedRows(shownCommand, commandWidth, e.viewport.rows)
    // folded, the output takes its wrapped rows up to the fold's four (three and the hint, or all four)
    if (rows <= e.viewport.rows) rows += isFolded ? Math.min(FOLD_ROWS + 1, wrappedRows(outputText, outputWidth, FOLD_ROWS)) : wrappedRows(outputText, outputWidth, e.viewport.rows)
    if (rows > e.viewport.rows) remember(keptPlain, kept, true, MAX_CALLS)
  }
  const isKeptPlain = keptPlain.has(kept)

  const isCommandColoured = typeof commandColours === 'object' && !isKeptPlain
  const commandLines = isCommandColoured ? commandColours.lines : plainRows(commandText)
  // a command whose colours were made is noted even when the row is kept plain: once they are pushed out of the cache,
  // the row is not sent to a worker again, which would push out another row's and so on without end
  if (typeof commandColours === 'object') remember(colouredRows, id, true, MAX_CALLS)
  const shown = isFolded ? commandLines.slice(0, options.collapsedLines) : commandLines
  const hiddenLines = commandLines.length - shown.length
  const outputLines = typeof outputColours === 'object' && !isKeptPlain ? [...outputColours.lines, ...plainRows(rest)] : plainRows(outputText)
  const { rows, hidden } = isFolded ? foldRows(outputLines, outputWidth) : { rows: outputLines, hidden: 0 }
  // everything the row draws is counted, what it draws around each command line too: past the engine's bounds the tree
  // is refused or its end, the output, cut with no mark, where Claude Code draws the row whole. A command line shows no
  // characters but its own; the dot, `Bash` and the brackets are the frame's
  const nodes = drawnNodes(shown) + COMMAND_LINE_NODES * shown.length + drawnNodes(rows) + ROW_FRAME_NODES
  const characters = drawnCharacters(shown) + drawnCharacters(rows) + ROW_FRAME_CHARACTERS
  if (nodes > MAX_DRAWN_NODES || characters > MAX_DRAWN_CHARACTERS) return null

  const { Box, Text } = elements

  return (
    <Box flexDirection="column" marginTop={1}>
      {drawCommand(Box, Text, shown, hiddenLines, dotColourOf(e.props), scopeOf('', id))}
      {result === null ? null : drawOutput(Box, Text, rows, hidden, scopeOf('out:', id))}
    </Box>
  )
}

/**
 * The text of an MCP result that is one text block, or null for any other result.
 *
 * Claude Code hands an MCP call's result to its row as `[{ type: 'text', text }]` (seen on 2.1.350). A result of several
 * blocks (each drawn behind a `⎿` of its own), of none, or of a block that is not text is Claude Code's to draw. Called by
 * {@link mcpRow}.
 *
 * @param output - The row's `props.output`, which is whatever Claude Code stored for the call.
 * @returns the block's text, untrimmed; null unless `output` is an array of exactly one text block
 * @example
 * onlyTextOf([{ type: 'text', text: '## Status\n- item\n' }]) // => '## Status\n- item\n'
 * onlyTextOf([{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }]) // => null
 * onlyTextOf([{ type: 'image', data: '…' }]) // => null
 */
const onlyTextOf = (output: unknown) => {
  if (!Array.isArray(output) || output.length !== 1) return null
  const block: unknown = output[0]
  // a block with no `type: 'text'` or no string `text` is not text
  if (typeof block !== 'object' || block === null || !('type' in block) || block.type !== 'text' || !('text' in block) || typeof block.text !== 'string') return null
  return block.text
}

/** The part of a `ToolUse` render event {@link mcpRow} reads. */
type McpRowEvent = DrawnOn & { props: { tool_use_id: string; isRunning: boolean; isErrored: boolean; isInterrupted: boolean; output?: unknown } }

/**
 * Draws the row of an MCP call whose result is Markdown: Claude Code's title row, and the result's Output block under it,
 * coloured.
 *
 * Claude Code draws an MCP result plain, and the row's title (`notes - read_note (MCP)(input)`, with the tool's display
 * name) is not for a mod to draw, so the row is asked for with its result taken out: Claude Code then draws the title alone.
 * A group's rows draw their result inline and Claude Code raises no `ToolResult` for them, so only a row of a group Claude
 * Code expanded on the main screen is drawn here. The text is not trimmed: Claude Code draws every line of it, blank lines
 * at its start and end too. Everything that can refuse the row is checked first and the title is asked for last: a hook
 * that fails after Claude Code answered leaves that answer standing, and here it is the row without its result. A row
 * seen running waits for its colours (at most {@link ROW_WAIT_MS}, as a Command row does); one first asked with its result
 * does not. A row that Claude Code painted first is coloured only when the main screen can redraw it whole.
 * Called by the `ToolUse` hook for a call of an MCP tool.
 *
 * @param $ - The engine interface, to start the colours and wait for them.
 * @param e - The row's render event.
 * @param elements - The surface's Box and Text elements.
 * @param askForTitle - Asks Claude Code for the row with `output` taken out, which draws the title row alone.
 * @returns the row's tree, or null when Claude Code should draw the whole row:
 * - off the main screen, or outside a group Claude Code expanded (one this mod unfolded, with Verbose output off, or none)
 * - a call that runs, errored or was interrupted
 * - a result that is not one text block, a text a drawn Text refuses (an ANSI colour's ESC), or a text that is not
 *   Markdown (JSON stays Claude Code's, which re-indents it)
 * - colours that are not back, failed or left nothing coloured, or a row that Claude Code painted first and the screen
 *   cannot redraw whole
 * - a row past the bounds of one tree
 * @example
 * await mcpRow($, e, $.ui.resolve(e), () => next({ ...e, props: propsWithoutOutput })) // => the title, then the note's Output block
 */
const mcpRow = async ($: EngineInterface, e: McpRowEvent, elements: { Box: any; Text: any }, askForTitle: () => Promise<RenderElement>) => {
  const id = e.props.tool_use_id
  // the call runs: Claude Code paints this row now, and the result that comes next waits for its colours
  if (e.props.output === undefined) remember(askedBeforeResult, id, true, MAX_CALLS)
  // a group's rows draw their result inline on the terminal's main screen only (see isMainScreen)
  if (!isMainScreen(e) || e.viewport === undefined) return null
  // a group this mod unfolded (Verbose output off), or none, keeps the MCP rows as Claude Code draws them
  if (grouped.get(id) !== false) return null
  if (e.props.isRunning || e.props.isErrored || e.props.isInterrupted) return null
  const text = onlyTextOf(e.props.output)
  // a tree holding a character Text refuses is refused, and the title, asked for first, would stand alone without the result
  if (text === null || REFUSED_IN_TEXT.test(text)) return null
  const { head, rest } = capOutput(text)
  const payload = outputPayload(id, head)
  // only Markdown is drawn: JSON stays Claude Code's, and a text with nothing to colour has no payload (a blank text is no
  // Markdown either)
  if (payload === null || payload.plan.language !== 'md') return null

  let colours = coloursOf(payload)
  // colours still to come: a row seen running waits for them, since Claude Code paints nothing of its new state meanwhile;
  // any other row was painted before the mod could answer, so its colours are started and it is Claude Code's for now
  if (colours === undefined || colours === 'pending') {
    if (askedBeforeResult.has(id)) colours = await coloursInTime($, payload)
    else if (colours === undefined) void highlight($, payload)
  }
  // no colours to draw: Claude Code draws the row, and once they are back it is coloured only if the screen can redraw it
  // whole
  if (typeof colours !== 'object') {
    if (colours === undefined || colours === 'pending') remember(drawnPlain, id, true, MAX_CALLS)
    return null
  }
  // a row Claude Code painted first (the wait ran out, or its first ask came with its result) stays as drawn, for good,
  // when the screen cannot redraw it whole; any other row is drawn in colour from the start
  if (drawnPlain.delete(id) && isMcpRowTooTallToRedraw(text, e.viewport)) remember(rowsKeptAsDrawn, id, true, MAX_CALLS)
  if (rowsKeptAsDrawn.has(id)) return null

  const rows = [...colours.lines, ...plainRows(rest)]
  // a tree past the engine's bound on nodes is refused, and one past its characters is cut: Claude Code draws the row
  if (drawnNodes(rows) > MAX_DRAWN_NODES || drawnCharacters(rows) > MAX_DRAWN_CHARACTERS) return null

  const { Box, Text } = elements
  const block = drawOutput(Box, Text, rows, 0, scopeOf('out:', id))
  // last of all: nothing that can fail runs after Claude Code has answered
  const title = await askForTitle()

  return (
    <Box flexDirection="column">
      {title}
      {block}
    </Box>
  )
}

export const register: Register = (on, userOptions) => {
  options = { ...options, ...(userOptions as Partial<Options>) }
  // each load counts worker failures afresh and may tell the user once: a count or a notice left by an earlier load of the
  // module (a test in the same file) is not this load's
  workerFailuresInARow = 0
  isWorkerNoticeShown = false

  // the tool Claude calls to show you code in a language of its choice
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'show_code',
      description:
        'Show the user a code snippet, syntax-highlighted in the given language with their editor theme. Use it when the user asks to see code, or when a snippet is the answer. The code is drawn in the terminal; do not repeat it in your reply.',
      inputSchema: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'The code to show, exactly as it should read.' },
          language: { type: 'string', description: 'Language id or alias, for example python, js, ts, bash, json, rust, sql.' },
          title: { type: 'string', description: 'Optional caption, for example a file name.' },
        },
        required: ['code', 'language'],
      },
      isDeferred: false,
    })
    // a resumed conversation (`claude --resume`, `--continue`) is readable now: its newest Bash calls start being coloured,
    // without holding the start up (Claude Code draws the transcript at this very moment). A session with a person at the
    // prompt only: a `-p` run or the SDK draws nothing
    if (e.isInteractive) void warmFromConversation($)

    return next(e)
  })

  on('tool.call', { tool: SHOW_CODE }, ($, e, next) => {
    const input = e as unknown as { code?: string; language?: string }
    const code = (input.code ?? '').trimEnd()
    void highlight($, { code, language: input.language ?? '' })

    return { result: `Showed ${code.split('\n').length} lines of ${input.language} to the user.` }
  }).catch(($, e, next) => ({ deny: 'syntax-highlight: could not show the code.' }))

  // colour a Bash call's command as it starts and its Output block as it ends, so both rows are ready when first drawn
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const command = e.command.trimEnd()
    remember(commands, e.tool_use_id, command, MAX_CALLS)
    // a subagent's or teammate's call is not drawn in this transcript as it ends: colouring it now would take workers
    // and cache places from rows that are, and hold the call up. A drawing of its rows colours them then
    if (e.agentId !== undefined) return next(e)
    if (command !== '' && coloursOf({ command }) === undefined) void highlight($, { command })

    const done = await next(e)
    const result = 'result' in done && done.result !== undefined && !done.isError ? colourableResult(done.result) : null
    const payload = result === null ? null : outputPayload(e.tool_use_id, capOutput(result.stdout).head)
    // wait a little for the colours: the result row is drawn once the call returns, and a terminal may not redraw it
    if (payload !== null && coloursOf(payload) === undefined) await Promise.race([highlight($, payload), $.clock.sleep(OUTPUT_WAIT_MS)])

    return done
  }).catch(($, e, next) => next(e))

  // a group of calls draws one collapsed line ("Running ..."), where Bash commands would stay unhighlighted: unfold it
  // into its own ToolUse rows (drawn below) whenever it holds a Bash call. Its Bash calls are recorded first, with
  // whether Claude Code drew the group collapsed, so each row draws its own result, folded or not (see groupedRow). Its
  // MCP calls are recorded the same way, for the rows that colour a Markdown result (see mcpRow), but a group of MCP
  // calls alone is left as Claude Code draws it
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    if (isMainScreen(e)) {
      const isFolded = !e.props.isExpanded
      const redrawn: string[] = []
      for (const call of e.props.calls) {
        const id = call.tool_use_id
        if (!(call.tool === 'Bash' || isMcpTool(call.tool)) || typeof id !== 'string') continue
        const before = grouped.get(id)
        if (before === isFolded) continue
        remember(grouped, id, isFolded, MAX_CALLS)
        // a row drawn for the other fold state, or drawn without its output before this group named it, is drawn again
        if (drawnBare.delete(id) || before !== undefined) redrawn.push(id)
      }
      if (redrawn.length > 0) askRegroupRedraw($, redrawn)
    }
    if (e.props.isExpanded || !e.props.calls.some(call => call.tool === 'Bash')) return next(e)
    return next({ ...e, props: { ...e.props, isExpanded: true } })
  }).catch(($, e, next) => next(e))

  // a Bash call's Output block, drawn as Claude Code draws it (the ⎿ indent, the fold) with its text coloured, and
  // Claude Code's own sibling rows (the cwd notice, stderr, an edit diff, images) drawn by Claude Code beneath it. The
  // result of an MCP call is Claude Code's always; this hook only takes such a call out of `grouped`
  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    const isMcp = isMcpTool(e.props.tool)
    if (e.props.tool !== 'Bash' && !isMcp) return next(e)
    const id = e.props.tool_use_id
    // a result drawn on its own belongs to a standalone row: a call recorded as a grouped row is one no longer, and its
    // row is drawn again without the output this block now shows
    if (isMainScreen(e) && grouped.delete(id)) askRegroupRedraw($, [id])
    // an MCP result Claude Code draws in a block of its own stays Claude Code's: the row no longer draws it too
    if (isMcp || e.props.isErrored) return next(e)
    const result = colourableResult(e.props.output)
    if (result === null) return next(e)
    const isExpanded = e.props.isExpanded === true
    // a result of the resumed conversation was drawn by Claude Code before this mod was loaded: colours that are ready now
    // come too late for an expanded block the main screen cannot redraw, as for one whose colours were never ready
    if (resumedCalls.has(id) && !resumedDecided.has(id) && e.viewport?.isFullscreen === false) {
      remember(resumedDecided, id, true, MAX_CALLS)
      if (isTooTallToRedraw(result, isExpanded, e.viewport)) remember(keptAsDrawn, id, true, MAX_CALLS)
    }
    // Claude Code draws the block until its colours are back; an expanded one too tall, with its sibling rows, for the
    // main screen to redraw whole stays as Claude Code drew it, so no scrolled-off rows of this drawing are left
    // doubled above a coloured one
    const drawnByClaudeCode = () => {
      if (isTooTallToRedraw(result, isExpanded, e.viewport)) remember(keptAsDrawn, id, true, MAX_CALLS)
      return next(e)
    }
    // drawn before its command is known (a resumed session draws results first): Claude Code draws it until the ToolUse
    // hook learns the command and asks for a redraw, so no worker colours it from a guess first
    if (!commands.has(id)) {
      remember(waitingForCommand, id, true, MAX_CALLS)
      return drawnByClaudeCode()
    }
    const { head, rest } = capOutput(result.stdout)
    const payload = outputPayload(id, head)
    if (payload === null) return next(e)

    const done = coloursOf(payload)
    if (done === undefined) void highlight($, payload)
    if (done === undefined || done === 'pending') return drawnByClaudeCode()
    if (done === 'failed' || done === 'plain' || (isExpanded && e.viewport?.isFullscreen === false && keptAsDrawn.has(id))) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const scope = scopeOf('out:', String(e.props.tool_use_id))
    const lines = [...done.lines, ...plainRows(rest)]
    // collapsed, the block folds as Claude Code folds it; expanded (ctrl+o, verbose), every line is drawn
    const width = Math.max((e.viewport?.columns ?? 80) - FOLD_INDENT, 10)
    const { rows, hidden } = isExpanded ? { rows: lines, hidden: 0 } : foldRows(lines, width)
    // a tree past the engine's bound on nodes is refused, and one past its characters is cut: Claude Code draws the block
    if (drawnNodes(rows) > MAX_DRAWN_NODES || drawnCharacters(rows) > MAX_DRAWN_CHARACTERS) return next(e)
    const block = drawOutput(Box, Text, rows, hidden, scope)
    // the sibling rows stay Claude Code's: it draws them for this result with the stdout taken out, and draws nothing
    // for a result with none ("(No output)"), so it is asked only when there are some. It is asked last, once the rest
    // is drawn, since a hook that fails after asking leaves that answer, stdout taken out, standing. The exit code's
    // explanation is left out too: Claude Code draws it only in place of an empty stdout, which this one is not
    const { returnCodeInterpretation: _explanation, ...output } = e.props.output as Record<string, unknown>
    const siblings = result.hasSiblings ? await next({ ...e, props: { ...e.props, output: { ...output, stdout: '' } } }) : null

    return (
      <Box flexDirection="column">
        {block}
        {siblings}
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    // an MCP call's row: Markdown in its result is drawn coloured under Claude Code's title row, any other row is Claude
    // Code's. The title is the row asked for with its result taken out
    if (isMcpTool(e.props.tool)) {
      const { output: _output, ...propsWithoutOutput } = e.props
      return (await mcpRow($, e, $.ui.resolve(e), () => next({ ...e, props: propsWithoutOutput }))) ?? next(e)
    }
    const input = e.props.input as { command?: unknown; code?: unknown; language?: unknown; title?: unknown } | null
    const isShow = e.props.tool === SHOW_CODE
    const isBash = e.props.tool === 'Bash'
    if (!isShow && !isBash) return next(e)
    const id = String(e.props.tool_use_id)
    const command = isBash && typeof input?.command === 'string' ? input.command.trimEnd() : null
    // the Output block's row has no command of its own: keep it for the ToolResult hook (a resumed session too)
    if (command !== null) {
      remember(commands, id, command, MAX_CALLS)
      // its Output block was drawn before the command was known: draw it again, once, planned from the command
      if (waitingForCommand.delete(id)) $.ui.invalidate('ui.render')
    }

    const payload: Exclude<Payload, OutputPayload> | null = isShow
      ? typeof input?.code === 'string' ? { code: input.code.trimEnd(), language: String(input.language ?? '') } : null
      : command !== null && command.trim() !== '' ? { command } : null
    const row = e.props.tool_use_id === undefined ? null : id
    // a command row coloured before whose colours were pushed out of the cache since: Claude Code draws it, so redrawing
    // more rows than the cache holds starts no workers without end. A snippet is coloured again instead: its panel is
    // the one place show_code draws its code, and a session shows few
    let done = payload === null ? undefined : coloursOf(payload) ?? (row !== null && isBash && colouredRows.has(row) ? 'plain' : undefined)
    if (payload !== null && row !== null && resumedCalls.has(row)) {
      // a resumed call's row was painted by Claude Code before this mod was loaded: its colours are started, never waited for
      if (done === undefined) void highlight($, payload)
      // until it is first coloured, its Command row counts as drawn plain, even when the colours warmColours started are back
      // by its first drawing: it is coloured only if the main screen can redraw it whole
      if (command !== null && isMainScreen(e) && !colouredRows.has(row)) remember(drawnPlain, row, true, MAX_CALLS)
    } else if (payload !== null && (done === undefined || done === 'pending')) {
      // any other row waits for colours still to come, a grouped one too: Claude Code would paint a plain row first, and
      // the main screen cannot repaint the rows of it that scroll off
      done = await coloursInTime($, payload)
    }

    if (command !== null) {
      const isFolded = isMainScreen(e) ? grouped.get(id) : undefined
      // a row of a group draws its own result, which no ToolResult will; a row it cannot draw whole is Claude Code's
      if (isFolded !== undefined) return groupedRow($, e, $.ui.resolve(e), id, command, isFolded) ?? next(e)
      // an expanded row with a result that no group has named yet: a group naming it later draws it again (see drawnBare)
      if (isMainScreen(e) && e.props.isExpanded === true && e.props.output !== undefined) remember(drawnBare, id, true, MAX_CALLS)
    }
    if (payload === null) return next(e)
    // no colours to draw: Claude Code draws the row. A Command row it paints on the main screen while its colours are
    // still to come is noted, so once they are back it is drawn in colour only if the screen can redraw it whole
    if (typeof done !== 'object') {
      if (command !== null && row !== null && isMainScreen(e) && (done === undefined || done === 'pending')) remember(drawnPlain, row, true, MAX_CALLS)
      return next(e)
    }
    // noted once the colours are made, even for a row that stays as Claude Code drew it: once they are pushed out of the
    // cache, the row is not sent to a worker again (see colouredRows)
    if (row !== null) remember(colouredRows, row, true, MAX_CALLS)
    // on the main screen, a Command row Claude Code drew while its colours were out stays as drawn, for good, when the
    // screen cannot redraw it whole; any other is drawn in colour from now on, as every row is in fullscreen
    if (command !== null && row !== null && isMainScreen(e)) {
      if (drawnPlain.delete(row) && isCommandTooTallToRedraw(command, e.props.isExpanded === true, e.viewport)) remember(rowsKeptAsDrawn, row, true, MAX_CALLS)
      if (rowsKeptAsDrawn.has(row)) return next(e)
    }

    const { Box, Text } = $.ui.resolve(e)
    const scope = scopeOf('', String(e.props.tool_use_id ?? keyOf(payload).length))
    const dot = dotColourOf(e.props)

    // marginTop keeps the blank line Claude Code leaves above a tool row
    if (isShow) {
      return (
        <Box flexDirection="column" marginTop={1}>
          <Text>
            <Text color={dot}>⏺ </Text>
            <Text weight="bold">{typeof input?.title === 'string' && input.title !== '' ? input.title : 'Code'}</Text>
            <Text dimColor>{` (${String(input?.language ?? '')}) · ${done.theme}`}</Text>
          </Text>
          <Box flexDirection="column" borderStyle="round" borderColor="inactive" paddingX={1} marginLeft={2}>
            {done.lines.map(runs => (
              <Text wrap="wrap" hover={{ scope }}>{renderRuns(Text, runs, options.codeStrength, scope)}</Text>
            ))}
          </Box>
        </Box>
      )
    }

    const shown = e.props.isExpanded ? done.lines : done.lines.slice(0, options.collapsedLines)
    const hidden = done.lines.length - shown.length

    return (
      <Box flexDirection="column" marginTop={1}>
        {drawCommand(Box, Text, shown, hidden, dot, scope)}
      </Box>
    )
  }).catch(($, e, next) => next(e))
}
