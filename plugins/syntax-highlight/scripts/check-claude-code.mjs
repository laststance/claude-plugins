// Run after a Claude Code upgrade (README, "After a Claude Code upgrade"; docs/adr/0002 and 0003): checks that the rows
// this mod leaves to Claude Code are still the ones Claude Code draws. Read only: it reads the installed Claude Code,
// recent session transcripts and the mod's own files, writes nothing, and prints the names of fields and their counts,
// never the contents of a record. It is a tool of one person on their own machine: the transcripts folder is theirs, and
// a file in it is opened with no link followed and checked to be the regular file at its path under that folder.
//
//   node plugins/syntax-highlight/scripts/check-claude-code.mjs [--days 3] [--bundle <claude binary or cli.js>]
//                                                               [--projects <dir>] [--types <claude-code/index.d.ts>]
//
// Exit code 0: nothing new. 1: something needs a look (a field this mod does not know, or a documented contract that
// changed). 2: a source could not be read, so the check says nothing (the renderer was not found in the bundle, there
// were no records, or the types are missing or were written by another Claude Code): read the renderer by hand, as
// docs/adr/0002 says. When both hold, 1 is the code: a change found is not hidden by a source that was not read.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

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
 * @returns {Promise<number | null>} the Bash results the file held, or null when it was not read (gone, a link, not a regular
 *   file, not under `root`); a file that cannot be opened for another reason (no permission) is thrown
 * @example
 * await countKeysInTranscript('/Users/me/.claude/projects/p/s.jsonl', new Map()) // => 41
 */
export const countKeysInTranscript = async (file, keys, root = null) => {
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
      for (const key of Object.keys(result)) keys.set(key, (keys.get(key) ?? 0) + 1)
    }
    return records
  } finally {
    await handle.close()
  }
}

/**
 * Counts the keys of the Bash results (the `toolUseResult` records that have a `stdout`) in recent session transcripts.
 *
 * Only key names and counts are kept: nothing a record holds is stored or printed.
 *
 * @param {string} projectsDir - Where the transcripts are, `~/.claude/projects`; searched whole, subagents' too.
 * @param {number} days - How far back, by the file's modification time.
 * @returns {Promise<{ files: number; records: number; keys: Map<string, number>; unreadable: number }>} the transcripts read,
 *   the Bash results in them, how many results hold each key, and how many folders and files were there but could not be
 *   read (no permission): what they hold is not in the counts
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
  let records = 0
  let filesRead = 0
  for (const file of files) {
    try {
      const found = await countKeysInTranscript(file, keys, projectsDir)
      if (found === null) continue
      filesRead++
      records += found
    } catch {
      // there, and not readable: the report says so, and no source that was not read is called clean
      unreadable++
    }
  }
  return { files: filesRead, records, keys, unreadable }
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
 * for the version (`.../versions/2.1.335`, `.../2.1.335/claude`, `.../2.1.335/bin/claude`), or the `package.json` beside
 * an npm install's `cli.js`. A version elsewhere in the path (a Node prefix, a home folder) is not taken. No program is run.
 *
 * @param {string} bundle - The path of the binary or `cli.js`, links followed.
 * @returns {string | null} the version, or null when the install does not name one
 * @example
 * versionOf('/Users/me/.local/share/claude/versions/2.1.335') // => '2.1.335'
 * versionOf('/opt/homebrew/Cellar/node/22.1.0/lib/node_modules/@anthropic-ai/claude-code/cli.js') // => version in its package.json, or null
 */
export const versionOf = bundle => {
  const folder = path.dirname(bundle)
  for (const name of [path.basename(bundle), path.basename(folder), path.basename(path.dirname(folder))]) {
    const version = /^(\d+\.\d+\.\d+)(?:\.\w+)?$/.exec(name)?.[1]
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
  notRead: 'not read by the renderer',
}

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
  if (bundleError !== null) {
    // one source that cannot be read leaves the others to be checked
    isInconclusive = true
    say(`Bash result renderer: could not read the bundle: ${printable(String(bundleError), 300)}`)
  } else if (renderer === null) {
    isInconclusive = true
    say('Bash result renderer: NOT FOUND in the bundle. Its code changed shape: read it by hand (docs/adr/0002) and compare with bash-result-fields.mjs.')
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
  try {
    const found = await keysOfRecentResults(settings.projects, settings.days)
    keys = found.keys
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
  if (unreadSiblings.length > 0) {
    needsLook = true
    say(`LOOK: the renderer no longer reads ${unreadSiblings.join(', ')} (or its code changed shape: read it by hand). The hook still asks Claude Code to draw those rows under a coloured block, and with nothing else to draw it draws "(No output)": take the field out of \`siblingRow\` and out of colourableResult.`)
  }
  if (unknownKeys.length > 0) {
    needsLook = true
    say(`LOOK: records hold ${unknownKeys.slice(0, 20).map(name => printable(name)).join(', ')}${unknownKeys.length > 20 ? `, and ${unknownKeys.length - 20} more` : ''}, which bash-result-fields.mjs does not list. If the renderer does not read them above, add them to \`notRead\`.`)
  }
  if (!needsLook && !isInconclusive) say('Nothing new: every field the renderer reads and every key the records hold is in bash-result-fields.mjs.')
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
