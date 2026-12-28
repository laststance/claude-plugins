// Run after a Claude Code upgrade (README, "After a Claude Code upgrade"; docs/adr/0002 and 0003): checks that the rows
// this mod leaves to Claude Code are still the ones Claude Code draws. It reads the installed Claude Code, recent session
// transcripts and the mod's own files, and prints the names of fields and their counts, never the contents of a record. It
// is a tool of one person on their own machine: the transcripts folder is theirs, and a file in it is opened with no link
// followed and checked to be the regular file at its path under that folder.
//
// Claude Code is compiled since 2.1.350 at the latest, so the renderer's code is not in the binary as text. The script then
// runs that binary in tmux to draw a made-up session, one Bash call per field (`drawFields`). The session, with one value
// of each field taken from the records, stands in a private temporary folder that is deleted at the end, and nothing is sent.
//
//   node plugins/syntax-highlight/scripts/check-claude-code.mjs [--days 3] [--bundle <claude binary or cli.js>]
//                                                               [--projects <dir>] [--types <claude-code/index.d.ts>]
//
// Exit code 0: nothing new. 1: something needs a look (a field this mod does not know, or a documented contract that
// changed). 2: a source could not be read, so the check says nothing (the renderer was neither found in the bundle nor
// seen drawing, there were no records, or the types are missing or were written by another Claude Code): look by hand, as
// docs/adr/0002 says. When both hold, 1 is the code: a change found is not hidden by a source that was not read.

import { execFile, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { BASH_RESULT_FIELDS, roleOf } from '../bash-result-fields.mjs'

const PLUGIN_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
// The strings only the Bash result renderer draws, one after the other: its "(No output)" row follows "Running in the
// background", and the fields it reads are destructured from the result a few thousand characters before them
const RENDERER_ANCHOR = '(No output)'
const RENDERER_COMPANION = 'Running in the background'
const BYTES_BEFORE_ANCHOR = 8000
// how much of the text after the anchor is read: the renderer's last rows, up to where the next function starts
const BYTES_AFTER_ANCHOR = 2000
const READ_CHUNK_BYTES = 64 * 1024 * 1024

const run = promisify(execFile)
// how long Claude Code gets to draw the made-up session, which takes about 2 s, and how often the screen is read meanwhile
const DRAW_TIMEOUT_MS = 20_000
const DRAW_POLL_MS = 100
// the screen the session is drawn on: a field takes up to 8 rows, and a row that scrolled off is not read
const DRAW_COLUMNS = 200
const DRAW_ROWS_PER_FIELD = 8
const DRAW_ROWS_AROUND = 40
const DRAW_END = 'every field was drawn'
/** The fields whose row this mod knows and leaves out: the persisted-output note shows with Verbose output alone (docs/adr/0002). */
const ROWS_LEFT_OUT = new Set(['persistedOutputPath'])
/**
 * One value of each field whose drawing this mod depends on, so it is drawn even when no recent record holds it. Any other
 * field is drawn with a value of a record: Claude Code draws nothing at all for a result with a value it does not accept.
 */
const FIELD_SAMPLES = {
  stderr: 'text on stderr',
  bashEditDiff: {
    files: [{ filePath: '/tmp/notes.md', hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-old', '+new'] }] }],
    changedFiles: ['/tmp/notes.md'],
    moreFiles: 0,
    screened: true,
  },
  viewedImagePaths: ['/tmp/shot.png'],
  returnCodeInterpretation: 'Files differ',
  noOutputExpected: true,
  persistedOutputPath: '/tmp/out.txt',
  persistedOutputSize: 90_000,
}

/**
 * The fields a Bash result renderer reads from the result, out of the text before its "(No output)" row.
 *
 * The renderer destructures them in one statement, `{stdout:a,stderr:b,...}=result`: the property names survive
 * minifying, where the variable names do not. The last such statement in the text is the renderer's.
 *
 * @param {string} text - The bundle's text before the anchor.
 * @returns {string[] | null} the field names in the order read, or null when no such statement is there
 * @example
 * rendererFieldsIn('let {stdout:c,stderr:P,isImage:M}=s,p=c') // => ['stdout', 'stderr', 'isImage']
 */
export const rendererFieldsIn = text => {
  let fields = null
  for (const match of text.matchAll(/\{(stdout:[\w$]+(?:,[\w$]+:[\w$]+)*)\}=[\w$]+/g)) {
    fields = (match[1] ?? '').split(',').map(pair => pair.slice(0, pair.indexOf(':')))
  }
  return fields
}

/**
 * The fields a renderer reads by property (`result.hiddenRunFailure`) after its destructuring, where {@link rendererFieldsIn}
 * does not look.
 *
 * Only a read of the destructured object counts (`s.name`, `s?.name`, not `meta.name`), and a method call (`s.trim()`) is no
 * field. Called by {@link rendererFieldsOf}.
 *
 * @param {string} before - The bundle's text before the anchor, which ends with it.
 * @param {string} [after] - The text after the anchor that is still the renderer's.
 * @returns {string[]} the names read as a property of the object the last destructuring of `before` takes apart, once each
 * @example
 * directReadsIn('let {stdout:c}=s;if(s.hiddenRunFailure)x()') // => ['hiddenRunFailure']
 * directReadsIn('let {stdout:c}=s;if(meta.hiddenRunFailure)x()') // => []
 */
export const directReadsIn = (before, after = '') => {
  let from = -1
  let source = ''
  for (const match of before.matchAll(/\{stdout:[\w$]+(?:,[\w$]+:[\w$]+)*\}=([\w$]+)/g)) {
    from = match.index + match[0].length
    source = match[1] ?? ''
  }
  if (from === -1) return []
  const text = before.slice(from) + after
  const escapedSource = source.replace(/\$/g, '\\$')
  const names = new Set()
  for (const match of text.matchAll(new RegExp(`(?<![\\w$.])${escapedSource}\\??\\.([A-Za-z_$][\\w$]*)(?![\\w$(])`, 'g'))) names.add(match[1])
  return [...names]
}

/**
 * Finds, in a file of any size, the text just before and just after each place a string stands.
 *
 * Reads the file in chunks, so a native binary of hundreds of megabytes is searched in a fraction of a second and a few
 * dozen megabytes of memory. Bytes are read as latin1: the strings looked for are ASCII.
 *
 * @param {string} file - The path to read.
 * @param {string} anchor - The text to look for.
 * @param {number} bytesBefore - How much of what stands before each place to hand back.
 * @param {number} bytesAfter - How much of what stands after each place to hand back.
 * @param {number} [chunkBytes] - How much each read takes; a test makes it small to put places across chunk edges.
 * @returns {Array<{ before: string; after: string }>} one pair per place the anchor stands: the text before it, ending with
 *   the anchor, and the text after it
 * @example
 * windowsAround('/usr/local/bin/claude', '(No output)', 8000, 2000).length // => 3
 */
export const windowsAround = (file, anchor, bytesBefore, bytesAfter, chunkBytes = READ_CHUNK_BYTES) => {
  const needle = Buffer.from(anchor, 'latin1')
  const windows = []
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const buffer = Buffer.alloc(bytesBefore + chunkBytes + needle.length + bytesAfter)
    // each pass reads one chunk, the `bytesBefore` ahead of it (the text before a place near the chunk's start) and one
    // needle past it (a place at the chunk's end)
    for (let start = 0; start < size; start += chunkBytes) {
      const from = Math.max(0, start - bytesBefore)
      const wanted = Math.min(buffer.length, size - from)
      let length = 0
      // a read of a regular file fills the buffer, but is allowed to return less
      while (length < wanted) {
        const got = fs.readSync(fd, buffer, length, wanted - length, from + length)
        if (got === 0) break
        length += got
      }
      const chunk = buffer.subarray(0, length)
      for (let at = chunk.indexOf(needle); at !== -1; at = chunk.indexOf(needle, at + 1)) {
        // a place belongs to the pass whose chunk it starts in
        if (from + at < start || from + at >= start + chunkBytes) continue
        windows.push({
          before: chunk.subarray(Math.max(0, at - bytesBefore), at + needle.length).toString('latin1'),
          after: chunk.subarray(at + needle.length, at + needle.length + bytesAfter).toString('latin1'),
        })
      }
    }
  } finally {
    fs.closeSync(fd)
  }
  return windows
}

/**
 * Finds, in a file of any size, the text just before each place a string stands.
 *
 * @param {string} file - The path to read.
 * @param {string} anchor - The text to look for.
 * @param {number} bytesBefore - How much of what stands before each place to hand back.
 * @param {number} [chunkBytes] - How much each read takes; a test makes it small to put places across chunk edges.
 * @returns {string[]} one text per place the anchor stands, each ending with the anchor
 * @example
 * windowsBefore('/usr/local/bin/claude', '(No output)', 8000).length // => 3
 */
export const windowsBefore = (file, anchor, bytesBefore, chunkBytes = READ_CHUNK_BYTES) =>
  windowsAround(file, anchor, bytesBefore, 0, chunkBytes).map(({ before }) => before)

/**
 * The part of the text after the anchor that is still the renderer's: up to where the next function or the module's exports
 * start. A heuristic: a function declared inside the renderer ends it early, and the check then reads less, never more.
 *
 * @param {string} after - The text after the anchor.
 * @returns {string} the text up to the next top-level function, or all of it
 * @example
 * untilNextFunction('x=1;return he}function other(t){s.hiddenRunFailure}') // => 'x=1;return he'
 */
export const untilNextFunction = after => {
  const end = after.search(/\}function [\w$]+\(|export\{/)
  return end === -1 ? after : after.slice(0, end)
}

/**
 * The fields the installed Claude Code's Bash result renderer reads.
 *
 * @param {string} bundle - The Claude Code binary, or its `cli.js`.
 * @returns {string[] | null} the field names it destructures, then the known ones it reads by property, or null when the
 *   renderer's statement was not found: its code changed shape, and the renderer is to be read by hand
 * @example
 * rendererFieldsOf('/Users/me/.local/share/claude/versions/2.1.335')
 * // => ['stdout', 'stderr', 'isImage', 'returnCodeInterpretation', 'noOutputExpected', 'backgroundTaskId', ...]
 */
export const rendererFieldsOf = bundle => {
  let found = null
  for (const { before, after } of windowsAround(bundle, RENDERER_ANCHOR, BYTES_BEFORE_ANCHOR, BYTES_AFTER_ANCHOR)) {
    if (!before.includes(RENDERER_COMPANION)) continue
    const fields = rendererFieldsIn(before)
    // other functions of the bundle show "(No output)" too and read fewer fields: the renderer is the reader of the most
    if (fields !== null && (found === null || fields.length > found.fields.length)) found = { fields, before, after }
  }
  if (found === null) return null
  const { fields, before, after } = found
  return [...fields, ...directReadsIn(before, untilNextFunction(after)).filter(field => !fields.includes(field))]
}

/**
 * Counts the keys of the Bash results in one transcript, adding them to `keys`.
 *
 * The file is opened here, with no link followed and with no wait for a writer, and checked on the descriptor: what stands
 * at the path now may not be what a walk found there (a link or a FIFO put in its place, or a folder above it swapped for a
 * link). A result counts when the call it answers is a Bash call of this transcript: other tools print a `stdout` too.
 *
 * @param {string} file - The transcript.
 * @param {Map<string, number>} keys - Where each key's count is added.
 * @param {string | null} [root] - The folder the walk started in: the file must be the regular file at its path under it.
 * @param {Map<string, unknown>} [samples] - Where the first value seen of each key is put, for {@link drawFields}.
 * @returns {Promise<number | null>} the Bash results the file held, or null when it was not read (gone, a link, not a regular
 *   file, not under `root`); a file that cannot be opened for another reason (no permission) is thrown
 * @example
 * await countKeysInTranscript('/Users/me/.claude/projects/p/s.jsonl', new Map()) // => 41
 */
export const countKeysInTranscript = async (file, keys, root = null, samples = new Map()) => {
  let handle
  try {
    handle = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0) | (fs.constants.O_NOFOLLOW ?? 0))
  } catch (error) {
    // gone since the walk, or a link in its place
    if (['ENOENT', 'ELOOP', 'ENOTDIR'].includes(error?.code)) return null
    throw error
  }
  try {
    const opened = await handle.stat()
    if (!opened.isFile()) return null
    // the path stays under the folder: no folder above it was swapped for a link since the walk
    try {
      const real = await fs.promises.realpath(file)
      if (root !== null && real !== path.join(await fs.promises.realpath(root), path.relative(root, file))) return null
    } catch {
      return null
    }
    let records = 0
    const bashCalls = new Set()
    const lines = createInterface({ input: handle.createReadStream({ autoClose: false }), crlfDelay: Infinity })
    for await (const line of lines) {
      const isCall = line.includes('"tool_use"') && line.includes('"Bash"')
      const isResult = line.includes('"toolUseResult"') && line.includes('"stdout"')
      // most rows are neither: skip them before parsing
      if (!isCall && !isResult) continue
      let row
      try {
        row = JSON.parse(line)
      } catch {
        continue
      }
      const content = Array.isArray(row?.message?.content) ? row.message.content : []
      if (isCall) for (const item of content) if (item?.type === 'tool_use' && item.name === 'Bash' && typeof item.id === 'string') bashCalls.add(item.id)
      const result = row?.toolUseResult
      if (!isResult || result === null || typeof result !== 'object' || Array.isArray(result) || typeof result.stdout !== 'string') continue
      if (!content.some(item => item?.type === 'tool_result' && bashCalls.has(item.tool_use_id))) continue
      records++
      for (const [key, value] of Object.entries(result)) {
        keys.set(key, (keys.get(key) ?? 0) + 1)
        // one value is enough to have Claude Code draw the field, and the rest stay out of memory
        if (!samples.has(key)) samples.set(key, value)
      }
    }
    return records
  } finally {
    await handle.close()
  }
}

/**
 * Counts the keys of the Bash results (the `toolUseResult` records that have a `stdout`) in recent session transcripts.
 *
 * Beside the names and counts, one value of each key is kept in memory for {@link drawFields}. None is printed.
 *
 * @param {string} projectsDir - Where the transcripts are, `~/.claude/projects`; searched whole, subagents' too.
 * @param {number} days - How far back, by the file's modification time.
 * @returns {Promise<{ files: number; records: number; keys: Map<string, number>; samples: Map<string, unknown>; unreadable: number }>}
 *   the transcripts read, the Bash results in them, how many results hold each key, one value of each key, and how many
 *   folders and files were there but could not be read (no permission): what they hold is not in the counts
 * @example
 * (await keysOfRecentResults('/Users/me/.claude/projects', 3)).keys.get('bashEditDiff') // => 2993
 */
export const keysOfRecentResults = async (projectsDir, days) => {
  const since = Date.now() - days * 86_400_000
  const files = []
  let unreadable = 0
  /**
   * @param {string} dir
   * @param {boolean} isRoot - The folder the scan started in: one that cannot be listed is the scan's failure, not a skip.
   */
  const walk = async (dir, isRoot) => {
    let entries
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch (error) {
      if (isRoot) throw error
      unreadable++
      return
    }
    for (const entry of entries) {
      const entryPath = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(entryPath, false)
      // a regular file only: a FIFO would hold the scan for ever, and a link may lead out of the folder
      else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        try {
          if ((await fs.promises.stat(entryPath)).mtimeMs >= since) files.push(entryPath)
        } catch {
          // gone since the listing
        }
      }
    }
  }
  await walk(projectsDir, true)
  const keys = new Map()
  const samples = new Map()
  let records = 0
  let filesRead = 0
  for (const file of files) {
    try {
      const found = await countKeysInTranscript(file, keys, projectsDir, samples)
      if (found === null) continue
      filesRead++
      records += found
    } catch {
      // there, and not readable: the report says so, and no source that was not read is called clean
      unreadable++
    }
  }
  return { files: filesRead, records, keys, samples, unreadable }
}

/**
 * The text inside the braces a header opens, up to the brace that closes them, so a search cannot run on into the next
 * declaration. Called by {@link groupContractIn}.
 *
 * @param {string} text - The text to search.
 * @param {RegExp} header - Matches the text up to and including the opening `{`.
 * @returns {string} the text between the braces; all that follows the header when they are not closed within 6000 characters;
 *   '' when the header is not there
 * @example
 * bodyAfter('type A = { a: 1 }; type B = { b: 2 }', /type A = \{/) // => ' a: 1 '
 */
export const bodyAfter = (text, header) => {
  const match = header.exec(text)
  if (match === null) return ''
  const start = match.index + match[0].length
  let depth = 1
  for (let at = start; at < text.length && at < start + 6000; at++) {
    if (text[at] === '{') depth++
    else if (text[at] === '}' && --depth === 0) return text.slice(start, at)
  }
  return text.slice(start, start + 6000)
}

/**
 * Checks the documented contract a grouped row depends on (docs/adr/0003) in the types Claude Code wrote for the mod.
 *
 * These are statements in the API's own documentation, not Claude Code's behaviour: they say whether the contract is
 * still written down, and a change in them is a reason to run a session with a group of reads and look (README).
 *
 * @param {string} types - The text of `claude-code/index.d.ts`.
 * @returns {Array<{ what: string; isKept: boolean }>} each statement and whether the types still make it
 * @example
 * groupContractIn(typesText)[0] // => { what: 'a ToolGroup event lists its calls', isKept: true }
 */
export const groupContractIn = types => {
  // the types are comments and code over many lines: read them as one line of words
  const flat = types.replace(/\s*\n\s*(?:\*\s*)?/g, ' ')
  return [
    { what: 'a ToolGroup event lists its calls (`calls`)', isKept: bodyAfter(flat, /ToolGroup: \{/).includes('calls: ReadonlyArray<ToolGroupCall>') },
    { what: 'each of those calls names its row (`tool_use_id`)', isKept: bodyAfter(flat, /export type ToolGroupCall = \{/).includes('tool_use_id?: string') },
    { what: "a group's rows draw their result inline, a standalone row's is its own ToolResult", isKept: /group's rows draw it inline; a standalone row's is its own `ToolResult`/.test(flat) },
  ]
}

/**
 * The Claude Code version an install names, read from where its files are: one of the last three parts of its path named
 * for the version (`.../versions/2.1.335`, `.../2.1.335/claude`, `.../2.1.335/bin/claude`), with the build's hash after it
 * or not (`2.1.350@1a2b3c`), or the `package.json` beside an npm install's `cli.js`. The inside of a macOS app
 * (`claude.app/Contents/MacOS/claude`) does not count as parts of the path. A version elsewhere in it (a Node prefix, a
 * home folder) is not taken. No program is run.
 *
 * @param {string} bundle - The path of the binary or `cli.js`, links followed.
 * @returns {string | null} the version, or null when the install does not name one
 * @example
 * versionOf('/Users/me/.local/share/claude/versions/2.1.335') // => '2.1.335'
 * versionOf('/Users/me/.local/share/claude/versions/bundles/2.1.350@1a2b3c/claude.app/Contents/MacOS/claude') // => '2.1.350'
 * versionOf('/opt/homebrew/Cellar/node/22.1.0/lib/node_modules/@anthropic-ai/claude-code/cli.js') // => version in its package.json, or null
 */
export const versionOf = bundle => {
  // a binary inside a macOS app stands three folders below what the install named: read the path from the app itself
  const place = bundle.replace(/(\.app)\/Contents\/MacOS\/[^/]+$/, '$1')
  const folder = path.dirname(place)
  for (const name of [path.basename(place), path.basename(folder), path.basename(path.dirname(folder))]) {
    const version = /^(\d+\.\d+\.\d+)(?:\.\w+|@[\w.-]+)?$/.exec(name)?.[1]
    if (version !== undefined) return version
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(path.dirname(bundle), 'package.json'), 'utf8'))
    if (manifest?.name === '@anthropic-ai/claude-code' && /^\d+\.\d+\.\d+$/.test(String(manifest.version))) return String(manifest.version)
  } catch {
    // no manifest beside it
  }
  return null
}

/**
 * The Claude Code version the types say they were written by: the engine writes it on their first line.
 *
 * @param {string} types - The text of `claude-code/index.d.ts`.
 * @returns {string | null} the version, or null when the text names none
 * @example
 * typesVersionOf('// Written by Claude Code 2.1.335.\n// Claude Code function hooks') // => '2.1.335'
 */
export const typesVersionOf = types => /^\/\/ Written by Claude Code (\d+\.\d+\.\d+)\./.exec(types)?.[1] ?? null

/**
 * Whether the types can be taken for the installed Claude Code's.
 *
 * The engine writes the types when the mod loads and names its Claude Code on their first line. Types of another one say
 * nothing about this one, and so do types that cannot be tied to it: for the default types, a version either side does not
 * name is not a pass. A file the person passed with `--types` is theirs: it is held to the installed version only when both
 * are named.
 *
 * @param {{ installed: string | null; writtenBy: string | null; isDefault: boolean }} versions - The installed Claude Code's
 *   version, the version the types name, and whether the types are the default file.
 * @returns {'ok' | 'other-version' | 'untied'} `ok`, the two named versions differ, or one is not named for the default types
 * @example
 * typesBinding({ installed: '2.1.335', writtenBy: '2.1.330', isDefault: true }) // => 'other-version'
 * typesBinding({ installed: null, writtenBy: '2.1.335', isDefault: true }) // => 'untied'
 */
export const typesBinding = ({ installed, writtenBy, isDefault }) => {
  if (installed !== null && writtenBy !== null) return installed === writtenBy ? 'ok' : 'other-version'
  return isDefault ? 'untied' : 'ok'
}

/**
 * Compares what the renderer reads and what records hold with the mod's table.
 *
 * @param {string[] | null} renderer - The fields the renderer reads, or null when it was not found.
 * @param {Map<string, number>} keys - The keys of recent results and how many hold each.
 * @returns {{ unknownRendererFields: string[]; unknownKeys: string[]; nowReadFields: string[]; unreadSiblings: string[] }} the
 *   renderer's fields the table does not know (one may be drawn as a row: it is the case this check is for), the keys of
 *   records it does not know, the fields the table lists as not read that the renderer now reads, and the sibling rows the
 *   renderer no longer reads (the hook would still ask Claude Code for them, and with nothing else drawn it draws "(No output)")
 * @example
 * compareWithTable(['stdout', 'hiddenRunFailure'], new Map([['stdout', 3]]))
 * // => { unknownRendererFields: [], unknownKeys: [], nowReadFields: ['hiddenRunFailure'], unreadSiblings: ['stderr', 'bashEditDiff', 'viewedImagePaths'] }
 */
export const compareWithTable = (renderer, keys) => ({
  unknownRendererFields: (renderer ?? []).filter(field => roleOf(field) === undefined),
  unknownKeys: [...keys.keys()].filter(key => roleOf(key) === undefined).sort(),
  // a field the table says nothing is drawn from, now read by the renderer: it may draw a row from it
  nowReadFields: (renderer ?? []).filter(field => roleOf(field) === 'notRead'),
  // a renderer that was found and no longer reads a sibling row the hook leaves to it
  unreadSiblings: renderer === null ? [] : BASH_RESULT_FIELDS.siblingRow.filter(field => !renderer.includes(field)),
})

/**
 * The transcript of a made-up session with one Bash call per result, for Claude Code to resume and draw.
 *
 * Called by {@link drawFields}. Each call prints `probe-<n>`, so what is drawn for it is found on the screen whatever the
 * field is called.
 *
 * @param {Array<Record<string, unknown>>} results - What each call's result holds beside its stdout.
 * @param {{ sessionId: string; cwd: string }} session - The session's id, and the folder it ran in.
 * @returns {string} the transcript's lines: one for the prompt, two for each call and its result, one for the last answer
 * @example
 * transcriptOf([{}, { stderr: 'text' }], { sessionId: '…', cwd: '/tmp/a' }).trim().split('\n').length // => 6
 */
export const transcriptOf = (results, { sessionId, cwd }) => {
  const rows = []
  let parentUuid = null
  const add = (type, message, more = {}) => {
    const uuid = randomUUID()
    rows.push(JSON.stringify({ parentUuid, isSidechain: false, type, message, uuid, timestamp: new Date(rows.length * 1000).toISOString(), userType: 'external', cwd, sessionId, version: '2.1.358', ...more }))
    parentUuid = uuid
  }
  const answer = (messageId, content) => ({ id: messageId, type: 'message', role: 'assistant', model: 'claude', content, stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } })
  add('user', { role: 'user', content: 'draw' })
  // a call for each result, so a row on the screen belongs to one field alone
  results.forEach((result, callIndex) => {
    const toolUseId = `toolu_probe${callIndex}`
    const stdout = `probe-${callIndex}`
    add('assistant', answer(`msg_${callIndex}`, [{ type: 'tool_use', id: toolUseId, name: 'Bash', input: { command: stdout } }]))
    add('user', { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content: stdout, is_error: false }] }, {
      toolUseResult: { stdout, stderr: '', interrupted: false, isImage: false, noOutputExpected: false, ...result },
    })
  })
  add('assistant', answer('msg_end', [{ type: 'text', text: DRAW_END }]))
  return `${rows.join('\n')}\n`
}

/**
 * What Claude Code drew for each call of a {@link transcriptOf} session, read from its screen.
 *
 * The first call holds nothing but a stdout: what is drawn for it is what a field that draws nothing looks like.
 *
 * @param {string} screen - The text of the screen.
 * @param {number} count - How many calls the session holds.
 * @returns {Array<'nothing' | 'row' | 'refused'> | null} per call, or null when the first one is not drawn as expected:
 *   - `nothing`: the stdout alone, as for the first call
 *   - `row`: something beside the stdout
 *   - `refused`: not even the stdout, as for a result with a value Claude Code does not accept
 * @example
 * drawnIn('⏺ Bash(probe-0)\n  ⎿  probe-0\n⏺ Bash(probe-1)\n  ⎿  probe-1\n  ⎿  text\n⏺ every field was drawn', 2) // => ['nothing', 'row']
 */
export const drawnIn = (screen, count) => {
  const lines = screen.split('\n').map(line => line.trim()).filter(line => line !== '')
  const end = lines.findIndex(line => line.includes(DRAW_END))
  const starts = Array.from({ length: count }, (_, callIndex) => lines.findIndex(line => line.includes(`Bash(probe-${callIndex})`)))
  // a screen still being drawn, or one that folds the calls, would show a row as missing
  if (end === -1 || starts.includes(-1)) return null
  // the rows between a call and the next one, with the call's own number taken out so that they compare
  const bodies = starts.map((start, callIndex) => lines.slice(start + 1, starts[callIndex + 1] ?? end).map(line => line.replace(`probe-${callIndex}`, 'probe')))
  const plain = bodies[0]
  // every call is compared with the first: when that one is not a lone stdout, no comparison holds
  if (plain.length !== 1 || !plain[0].endsWith('probe')) return null
  return bodies.map(body => {
    // the same as a lone stdout: the field drew nothing
    if (body.join('\n') === plain[0]) return 'nothing'
    // with the stdout there, what is left is the field's row; without it, Claude Code did not take the result at all
    return body.some(line => line.endsWith('probe')) ? 'row' : 'refused'
  })
}

/**
 * Has Claude Code draw a made-up session with one Bash call per field, and says which fields it drew a row from.
 *
 * Called by {@link main} when the renderer's code cannot be read. The session is resumed in a config folder of its own, so
 * no setting, plugin or hook of the person is loaded, and with an address that answers nothing, so nothing can be sent.
 * Verbose output is on: without it Claude Code may fold the calls into one row, and shows fewer rows under a stdout.
 *
 * The session holds values from the person's records, so its folder is deleted however this ends: at the end, on an error,
 * and when the script is told to stop (Ctrl-C, a closed terminal, SIGTERM). Only SIGKILL leaves it, readable by the person alone.
 *
 * @param {string} bundle - The Claude Code binary, which is run.
 * @param {Map<string, unknown>} samples - The fields to draw, each with one value.
 * @returns {Promise<Map<string, 'nothing' | 'row' | 'refused'>>} what {@link drawnIn} says of each field; rejects with the
 *   reason when nothing could be drawn (no tmux, a binary that does not run, a screen that is not as expected)
 * @example
 * (await drawFields('/Users/me/.local/share/claude/versions/2.1.358', new Map([['stderr', 'text']]))).get('stderr') // => 'row'
 */
export const drawFields = async (bundle, samples) => {
  fs.accessSync(bundle, fs.constants.X_OK)
  // a wrong --bundle, or another program called `claude`, is not to be run: Claude Code names this key in what it writes
  if (windowsAround(bundle, 'toolUseResult', 0, 0).length === 0) throw new Error('this program is not Claude Code, so it was not run')
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-claude-code-')))
  const server = path.basename(folder)
  let socket = ''
  const env = drawEnvironment(folder)
  const tmux = (/** @type {string[]} */ ...args) => run('tmux', ['-L', server, '-f', '/dev/null', ...args], { env, timeout: DRAW_TIMEOUT_MS })
  // ends the session and deletes what it left; nothing in it waits, so a signal's handler can run it too
  const cleanUp = () => {
    const tmuxNow = (/** @type {string[]} */ ...args) => spawnSync('tmux', ['-L', server, ...args], { env, encoding: 'utf8', timeout: DRAW_TIMEOUT_MS }).stdout ?? ''
    // killed while tmux still holds it, so its number cannot belong to another program, and before its folder goes: a
    // Claude Code that ends by itself writes there first
    for (const pid of tmuxNow('list-panes', '-a', '-F', '#{pane_pid}').split('\n').map(Number)) {
      // an empty line reads as 0, which would name this script's own group
      if (pid > 1) process.kill(pid, 'SIGKILL')
    }
    tmuxNow('kill-server')
    // a tmux server that has ended leaves its socket behind
    if (socket !== '') fs.rmSync(socket, { force: true })
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: DRAW_POLL_MS })
  }
  const stopSignals = /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])
  const onStop = (/** @type {NodeJS.Signals} */ signal) => {
    cleanUp()
    process.exit(128 + os.constants.signals[signal])
  }
  for (const signal of stopSignals) process.once(signal, onStop)
  try {
    const cwd = path.join(folder, 'project')
    const sessionId = randomUUID()
    const sessions = path.join(folder, 'config', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
    fs.mkdirSync(cwd)
    fs.mkdirSync(sessions, { recursive: true })
    fs.writeFileSync(path.join(folder, 'config', '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, theme: 'dark', projects: { [cwd]: { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true } } }))
    fs.writeFileSync(path.join(folder, 'config', 'settings.json'), JSON.stringify({ verbose: true, theme: 'dark' }))
    const results = [{}, ...[...samples].map(([field, value]) => ({ [field]: value }))]
    fs.writeFileSync(path.join(sessions, `${sessionId}.jsonl`), transcriptOf(results, { sessionId, cwd }))

    const rows = results.length * DRAW_ROWS_PER_FIELD + DRAW_ROWS_AROUND
    const started = await tmux('new-session', '-d', '-P', '-F', '#{socket_path}', '-x', String(DRAW_COLUMNS), '-y', String(rows), '-c', cwd, bundle, '--resume', sessionId)
    socket = started.stdout.trim()
    const deadline = Date.now() + DRAW_TIMEOUT_MS
    // read the screen until the session's last line is on it; a binary that ended took its tmux server with it, and is thrown
    while (Date.now() < deadline) {
      const drawn = drawnIn((await tmux('capture-pane', '-p')).stdout, results.length)
      // the first call holds no field, so a field's call is one further on
      if (drawn !== null) return new Map([...samples.keys()].map((field, fieldIndex) => [field, drawn[fieldIndex + 1]]))
      await new Promise(resolve => setTimeout(resolve, DRAW_POLL_MS))
    }
    throw new Error(`the made-up session was not on the screen after ${DRAW_TIMEOUT_MS / 1000} s`)
  } finally {
    cleanUp()
    for (const signal of stopSignals) process.off(signal, onStop)
  }
}

/**
 * The environment {@link drawFields} runs tmux and Claude Code in: what a terminal program needs, and nothing of the person's
 * Claude Code.
 *
 * @param {string} folder - The private temporary folder of the made-up session; its `config` stands in for `~/.claude`.
 * @returns {Record<string, string | undefined>} a few variables of the person's own (`PATH`, `HOME`, the temporary folders),
 *   and those that keep Claude Code in the folder and off the network
 * @example
 * drawEnvironment('/tmp/check-claude-code-a1').CLAUDE_CONFIG_DIR // => '/tmp/check-claude-code-a1/config'
 */
const drawEnvironment = (/** @type {string} */ folder) => ({
  ...Object.fromEntries(['PATH', 'HOME', 'USER', 'TMPDIR', 'TMUX_TMPDIR'].flatMap(name => (process.env[name] === undefined ? [] : [[name, process.env[name]]]))),
  LC_ALL: 'en_US.UTF-8',
  TERM: 'xterm-256color',
  SHELL: '/bin/sh',
  CLAUDE_CONFIG_DIR: path.join(folder, 'config'),
  ANTHROPIC_BASE_URL: 'http://127.0.0.1:9',
  ANTHROPIC_AUTH_TOKEN: 'none',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_AUTOUPDATER: '1',
})

/**
 * Compares the rows Claude Code drew with the mod's table. Called by {@link main}.
 *
 * @param {Map<string, 'nothing' | 'row' | 'refused'>} drawn - From {@link drawFields}.
 * @returns {{ newRows: string[]; goneRows: string[]; refused: string[] }} the fields a row is drawn from that the table does
 *   not list as one, the sibling rows no longer drawn, and the fields whose value Claude Code did not accept
 * @example
 * compareDrawingWithTable(new Map([['stderr', 'row'], ['gitOperation', 'row']]))
 * // => { newRows: ['gitOperation'], goneRows: [], refused: [] }
 */
export const compareDrawingWithTable = drawn => {
  const seenAs = (/** @type {string} */ look) => [...drawn.keys()].filter(field => drawn.get(field) === look)
  return {
    newRows: seenAs('row').filter(field => roleOf(field) !== 'siblingRow' && !ROWS_LEFT_OUT.has(field)),
    goneRows: seenAs('nothing').filter(field => roleOf(field) === 'siblingRow'),
    refused: seenAs('refused'),
  }
}

/**
 * The installed `claude`: the first executable of that name on the PATH, followed through its links.
 *
 * @param {NodeJS.ProcessEnv} [env] - The environment to read `PATH` (and, on Windows, `PATHEXT`) from.
 * @param {string} [platform] - The platform's name; a test gives another.
 * @returns {string | null} the path of the binary (or `cli.js`), or null when none is on the PATH
 * @example
 * installedClaude() // => '/Users/me/.local/share/claude/versions/2.1.335'
 */
export const installedClaude = (env = process.env, platform = process.platform) => {
  // Windows names an executable with a suffix (`claude.exe`) that the shell adds and file calls do not; a name with none
  // (a shell shim beside it) is not what the shell would run
  const suffixes = platform === 'win32' ? (env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean) : ['']
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    for (const suffix of suffixes) {
      const candidate = path.join(dir, `claude${suffix}`)
      try {
        fs.accessSync(candidate, fs.constants.X_OK)
        if (fs.statSync(candidate).isFile()) return fs.realpathSync(candidate)
      } catch {
        // not here
      }
    }
  }
  return null
}

/**
 * Reads the command line: `--days`, `--bundle`, `--projects`, `--types`.
 *
 * @param {string[]} argv - The arguments after the script's name.
 * @param {NodeJS.ProcessEnv} [env] - Where `CLAUDE_CONFIG_DIR` is read from: the folder Claude Code keeps its sessions in.
 * @returns {{ days: number; bundle: string | null; projects: string; types: string; isTypesDefault: boolean }} the settings, defaulted
 */
export const readArguments = (argv, env = process.env) => {
  const settings = {
    days: 3,
    bundle: /** @type {string | null} */ (null),
    projects: path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'),
    types: path.join(PLUGIN_ROOT, '.claude-plugin', 'types', 'claude-code', 'index.d.ts'),
    isTypesDefault: true,
  }
  for (let n = 0; n < argv.length; n += 2) {
    const value = argv[n + 1]
    if (value === undefined) throw new Error(`${argv[n]} needs a value`)
    if (argv[n] === '--days') settings.days = Number(value)
    else if (argv[n] === '--bundle') settings.bundle = value
    else if (argv[n] === '--projects') settings.projects = value
    else if (argv[n] === '--types') {
      settings.types = value
      settings.isTypesDefault = false
    }
    else throw new Error(`unknown argument ${argv[n]}`)
  }
  if (!(settings.days > 0)) throw new Error('--days is a number of days above 0')
  return settings
}

/**
 * A name as the report prints it: plain characters only, and short. Key names come from files this script does not control,
 * and a name with a newline or an escape sequence would forge a line of the report.
 *
 * @param {string} name - A field name, a key or a path.
 * @param {number} [max] - Where to cut it: 40 for a name, more for a path.
 * @returns {string} the name with every character outside printable ASCII shown as `?`, cut at `max`
 * @example
 * printable('bad\u001b[2Jkey') // => 'bad?[2Jkey'
 */
const printable = (name, max = 40) => name.replace(/[^\x20-\x7e]/g, '?').slice(0, max)

/** What each role of the table is called in the report. */
const ROLE_TEXT = {
  colours: 'the text this mod colours',
  siblingRow: 'a row Claude Code draws under it',
  drawnWhole: 'Claude Code draws the whole result',
  noRow: 'read, but adds no row under a stdout',
  notRead: 'nothing is drawn from it',
}

/** What a field's call looked like on the screen, as the report says it. */
const DRAWN_TEXT = { nothing: 'nothing', row: 'a row', refused: 'not drawn' }

/**
 * Runs the check and prints its report.
 *
 * @param {string[]} argv - The arguments after the script's name.
 * @returns {Promise<number>} the exit code: 0 nothing new, 1 something to look at, 2 a source could not be read
 */
const main = async argv => {
  const settings = readArguments(argv)
  let needsLook = false
  let isInconclusive = false
  const say = (/** @type {string} */ text = '') => console.log(text)

  // --- the renderer in the installed Claude Code
  const bundle = settings.bundle ?? installedClaude()
  // read from where the install keeps its files, never by running a program
  const installed = bundle === null ? null : versionOf(bundle)
  say(`Claude Code ${installed ?? 'unknown version'}: ${printable(bundle ?? 'not found on the PATH (pass --bundle)', 300)}`)
  let renderer = null
  let bundleError = null
  try {
    renderer = bundle === null ? null : rendererFieldsOf(bundle)
  } catch (error) {
    bundleError = error
  }
  if (bundle === null) {
    // with no Claude Code to look at, the records and the types alone cannot say "nothing new"
    isInconclusive = true
    say('Bash result renderer: NOT CHECKED, no Claude Code to read.')
  } else if (bundleError !== null) {
    // one source that cannot be read leaves the others to be checked
    isInconclusive = true
    say(`Bash result renderer: could not read the bundle: ${printable(String(bundleError), 300)}`)
  } else if (renderer === null) {
    say('Bash result renderer: its code cannot be read from the bundle (Claude Code is compiled). What it draws is checked below.')
  } else {
    say(`Bash result renderer reads ${renderer.length} fields:`)
    for (const field of renderer) {
      const role = roleOf(field)
      say(`  ${role === undefined ? 'NEW ' : role === 'notRead' ? 'READ' : 'ok  '} ${printable(field).padEnd(32)} ${role === undefined ? 'not in bash-result-fields.mjs' : ROLE_TEXT[role]}`)
    }
  }

  // --- the records of recent sessions
  say()
  let keys = new Map()
  let samples = new Map()
  try {
    const found = await keysOfRecentResults(settings.projects, settings.days)
    keys = found.keys
    samples = found.samples
    say(`Records: ${found.records} Bash results with a stdout, in ${found.files} transcripts of the last ${settings.days} days (${printable(settings.projects, 300)})`)
    if (found.records === 0) {
      isInconclusive = true
      say('  none found: widen --days, or pass --projects')
    }
    if (found.unreadable > 0) {
      // what an unreadable folder or file holds may be the only record of a change
      isInconclusive = true
      say(`  ${found.unreadable} folders or files could not be read (no permission): what they hold is not counted`)
    }
    for (const [key, count] of [...keys].sort((a, b) => b[1] - a[1]).slice(0, 60)) {
      const role = roleOf(key)
      say(`  ${role === undefined ? 'NEW ' : 'ok  '} ${printable(key).padEnd(32)} ${String(count).padStart(7)}  ${role === undefined ? 'not in bash-result-fields.mjs' : ROLE_TEXT[role]}`)
    }
  } catch (error) {
    isInconclusive = true
    say(`Records: could not read ${printable(settings.projects, 300)}: ${printable(String(error), 300)}`)
  }

  // --- the rows Claude Code draws, when the code that draws them could not be read (a compiled one)
  let drawing = { newRows: /** @type {string[]} */ ([]), goneRows: /** @type {string[]} */ ([]), refused: /** @type {string[]} */ ([]) }
  if (bundle !== null && bundleError === null && renderer === null) {
    say()
    // the stdout is in every call, and a field that leaves the whole result to Claude Code needs no row of its own
    const isDrawnAlone = (/** @type {string} */ field) => !['colours', 'drawnWhole'].includes(roleOf(field) ?? '')
    const fields = new Map([...samples, ...Object.entries(FIELD_SAMPLES)].filter(([field]) => isDrawnAlone(field)))
    try {
      const drawn = await drawFields(bundle, fields)
      drawing = compareDrawingWithTable(drawn)
      say(`Rows Claude Code draws under a stdout, from a made-up session with one call for each of ${fields.size} fields (nothing was sent):`)
      for (const field of fields.keys()) {
        const mark = drawing.newRows.includes(field) ? 'NEW ' : drawing.goneRows.includes(field) ? 'GONE' : drawing.refused.includes(field) ? '??  ' : 'ok  '
        say(`  ${mark} ${printable(field).padEnd(32)} ${DRAWN_TEXT[drawn.get(field) ?? 'refused']}${ROWS_LEFT_OUT.has(field) ? ' (known, left out: docs/adr/0002)' : ''}`)
      }
      // a result that was not drawn says nothing of its field, neither that it draws a row nor that it does not
      if (drawing.refused.length > 0) {
        isInconclusive = true
        say(`  Claude Code drew nothing for a result with ${drawing.refused.map(name => printable(name)).join(', ')}: it does not accept the value. Look at one in a session.`)
      }
    } catch (error) {
      isInconclusive = true
      say(`Rows Claude Code draws: NOT SEEN, ${printable(String(error), 300)} (the check needs tmux on the PATH and a claude that runs): look by hand, as docs/adr/0002 says.`)
    }
  }

  // --- the group contract, as the API's types write it
  say()
  if (!fs.existsSync(settings.types)) {
    // a check that did not run cannot say "nothing new"
    isInconclusive = true
    say(`Group contract: NOT CHECKED, no types at ${printable(settings.types, 300)} (load the mod once with claude --plugin-dir, or pass --types)`)
  } else {
    let types = null
    try {
      types = fs.readFileSync(settings.types, 'utf8')
    } catch (error) {
      isInconclusive = true
      say(`Group contract: NOT CHECKED, could not read ${printable(settings.types, 300)}: ${printable(String(error), 300)}`)
    }
    const writtenBy = types === null ? null : typesVersionOf(types)
    const binding = typesBinding({ installed, writtenBy, isDefault: settings.isTypesDefault })
    if (types === null) {
      // said above
    } else if (binding === 'other-version') {
      // types of another Claude Code say nothing about this one: the mod rewrites them when it is loaded
      isInconclusive = true
      say(`Group contract: NOT CHECKED, the types were written by Claude Code ${writtenBy} and the installed one is ${installed} (load the mod once with claude --plugin-dir to write them again)`)
    } else if (binding === 'untied') {
      isInconclusive = true
      say(`Group contract: NOT CHECKED, the types cannot be tied to the installed Claude Code (installed: ${installed ?? 'no version in its path'}, types written by: ${writtenBy ?? 'none named'}): pass --bundle with a path that names its version, or --types FILE`)
    } else {
      say('Group contract (docs/adr/0003), as the API types write it:')
      for (const { what, isKept } of groupContractIn(types)) {
        say(`  ${isKept ? 'ok  ' : 'GONE'} ${what}`)
        if (!isKept) needsLook = true
      }
    }
  }

  // --- the verdict
  const { unknownRendererFields, unknownKeys, nowReadFields, unreadSiblings } = compareWithTable(renderer, keys)
  say()
  if (unknownRendererFields.length > 0 || nowReadFields.length > 0) {
    needsLook = true
    say(`LOOK: the renderer reads ${[...unknownRendererFields, ...nowReadFields].map(name => printable(name)).join(', ')}, which this mod does not treat as drawn.`)
    say('  If Claude Code draws a row from it under the stdout: add it to `siblingRow` in bash-result-fields.mjs and to colourableResult in hooks/register.tsx, so the block keeps that row.')
    say('  If it draws nothing under a non-empty stdout: put it in `noRow`. (Embedding Claude Code\'s drawing for a field that draws nothing makes it draw "(No output)".)')
  }
  // the case the check is for: a coloured block would drop this row
  if (drawing.newRows.length > 0) {
    needsLook = true
    say(`LOOK: Claude Code draws a row from ${drawing.newRows.map(name => printable(name)).join(', ')}, which a coloured block would drop. Add it to \`siblingRow\` in bash-result-fields.mjs and to colourableResult in hooks/register.tsx.`)
  }
  // the hook asks for a row that is no longer there
  if (drawing.goneRows.length > 0) {
    needsLook = true
    say(`LOOK: Claude Code no longer draws a row from ${drawing.goneRows.join(', ')}. The hook still asks it to under a coloured block, and with nothing else to draw it draws "(No output)": take the field out of \`siblingRow\` and out of colourableResult.`)
  }
  if (unreadSiblings.length > 0) {
    needsLook = true
    say(`LOOK: the renderer no longer reads ${unreadSiblings.join(', ')} (or its code changed shape: read it by hand). The hook still asks Claude Code to draw those rows under a coloured block, and with nothing else to draw it draws "(No output)": take the field out of \`siblingRow\` and out of colourableResult.`)
  }
  if (unknownKeys.length > 0) {
    needsLook = true
    say(`LOOK: records hold ${unknownKeys.slice(0, 20).map(name => printable(name)).join(', ')}${unknownKeys.length > 20 ? `, and ${unknownKeys.length - 20} more` : ''}, which bash-result-fields.mjs does not list. If nothing is drawn from them above, add them to \`notRead\`.`)
  }
  if (!needsLook && !isInconclusive) say('Nothing new: every field a row is drawn from and every key the records hold is in bash-result-fields.mjs.')
  if (isInconclusive) say('Inconclusive: a source above could not be read.')

  return needsLook ? 1 : isInconclusive ? 2 : 0
}

/**
 * Whether this file is the script node was started with, by their real paths: through a link to the folder (`/tmp` on macOS is
 * one) the two URLs differ though the file is the same, and a check that did not run must not look like one that passed.
 *
 * @returns {boolean} true when run as a script, false when a test or another module imported it
 */
const isRunAsScript = () => {
  try {
    return process.argv[1] !== undefined && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

// run as a script, not when a test imports its functions
if (isRunAsScript()) {
  main(process.argv.slice(2)).then(
    code => {
      process.exitCode = code
    },
    error => {
      console.error(printable(String(error), 300))
      process.exitCode = 2
    },
  )
}
