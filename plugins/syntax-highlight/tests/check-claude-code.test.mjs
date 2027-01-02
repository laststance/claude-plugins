// scripts/check-claude-code.mjs reads files on the machine, which `claude plugin test` cannot, so these run under Node's own
// test runner: node --test plugins/syntax-highlight/tests/check-claude-code.test.mjs
// Everything it reads here is made up in a folder of its own: no real transcript or Claude Code install is touched.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  bodyAfter,
  compareDrawingWithTable,
  compareWithTable,
  countKeysInTranscript,
  directReadsIn,
  drawnIn,
  groupContractIn,
  installedClaude,
  keysOfRecentResults,
  readArguments,
  rendererFieldsIn,
  rendererFieldsOf,
  typesBinding,
  typesVersionOf,
  untilNextFunction,
  versionOf,
  windowsAround,
  windowsBefore,
} from '../scripts/check-claude-code.mjs'

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'check-claude-code.mjs')
const WORKDIR = fs.mkdtempSync(path.join(os.tmpdir(), 'syntax-highlight-check-'))
after(() => fs.rmSync(WORKDIR, { recursive: true, force: true }))

/** The fields a made-up renderer destructures: the ten this mod knows, in the order Claude Code 2.1.335 reads them. */
const KNOWN_FIELDS = ['stdout', 'stderr', 'isImage', 'returnCodeInterpretation', 'noOutputExpected', 'backgroundTaskId', 'bashEditDiff', 'persistedOutputPath', 'persistedOutputSize', 'viewedImagePaths']

/**
 * A made-up bundle: other code, a first "(No output)" in a place that is not the renderer, then a renderer-shaped
 * function (a destructuring of `fields`, a "Running in the background" row and its "(No output)") and more code.
 *
 * @param fields - The fields the made-up renderer destructures.
 * @returns the file's text
 */
const bundleReading = fields => {
  const destructured = fields.map((field, n) => `${field}:v${n}`).join(',')

  return [
    'function other(){return"(No output)"}',
    `function R(t){let l=E(62),{content:s}=t,{${destructured}}=s,p=v0===void 0?"":v0;return v5?e(U,{children:["Running in the background"]}):v3||(v4?"Done":"(No output)")}`,
    'export{R};',
  ].join('\n')
}

/**
 * Writes a file in the work folder.
 *
 * @param name - The path inside the work folder.
 * @param text - What to write.
 * @returns the file's absolute path
 */
const write = (name, text) => {
  const file = path.join(WORKDIR, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)

  return file
}

const HAS_TMUX = spawnSync('tmux', ['-V']).status === 0

/**
 * Writes a stand-in for a compiled Claude Code: a program that holds no renderer code, and that draws the session it is
 * told to resume as Claude Code does, a call's row and its stdout, then a row for each field it draws one from.
 *
 * Called by the tests of a compiled Claude Code, which pass its path to the script as `--bundle`; the script runs it in tmux.
 *
 * @param name - The path inside the work folder.
 * @param drawing - `rows`: the fields it draws a row from. `refuses`: the fields for which it draws no result at all.
 * @returns the program's path
 * @example
 * writeCompiledClaude('a/versions/2.1.358', { rows: ['stderr'] }) // => '<work folder>/a/versions/2.1.358', executable
 */
const writeCompiledClaude = (name, { rows, refuses = [] }) => {
  const program = write(name, [
    '#!/usr/bin/env node',
    "const fs = require('node:fs')",
    "const projects = process.env.CLAUDE_CONFIG_DIR + '/projects/'",
    "const folder = projects + fs.readdirSync(projects)[0] + '/'",
    "for (const line of fs.readFileSync(folder + process.argv[3] + '.jsonl', 'utf8').trim().split('\\n')) {",
    '  const { message, toolUseResult } = JSON.parse(line)',
    '  const block = message.content[0]',
    "  if (block.type === 'tool_use') console.log('\\n⏺ Bash(' + block.input.command + ')')",
    "  if (block.type === 'text') console.log('\\n⏺ ' + block.text)",
    `  if (toolUseResult === undefined || ${JSON.stringify(refuses)}.some(field => toolUseResult[field])) continue`,
    "  console.log('  ⎿  ' + toolUseResult.stdout)",
    `  for (const field of ${JSON.stringify(rows)}) if (toolUseResult[field]) console.log('  ⎿  a row')`,
    '}',
    'setTimeout(() => {}, 60_000)',
  ].join('\n'))
  fs.chmodSync(program, 0o755)

  return program
}

/**
 * Tells whether a process has ended.
 *
 * Why it exists: a process that has ended keeps its id until its parent collects it, and `process.kill(pid, 0)` still finds
 * it. When the parent has ended too, the system's first process has to collect it, and in a container that can be a program
 * that never does. The test of a check stopped with Ctrl-C calls it for the stand-in, whose parent is the tmux the check ends.
 *
 * @param pid - The process's id.
 * @returns true when no process has this id, or when Linux shows it in state `Z`: ended, not collected
 * @example
 * hasEnded(process.pid) // => false
 */
const hasEnded = pid => {
  try {
    process.kill(pid, 0)
  } catch (error) {
    return error.code === 'ESRCH'
  }
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')

    // the state stands after the program's name, which is in parentheses and can hold some itself
    return stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z')
  } catch {
    // macOS has no /proc, and on Linux the process can be collected between the two questions: then the next call tells
    return false
  }
}

/** The fields Claude Code 2.1.358 draws a row from with Verbose output on. */
const ROWS_OF_2_1_358 = ['stderr', 'bashEditDiff', 'viewedImagePaths', 'persistedOutputPath']

let rowCount = 0

/**
 * Two made-up transcript rows: a call of a tool, and the result it got, which holds these keys.
 *
 * @param keys - The keys of the result.
 * @param tool - The tool that was called.
 * @returns the two rows, as lines of a transcript
 */
const resultRow = (keys, tool = 'Bash') => {
  const id = `toolu_${++rowCount}`
  const call = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: tool, input: {} }] } })
  const result = JSON.stringify({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id }] },
    toolUseResult: Object.fromEntries(keys.map(key => [key, key === 'stdout' || key === 'stderr' ? 'some text' : false])),
  })

  return `${call}\n${result}`
}

/** The types text a mod gets, cut to the three statements the check reads. */
const TYPES_WITH_GROUP_CONTRACT = [
  '      ToolGroup: {',
  '          /** In the order the model made them. */',
  '          calls: ReadonlyArray<ToolGroupCall>;',
  '      };',
  '  export type ToolGroupCall = {',
  '      /** The id `tool.call` carried for this call. */',
  '      tool_use_id?: string;',
  '  };',
  '           * the model read (an `isInterrupted` call: the abort\'s own). An expanded',
  '           * group\'s rows draw it inline; a standalone row\'s is its own `ToolResult`.',
].join('\n')

/**
 * Runs the script as a command.
 *
 * @param args - Its arguments.
 * @param env - Its environment: the test's own unless a test gives it a PATH of its own.
 * @returns its exit code and what it printed
 */
const runScript = (args, env = process.env) => {
  const done = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', timeout: 30_000, env })

  return { code: done.status, out: done.stdout, err: done.stderr }
}

test('the fields a renderer destructures are read from its code, whatever its variables are called', () => {
  // Arrange
  const text = 'function ee(t){return t}function Y(t){let {stdout:c,stderr:P,bashEditDiff:m,viewedImagePaths:W}=s,p=1}function z(){}'

  // Act
  const fields = rendererFieldsIn(text)

  // Assert
  assert.deepEqual(fields, ['stdout', 'stderr', 'bashEditDiff', 'viewedImagePaths'])
})

test('text with no such destructuring says so with null instead of an empty list', () => {
  // Arrange
  const text = 'function Y(t){return t.stdout+t.stderr}'

  // Act
  const fields = rendererFieldsIn(text)

  // Assert
  assert.equal(fields, null)
})

test('a place that stands across the edge of two reads is found once, with the text before it', () => {
  // Arrange: "NEEDLE" starts three bytes before a 10-byte chunk's end, and another stands inside the first chunk
  const file = write('chunks.bin', 'AAAAAAANEEDLEBBBBBBBBBBBBBBNEEDLE')

  // Act
  const windows = windowsBefore(file, 'NEEDLE', 5, 10)

  // Assert
  assert.deepEqual(windows, ['AAAAANEEDLE', 'BBBBBNEEDLE'])
})

test('the renderer is the one with a "Running in the background" row before its "(No output)", not the first mention', () => {
  // Arrange
  const bundle = write('bundle.js', bundleReading(KNOWN_FIELDS))

  // Act
  const fields = rendererFieldsOf(bundle)

  // Assert
  assert.deepEqual(fields, KNOWN_FIELDS)
})

test('a bundle with no such renderer gives null, not the fields of some other code', () => {
  // Arrange
  const bundle = write('no-renderer.js', 'function other(){return"(No output)"}function Y(t){let {stdout:c,stderr:P}=s}')

  // Act
  const fields = rendererFieldsOf(bundle)

  // Assert
  assert.equal(fields, null)
})

test('the keys of recent Bash results are counted, and only those that have a stdout', async () => {
  // Arrange: two transcripts (one in a subfolder), a line that is no JSON, a record with no stdout, a string record,
  // and a transcript older than the window
  const projects = path.join(WORKDIR, 'projects-count')
  write('projects-count/a/session.jsonl', [resultRow(['stdout', 'stderr']), 'not json at all "toolUseResult" "stdout"', JSON.stringify({ type: 'user', toolUseResult: 'a string' }), JSON.stringify({ type: 'user', toolUseResult: { stderr: 'x' } })].join('\n'))
  write('projects-count/a/subagents/agent.jsonl', [resultRow(['stdout', 'stderr', 'bashEditDiff']), resultRow(['stdout', 'stderr'])].join('\n'))
  const old = write('projects-count/b/old.jsonl', resultRow(['stdout', 'oldOnlyKey']))
  fs.utimesSync(old, new Date('2020-01-01'), new Date('2020-01-01'))

  // Act
  const found = await keysOfRecentResults(projects, 3)

  // Assert
  assert.equal(found.files, 2)
  assert.equal(found.records, 3)
  assert.deepEqual([...found.keys].sort(), [['bashEditDiff', 1], ['stderr', 3], ['stdout', 3]])
})

test('a field the table does not know, and a field it lists as not read that the renderer now reads, are both reported', () => {
  // Arrange
  const renderer = ['stdout', 'brandNewRow', 'gitOperation', 'bashEditDiff']
  const keys = new Map([['stdout', 9], ['zzUnknownKey', 1], ['aaUnknownKey', 2], ['stderr', 9]])

  // Act
  const found = compareWithTable(renderer, keys)

  // Assert
  assert.deepEqual(found, {
    unknownRendererFields: ['brandNewRow'],
    unknownKeys: ['aaUnknownKey', 'zzUnknownKey'],
    nowReadFields: ['gitOperation'],
    unreadSiblings: ['stderr', 'viewedImagePaths'],
  })
})

test('the group contract is kept while the types still say it, whatever the comment line breaks', () => {
  // Arrange
  const rewrapped = TYPES_WITH_GROUP_CONTRACT.replace("group's rows draw it inline; a standalone", "group's rows draw it\n           * inline; a standalone")

  // Act
  const original = groupContractIn(TYPES_WITH_GROUP_CONTRACT).map(statement => statement.isKept)
  const reflowed = groupContractIn(rewrapped).map(statement => statement.isKept)

  // Assert
  assert.deepEqual(original, [true, true, true])
  assert.deepEqual(reflowed, [true, true, true])
})

test('each statement of the group contract is reported gone once the types stop making it', () => {
  // Arrange: ToolGroup no longer lists calls, a call has no id, and the line about inline results is gone
  const types = ['      ToolGroup: {', '          isActive: boolean;', '      };', '  export type ToolGroupCall = {', '      tool: string;', '  };'].join('\n')

  // Act
  const kept = groupContractIn(types).map(statement => statement.isKept)

  // Assert
  assert.deepEqual(kept, [false, false, false])
})

test('with nothing new in the renderer, the records or the types the script exits 0', () => {
  // Arrange
  const bundle = write('cli-ok/bundle.js', bundleReading(KNOWN_FIELDS))
  const projects = path.join(WORKDIR, 'cli-ok/projects')
  write('cli-ok/projects/s.jsonl', [resultRow(['stdout', 'stderr', 'interrupted', 'isImage', 'noOutputExpected']), resultRow(['stdout', 'stderr', 'bashEditDiff', 'gitOperation'])].join('\n'))
  const types = write('cli-ok/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 0, done.out + done.err)
  assert.match(done.out, /Bash result renderer reads 10 fields/)
  assert.match(done.out, /Records: 2 Bash results with a stdout/)
  assert.match(done.out, /Nothing new/)
})

test('a field the renderer starts reading makes the script exit 1 and name it, with what to do', () => {
  // Arrange: the renderer reads one field more than this mod knows
  const bundle = write('cli-new-field/bundle.js', bundleReading([...KNOWN_FIELDS, 'someNewRow']))
  const projects = path.join(WORKDIR, 'cli-new-field/projects')
  write('cli-new-field/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-new-field/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 1, done.out + done.err)
  assert.match(done.out, /NEW\s+someNewRow/)
  assert.match(done.out, /LOOK: the renderer reads someNewRow/)
  assert.match(done.out, /colourableResult/)
})

test('a key in the records that the table does not list makes the script exit 1 and name it', () => {
  // Arrange
  const bundle = write('cli-new-key/bundle.js', bundleReading(KNOWN_FIELDS))
  const projects = path.join(WORKDIR, 'cli-new-key/projects')
  write('cli-new-key/projects/s.jsonl', resultRow(['stdout', 'stderr', 'someNewKey']))
  const types = write('cli-new-key/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 1, done.out + done.err)
  assert.match(done.out, /NEW\s+someNewKey/)
  assert.match(done.out, /LOOK: records hold someNewKey/)
})

test('a renderer that can neither be read nor seen drawing makes the script exit 2, and says to look by hand', () => {
  // Arrange: a bundle with no renderer in it, which is no program either
  const bundle = write('cli-lost/bundle.js', 'function other(){return"(No output)"}')
  const projects = path.join(WORKDIR, 'cli-lost/projects')
  write('cli-lost/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-lost/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 2, done.out + done.err)
  assert.match(done.out, /Rows Claude Code draws: NOT SEEN, .*look by hand/)
  assert.match(done.out, /Inconclusive/)
})

test('no records in the window makes the script exit 2 instead of passing on nothing', () => {
  // Arrange
  const bundle = write('cli-empty/bundle.js', bundleReading(KNOWN_FIELDS))
  const projects = path.join(WORKDIR, 'cli-empty/projects')
  fs.mkdirSync(projects, { recursive: true })
  const types = write('cli-empty/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 2, done.out + done.err)
  assert.match(done.out, /none found: widen --days/)
})

test('a new renderer field is still exit 1 when no records could be read, so a finding is never hidden behind "inconclusive"', () => {
  // Arrange: the renderer reads a field this mod does not know, and the transcripts folder is empty
  const bundle = write('cli-finding-and-empty/bundle.js', bundleReading([...KNOWN_FIELDS, 'someNewRow']))
  const projects = path.join(WORKDIR, 'cli-finding-and-empty/projects')
  fs.mkdirSync(projects, { recursive: true })
  const types = write('cli-finding-and-empty/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 1, done.out + done.err)
  assert.match(done.out, /NEW\s+someNewRow/)
})

test('a field the renderer reads by property after its destructuring is found when the table knows the field', () => {
  // Arrange: the renderer destructures what it did, and now also reads hiddenRunFailure from the result
  const text = 'let {stdout:c,stderr:P}=s,p=1;if(s.hiddenRunFailure&&c){draw()}'

  // Act
  const found = directReadsIn(text)

  // Assert
  assert.deepEqual(found, ['hiddenRunFailure'])
})

test('a renderer that reads a listed field by property makes the script exit 1 and name it', () => {
  // Arrange: a renderer destructuring all ten known fields, and reading hiddenRunFailure from the result as well
  const withDirectRead = bundleReading(KNOWN_FIELDS).replace('p=v0===void 0?"":v0;', 'p=v0===void 0?"":v0;if(s.hiddenRunFailure){x()}')
  const bundle = write('cli-direct/bundle.js', withDirectRead)
  const projects = path.join(WORKDIR, 'cli-direct/projects')
  write('cli-direct/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-direct/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 1, done.out + done.err)
  assert.match(done.out, /READ\s+hiddenRunFailure/)
})

test('a sibling row the renderer no longer reads makes the script exit 1 and name it', () => {
  // Arrange: the renderer stops destructuring bashEditDiff, which the hook still asks Claude Code to draw
  const bundle = write('cli-lost-sibling/bundle.js', bundleReading(KNOWN_FIELDS.filter(field => field !== 'bashEditDiff')))
  const projects = path.join(WORKDIR, 'cli-lost-sibling/projects')
  write('cli-lost-sibling/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-lost-sibling/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 1, done.out + done.err)
  assert.match(done.out, /LOOK: the renderer no longer reads bashEditDiff/)
})

test('a types file that is not there makes the script exit 2: a check that did not run is not "nothing new"', () => {
  // Arrange: everything else is as it was last time
  const bundle = write('cli-no-types/bundle.js', bundleReading(KNOWN_FIELDS))
  const projects = path.join(WORKDIR, 'cli-no-types/projects')
  write('cli-no-types/projects/s.jsonl', resultRow(['stdout', 'stderr']))

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', path.join(WORKDIR, 'cli-no-types/missing.d.ts'), '--days', '1'])

  // Assert
  assert.equal(done.code, 2, done.out + done.err)
  assert.match(done.out, /Group contract: NOT CHECKED/)
  assert.doesNotMatch(done.out, /Nothing new/)
})

test('a transcript link is not followed, and a key name with an escape sequence is printed as plain characters', async () => {
  // Arrange: a real transcript holding a key with an ESC in its name, and a link to another transcript outside the folder
  const bundle = write('cli-hostile/bundle.js', bundleReading(KNOWN_FIELDS))
  const projects = path.join(WORKDIR, 'cli-hostile/projects')
  write('cli-hostile/projects/real.jsonl', resultRow(['stdout', 'stderr', 'bad\u001b[2Jkey']))
  const outside = write('cli-hostile/outside/other.jsonl', resultRow(['stdout', 'stderr', 'keyFromBehindTheLink']))
  fs.symlinkSync(outside, path.join(projects, 'link.jsonl'))
  const types = write('cli-hostile/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert: the one real record is counted, the link's key never appears, and no raw ESC reaches the report
  assert.equal(done.code, 1, done.out + done.err)
  assert.match(done.out, /Records: 1 Bash results/)
  assert.doesNotMatch(done.out, /keyFromBehindTheLink/)
  assert.equal(done.out.includes('\u001b'), false)
  assert.match(done.out, /bad\?\[2Jkey/)
})

test('the Claude Code version in the report is read from the bundle\'s path, and no program is run to ask', () => {
  // Arrange: a bundle whose folder is named as an install names its versions
  const bundle = write('cli-version/versions/2.1.999', bundleReading(KNOWN_FIELDS))
  const projects = path.join(WORKDIR, 'cli-version/projects')
  write('cli-version/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-version/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.match(done.out, /^Claude Code 2\.1\.999: /)
})

test('an unknown argument, a flag with no value, a day count of 0 and a bundle that is not there each end the script with exit 2 and a message', () => {
  // Arrange: sessions and types with nothing new in them, so the missing bundle alone decides the last case
  write('cli-arguments/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-arguments/types.d.ts', TYPES_WITH_GROUP_CONTRACT)
  const missingBundle = ['--bundle', path.join(WORKDIR, 'no-such-bundle'), '--projects', path.join(WORKDIR, 'cli-arguments/projects'), '--types', types]
  const cases = [['--nonsense', 'x'], ['--days'], ['--days', '0'], missingBundle]

  for (const args of cases) {
    // Act
    const done = runScript(args)

    // Assert
    assert.equal(done.code, 2, `${args.join(' ')}: ${done.out}${done.err}`)
    assert.ok((done.out + done.err).trim() !== '', args.join(' '))
  }
})

test('a projects folder that is not there makes the script exit 2 and say it could not read it', () => {
  // Arrange
  const bundle = write('cli-no-projects/bundle.js', bundleReading(KNOWN_FIELDS))
  const types = write('cli-no-projects/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', path.join(WORKDIR, 'cli-no-projects/nowhere'), '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 2, done.out + done.err)
  assert.match(done.out, /Records: could not read/)
})

test('without --bundle the script finds the claude on the PATH, follows its link and reads the version from where it leads', () => {
  // Arrange: a claude on a PATH of its own, linked to a bundle kept in a folder named for its version
  const bundle = write('cli-path/versions/2.1.777', bundleReading(KNOWN_FIELDS))
  const bin = path.join(WORKDIR, 'cli-path/bin')
  fs.mkdirSync(bin, { recursive: true })
  fs.symlinkSync(bundle, path.join(bin, 'claude'))
  fs.chmodSync(bundle, 0o755)
  const projects = path.join(WORKDIR, 'cli-path/projects')
  write('cli-path/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-path/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--projects', projects, '--types', types, '--days', '1'], { ...process.env, PATH: bin })

  // Assert
  assert.equal(done.code, 0, done.out + done.err)
  assert.match(done.out, /^Claude Code 2\.1\.777: /)
})

test('the text after a place is handed back with the text before it, across the edge of two reads too', () => {
  // Arrange: "NEEDLE" starts three bytes before a 10-byte chunk's end
  const file = write('around.bin', 'AAAAAAANEEDLECCCCCCCCCCCCCC')

  // Act
  const windows = windowsAround(file, 'NEEDLE', 5, 4, 10)

  // Assert
  assert.deepEqual(windows, [{ before: 'AAAAANEEDLE', after: 'CCCC' }])
})

test('a read of the result by another object is not a read of the result, and one by its own name is, with a ? too', () => {
  // Arrange: the destructuring takes apart `s`
  const destructuring = 'let {stdout:c,stderr:P}=s,p=1;'

  // Act and Assert
  assert.deepEqual(directReadsIn(`${destructuring}if(meta.hiddenRunFailure)x()`), [])
  assert.deepEqual(directReadsIn(`${destructuring}if(xs.hiddenRunFailure)x()`), [])
  assert.deepEqual(directReadsIn(`${destructuring}if(s?.hiddenRunFailure)x()`), ['hiddenRunFailure'])
  assert.deepEqual(directReadsIn(destructuring, 'return s.hiddenRunFailure}'), ['hiddenRunFailure'])
})

test('a renderer that reads a listed field by property after its "(No output)" row is found, and another function that does so is not', () => {
  // Arrange: the renderer reads s.hiddenRunFailure in its last statement; the function declared after the export reads it too
  const withReadAfter = bundleReading(KNOWN_FIELDS).replace('"(No output)")}', '"(No output)"),s.hiddenRunFailure}')
  const readByNeighbour = `${bundleReading(KNOWN_FIELDS)}function Z(q){return s.hiddenRunFailure}`

  // Act
  const found = rendererFieldsOf(write('after-read.js', withReadAfter))
  const notFound = rendererFieldsOf(write('neighbour-read.js', readByNeighbour))

  // Assert
  assert.deepEqual(found, [...KNOWN_FIELDS, 'hiddenRunFailure'])
  assert.deepEqual(notFound, KNOWN_FIELDS)
})

test('text after a place is cut where the next function or the exports start', () => {
  // Arrange, Act and Assert
  assert.equal(untilNextFunction('x=1;return he}function other(t){s.hiddenRunFailure}'), 'x=1;return he')
  assert.equal(untilNextFunction('x=1;return he};export{R};more'), 'x=1;return he};')
  assert.equal(untilNextFunction('x=1;return he'), 'x=1;return he')
})

test('with two readers of the Bash result the renderer is the one that reads more fields, whichever comes first', () => {
  // Arrange: a reader of 8 fields and the renderer of 10, in both orders
  const small = bundleReading(KNOWN_FIELDS.slice(0, 8))
  const large = bundleReading(KNOWN_FIELDS)

  // Act
  const smallFirst = rendererFieldsOf(write('two-readers-a.js', `${small}\n${large}`))
  const largeFirst = rendererFieldsOf(write('two-readers-b.js', `${large}\n${small}`))

  // Assert
  assert.deepEqual(smallFirst, KNOWN_FIELDS)
  assert.deepEqual(largeFirst, KNOWN_FIELDS)
})

test('the version is read from a file or a folder named for it, or from the manifest beside an npm install, and never from elsewhere in the path', () => {
  // Arrange: a native install, a folder of that name, an npm install with its manifest, one with another package's manifest,
  // and a Node prefix with a version in it and no manifest
  const native = write('version-native/versions/2.1.335', 'x')
  const folder = write('version-folder/2.1.400/claude', 'x')
  const npm = write('version-npm/node/22.1.0/lib/claude-code/cli.js', 'x')
  write('version-npm/node/22.1.0/lib/claude-code/package.json', JSON.stringify({ name: '@anthropic-ai/claude-code', version: '2.1.500' }))
  const other = write('version-other/node/22.1.0/lib/some-tool/cli.js', 'x')
  write('version-other/node/22.1.0/lib/some-tool/package.json', JSON.stringify({ name: 'some-tool', version: '9.9.9' }))
  const bare = write('version-bare/node/22.1.0/lib/claude-code/cli.js', 'x')

  // Act and Assert
  assert.equal(versionOf(native), '2.1.335')
  assert.equal(versionOf(folder), '2.1.400')
  assert.equal(versionOf(npm), '2.1.500')
  assert.equal(versionOf(other), null)
  assert.equal(versionOf(bare), null)
})

test('the version the types were written by is the one on their first line', () => {
  // Arrange, Act and Assert
  assert.equal(typesVersionOf('// Written by Claude Code 2.1.335.\n// Claude Code function hooks'), '2.1.335')
  assert.equal(typesVersionOf('// Claude Code function hooks'), null)
})

test('types written by another Claude Code than the installed one make the script exit 2 and name both versions', () => {
  // Arrange: the installed one is 2.1.335, the types are from 2.1.330, and they still make every statement of the contract
  const bundle = write('cli-types-old/versions/2.1.335', bundleReading(KNOWN_FIELDS))
  const projects = path.join(WORKDIR, 'cli-types-old/projects')
  write('cli-types-old/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-types-old/types.d.ts', `// Written by Claude Code 2.1.330.\n${TYPES_WITH_GROUP_CONTRACT}`)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 2, done.out + done.err)
  assert.match(done.out, /NOT CHECKED, the types were written by Claude Code 2\.1\.330 and the installed one is 2\.1\.335/)
})

test('types written by the installed Claude Code are checked', () => {
  // Arrange
  const bundle = write('cli-types-same/versions/2.1.335', bundleReading(KNOWN_FIELDS))
  const projects = path.join(WORKDIR, 'cli-types-same/projects')
  write('cli-types-same/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-types-same/types.d.ts', `// Written by Claude Code 2.1.335.\n${TYPES_WITH_GROUP_CONTRACT}`)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 0, done.out + done.err)
  assert.match(done.out, /ok {3}a ToolGroup event lists its calls/)
})

test('a transcript that is a link or a FIFO by the time it is opened is not read, and a regular one is', async () => {
  // Arrange: a regular transcript, a link to it, and a FIFO
  const real = write('transcripts/real.jsonl', resultRow(['stdout', 'stderr']))
  const link = path.join(WORKDIR, 'transcripts/link.jsonl')
  fs.symlinkSync(real, link)
  const fifo = path.join(WORKDIR, 'transcripts/fifo.jsonl')
  const made = spawnSync('mkfifo', [fifo])

  // Act
  const keys = new Map()
  const fromReal = await countKeysInTranscript(real, keys)
  const fromLink = await countKeysInTranscript(link, keys)
  const fromFifo = made.status === 0 ? await countKeysInTranscript(fifo, keys) : null
  const fromGone = await countKeysInTranscript(path.join(WORKDIR, 'transcripts/gone.jsonl'), keys)

  // Assert: the FIFO did not hold the read, and only the regular file counted
  assert.equal(fromReal, 1)
  assert.equal(fromLink, null)
  assert.equal(fromFifo, null)
  assert.equal(fromGone, null)
  assert.deepEqual([...keys], [['stdout', 1], ['stderr', 1]])
})

test('a projects path with an escape sequence in it is printed as plain characters in the report', () => {
  // Arrange: a folder that is not there, named with an escape sequence
  const bundle = write('cli-esc-path/bundle.js', bundleReading(KNOWN_FIELDS))
  const types = write('cli-esc-path/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', path.join(WORKDIR, 'bad\u001b[2Jfolder'), '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 2, done.out + done.err)
  assert.equal(done.out.includes('\u001b'), false)
  assert.match(done.out, /Records: could not read .*bad\?\[2Jfolder/)
})

test('on Windows the claude with an executable suffix is found, and a shim with none beside it is not taken', () => {
  // Arrange: a folder holding a shell shim named claude and a claude.exe, both executable
  const bin = path.join(WORKDIR, 'win-bin')
  fs.mkdirSync(bin, { recursive: true })
  const shim = write('win-bin/claude', '#!/bin/sh\n')
  const exe = write('win-bin/claude.exe', 'x')
  fs.chmodSync(shim, 0o755)
  fs.chmodSync(exe, 0o755)

  // Act
  const onWindows = installedClaude({ PATH: bin, PATHEXT: '.exe;.cmd' }, 'win32')
  const elsewhere = installedClaude({ PATH: bin }, 'darwin')

  // Assert
  assert.equal(onWindows, fs.realpathSync(exe))
  assert.equal(elsewhere, fs.realpathSync(shim))
})

test('the result of another tool than Bash is not counted, whatever keys it has', async () => {
  // Arrange: a Bash result, and a result of a tool of another name that has a stdout and a key of its own
  const projects = path.join(WORKDIR, 'projects-other-tool')
  write('projects-other-tool/s.jsonl', [resultRow(['stdout', 'stderr']), resultRow(['stdout', 'customMetadata'], 'CustomTool')].join('\n'))

  // Act
  const found = await keysOfRecentResults(projects, 3)

  // Assert
  assert.equal(found.records, 1)
  assert.deepEqual([...found.keys].sort(), [['stderr', 1], ['stdout', 1]])
})

test('a transcript or a folder that cannot be read is counted as unreadable, and makes the script exit 2 when nothing else is found', async t => {
  // Arrange: a readable transcript, one with no permission, and a folder with no permission
  if (process.getuid?.() === 0) return t.skip('root reads every file')
  const bundle = write('cli-unreadable/bundle.js', bundleReading(KNOWN_FIELDS))
  const types = write('cli-unreadable/types.d.ts', TYPES_WITH_GROUP_CONTRACT)
  const projects = path.join(WORKDIR, 'cli-unreadable/projects')
  write('cli-unreadable/projects/ok.jsonl', resultRow(['stdout', 'stderr']))
  const locked = write('cli-unreadable/projects/locked.jsonl', resultRow(['stdout', 'stderr', 'hiddenInLocked']))
  fs.chmodSync(locked, 0)
  write('cli-unreadable/projects/closed/inner.jsonl', resultRow(['stdout']))
  fs.chmodSync(path.join(projects, 'closed'), 0)

  try {
    // Act
    const found = await keysOfRecentResults(projects, 3)
    const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

    // Assert
    assert.equal(found.unreadable, 2)
    assert.equal(found.records, 1)
    assert.equal(done.code, 2, done.out + done.err)
    assert.match(done.out, /2 folders or files could not be read/)
    assert.doesNotMatch(done.out, /Nothing new/)
  } finally {
    fs.chmodSync(locked, 0o600)
    fs.chmodSync(path.join(projects, 'closed'), 0o700)
  }
})

test('a transcript reached through a folder swapped for a link is not read', async () => {
  // Arrange: a folder under the projects folder that is a link to a folder outside it, holding a transcript
  const projects = path.join(WORKDIR, 'projects-swapped')
  fs.mkdirSync(projects, { recursive: true })
  const outside = write('outside-swapped/other.jsonl', resultRow(['stdout', 'keyFromOutside']))
  fs.symlinkSync(path.dirname(outside), path.join(projects, 'swapped'))
  const keys = new Map()

  // Act: the path the walk would have found as a folder of the projects folder
  const found = await countKeysInTranscript(path.join(projects, 'swapped', 'other.jsonl'), keys, projects)

  // Assert
  assert.equal(found, null)
  assert.deepEqual([...keys], [])
})

test('a bundle that cannot be read leaves the types to be checked, and a finding there is exit 1', () => {
  // Arrange: no such bundle, and types that no longer make any statement of the contract
  const projects = path.join(WORKDIR, 'cli-isolated/projects')
  write('cli-isolated/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-isolated/types.d.ts', '// Written by Claude Code 2.1.335.\nexport type Nothing = {}')

  // Act
  const done = runScript(['--bundle', path.join(WORKDIR, 'cli-isolated/missing-bundle'), '--projects', projects, '--types', types, '--days', '1'])

  // Assert: the bundle's failure is said, the types were checked all the same, and what they showed is the exit code
  assert.equal(done.code, 1, done.out + done.err)
  assert.match(done.out, /Bash result renderer: could not read the bundle/)
  assert.match(done.out, /GONE a ToolGroup event lists its calls/)
})

test('types that cannot be tied to the installed Claude Code are no pass for the default types, and are for a file the person passed', () => {
  // Arrange, Act and Assert
  assert.equal(typesBinding({ installed: '2.1.335', writtenBy: '2.1.335', isDefault: true }), 'ok')
  assert.equal(typesBinding({ installed: '2.1.335', writtenBy: '2.1.330', isDefault: false }), 'other-version')
  assert.equal(typesBinding({ installed: null, writtenBy: '2.1.335', isDefault: true }), 'untied')
  assert.equal(typesBinding({ installed: '2.1.335', writtenBy: null, isDefault: true }), 'untied')
  assert.equal(typesBinding({ installed: null, writtenBy: null, isDefault: false }), 'ok')
})

test('the text inside the braces of a declaration stops at its closing brace', () => {
  // Arrange
  const text = 'type A = { a: { b: 1 }; c: 2 }; type B = { d: 3 }'

  // Act and Assert
  assert.equal(bodyAfter(text, /type A = \{/), ' a: { b: 1 }; c: 2 ')
  assert.equal(bodyAfter(text, /type Z = \{/), '')
})

test('a contract field that stands in the declaration after is not the declaration\'s own', () => {
  // Arrange: `calls` and `tool_use_id` moved into the declarations that follow
  const types = [
    '      ToolGroup: {',
    '          isActive: boolean;',
    '      };',
    '      Other: { calls: ReadonlyArray<ToolGroupCall> };',
    '  export type ToolGroupCall = {',
    '      isRunning: boolean;',
    '  };',
    '  export type Another = { tool_use_id?: string };',
  ].join('\n')

  // Act
  const kept = groupContractIn(types).map(({ isKept }) => isKept)

  // Assert
  assert.deepEqual(kept, [false, false, false])
})

test('the default sessions folder follows CLAUDE_CONFIG_DIR, and --projects overrides it', () => {
  // Arrange, Act and Assert
  assert.equal(readArguments([], { CLAUDE_CONFIG_DIR: '/work/claude' }).projects, path.join('/work/claude', 'projects'))
  assert.equal(readArguments(['--projects', '/elsewhere'], { CLAUDE_CONFIG_DIR: '/work/claude' }).projects, '/elsewhere')
  assert.equal(readArguments([], {}).projects, path.join(os.homedir(), '.claude', 'projects'))
})

test('with CLAUDE_CONFIG_DIR set the script reads that profile\'s sessions', () => {
  // Arrange: a profile folder holding sessions, and no --projects
  const bundle = write('cli-config/bundle.js', bundleReading(KNOWN_FIELDS))
  const types = write('cli-config/types.d.ts', TYPES_WITH_GROUP_CONTRACT)
  write('cli-config/profile/projects/p/s.jsonl', resultRow(['stdout', 'stderr']))

  // Act
  const done = runScript(['--bundle', bundle, '--types', types, '--days', '1'], { ...process.env, CLAUDE_CONFIG_DIR: path.join(WORKDIR, 'cli-config/profile') })

  // Assert
  assert.equal(done.code, 0, done.out + done.err)
  assert.match(done.out, /Records: 1 Bash results/)
})

test('the script runs, and does not exit silently, when it is reached through a link to its folder', () => {
  // Arrange: a link to the scripts folder
  const bundle = write('cli-linked/bundle.js', bundleReading(KNOWN_FIELDS))
  const types = write('cli-linked/types.d.ts', TYPES_WITH_GROUP_CONTRACT)
  const projects = path.join(WORKDIR, 'cli-linked/projects')
  write('cli-linked/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const link = path.join(WORKDIR, 'scripts-link')
  fs.symlinkSync(path.dirname(SCRIPT), link)

  // Act
  const done = spawnSync(process.execPath, [path.join(link, 'check-claude-code.mjs'), '--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'], { encoding: 'utf8', timeout: 30_000 })

  // Assert
  assert.equal(done.status, 0, `${done.stdout}${done.stderr}`)
  assert.match(done.stdout, /Bash result renderer reads 10 fields/)
})

test('the version is found three parts up the path, as a package manager lays it out', () => {
  // Arrange
  const threeUp = write('version-cellar/Cellar/claude-code/2.1.335/bin/claude', 'x')
  const twoUp = write('version-two/2.1.335/lib/claude', 'x')

  // Act
  const versions = [versionOf(threeUp), versionOf(twoUp)]

  // Assert
  assert.deepEqual(versions, ['2.1.335', '2.1.335'])
})

test('the version is read from a folder that has the build\'s hash after it, with the binary inside a macOS app', () => {
  // Arrange
  const inApp = '/Users/me/.local/share/claude/versions/bundles/2.1.350@1a2b3c4d/claude.app/Contents/MacOS/claude'
  const inFolder = '/Users/me/.local/share/claude/versions/2.1.350@1a2b3c4d/claude'
  const tooFarUp = '/Users/me/2.1.350/Some.app/Contents/Resources/bin/claude'

  // Act
  const versions = [versionOf(inApp), versionOf(inFolder), versionOf(tooFarUp)]

  // Assert
  assert.deepEqual(versions, ['2.1.350', '2.1.350', null])
})

test('a field the renderer reads by property that the table does not list is found, and a method call on the result is not', () => {
  // Arrange
  const destructuring = 'let {stdout:c,stderr:P}=s,p=1;'

  // Act and Assert
  assert.deepEqual(directReadsIn(`${destructuring}if(s.newWarningRow)x(s.hiddenRunFailure)`), ['newWarningRow', 'hiddenRunFailure'])
  assert.deepEqual(directReadsIn(`${destructuring}s.trim();s.newWarningRow;s.newWarningRow`), ['newWarningRow'])
})

test('a renderer that starts reading a field the table has never listed makes the script exit 1 and name it', () => {
  // Arrange: the renderer reads s.newWarningRow after its "(No output)" row, and no record of the last days has that key
  const withNewRead = bundleReading(KNOWN_FIELDS).replace('"(No output)")}', '"(No output)"),s.newWarningRow}')
  const bundle = write('cli-new-read/bundle.js', withNewRead)
  const projects = path.join(WORKDIR, 'cli-new-read/projects')
  write('cli-new-read/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-new-read/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 1, done.out + done.err)
  assert.match(done.out, /NEW\s+newWarningRow/)
  assert.match(done.out, /LOOK: the renderer reads newWarningRow/)
})

test('a group contract the types stopped making makes the script exit 1', () => {
  // Arrange
  const bundle = write('cli-gone/bundle.js', bundleReading(KNOWN_FIELDS))
  const projects = path.join(WORKDIR, 'cli-gone/projects')
  write('cli-gone/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-gone/types.d.ts', '      ToolGroup: {\n          isActive: boolean;\n      };')

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 1, done.out + done.err)
  assert.match(done.out, /GONE\s+a ToolGroup event lists its calls/)
})

test('what was drawn for each call is told from the call with nothing but a stdout', () => {
  // Arrange: a call with a second row, one with its stdout alone, and one whose result is not drawn at all
  const screen = ['⏺ Bash(probe-0)', '  ⎿  probe-0', '', '⏺ Bash(probe-1)', '  ⎿  probe-1', '  ⎿  text on stderr', '⏺ Bash(probe-2)', '  ⎿  probe-2', '⏺ Bash(probe-3)', '⏺ every field was drawn', '❯ '].join('\n')

  // Act
  const drawn = drawnIn(screen, 4)

  // Assert
  assert.deepEqual(drawn, ['nothing', 'row', 'nothing', 'refused'])
})

test('a screen that is not drawn to its end, or that folds the calls into one row, says nothing of any field', () => {
  // Arrange
  const halfDrawn = '⏺ Bash(probe-0)\n  ⎿  probe-0\n⏺ Bash(probe-1)'
  const folded = '  Ran 2 shell commands\n⏺ every field was drawn'
  const withoutStdout = '⏺ Bash(probe-0)\n⏺ Bash(probe-1)\n⏺ every field was drawn'

  // Act
  const drawn = [drawnIn(halfDrawn, 2), drawnIn(folded, 2), drawnIn(withoutStdout, 2)]

  // Assert
  assert.deepEqual(drawn, [null, null, null])
})

test('a new row, a row that is gone and a value that is not accepted are told apart, and the persisted-output note is no news', () => {
  // Arrange
  const drawn = new Map([['stderr', 'nothing'], ['bashEditDiff', 'row'], ['persistedOutputPath', 'row'], ['gitOperation', 'row'], ['someNewField', 'row'], ['viewedImagePaths', 'refused'], ['exitMeaning', 'nothing']])

  // Act
  const found = compareDrawingWithTable(drawn)

  // Assert
  assert.deepEqual(found, { newRows: ['gitOperation', 'someNewField'], goneRows: ['stderr'], refused: ['viewedImagePaths'] })
})

test('with a compiled Claude Code that draws the rows this mod knows the script exits 0, and leaves no folder and no tmux socket behind', { skip: !HAS_TMUX }, () => {
  // Arrange
  const bundle = writeCompiledClaude('compiled-same/versions/2.1.358', { rows: ROWS_OF_2_1_358 })
  write('compiled-same/projects/s.jsonl', resultRow(['stdout', 'stderr', 'gitOperation']))
  const types = write('compiled-same/types.d.ts', TYPES_WITH_GROUP_CONTRACT)
  const temp = path.join(WORKDIR, 'compiled-same/temp')
  fs.mkdirSync(temp)
  // in /tmp, as a socket's path has room for about 100 characters
  const sockets = fs.mkdtempSync('/tmp/check-sockets-')

  // Act
  const done = runScript(['--bundle', bundle, '--projects', path.join(WORKDIR, 'compiled-same/projects'), '--types', types, '--days', '1'], { ...process.env, TMPDIR: temp, TMUX_TMPDIR: sockets })
  const left = fs.readdirSync(sockets, { recursive: true })
  fs.rmSync(sockets, { recursive: true, force: true })

  // Assert
  assert.equal(done.code, 0, done.out + done.err)
  assert.match(done.out, /ok {3}bashEditDiff +a row\n/)
  assert.match(done.out, /ok {3}gitOperation +nothing\n/)
  assert.deepEqual(fs.readdirSync(temp), [])
  // tmux made its own folder for the socket, which is gone from it
  assert.equal(left.length, 1)
  assert.match(left[0], /^tmux-\d+$/)
})

test('a check stopped with Ctrl-C while Claude Code draws leaves no folder, no tmux socket and no Claude Code behind', { skip: !HAS_TMUX }, async () => {
  // Arrange: a Claude Code that never draws the session's end, so the check waits; it writes its process id where the test finds it.
  // It goes on when tmux closes its terminal, as one that still writes to its folder does, so only a kill of its own ends it
  const bundle = write('compiled-stopped/versions/2.1.358', "#!/usr/bin/env node\n// toolUseResult\nrequire('node:fs').writeFileSync(process.env.TMPDIR + '/pid', process.pid + '\\n')\nprocess.on('SIGHUP', () => {})\nsetTimeout(() => {}, 60_000)")
  fs.chmodSync(bundle, 0o755)
  write('compiled-stopped/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const temp = path.join(WORKDIR, 'compiled-stopped/temp')
  fs.mkdirSync(temp)
  const sockets = fs.mkdtempSync('/tmp/check-sockets-')
  const check = spawn(process.execPath, [SCRIPT, '--bundle', bundle, '--projects', path.join(WORKDIR, 'compiled-stopped/projects'), '--days', '1'], { env: { ...process.env, TMPDIR: temp, TMUX_TMPDIR: sockets }, stdio: 'ignore' })
  const ended = new Promise(resolve => check.once('exit', resolve))
  const pidFile = path.join(temp, 'pid')
  while (!fs.existsSync(pidFile) || !fs.readFileSync(pidFile, 'utf8').endsWith('\n')) await new Promise(resolve => setTimeout(resolve, 50))
  const claudePid = Number(fs.readFileSync(pidFile, 'utf8'))

  // Act
  check.kill('SIGINT')
  const code = await ended
  const left = fs.readdirSync(sockets, { recursive: true })
  fs.rmSync(sockets, { recursive: true, force: true })
  // the system ends a killed process a moment after the signal; one that the check left running stays for 60 s
  let hasClaudeEnded = hasEnded(claudePid)
  for (let waits = 0; waits < 100 && !hasClaudeEnded; waits++) {
    await new Promise(resolve => setTimeout(resolve, 50))
    hasClaudeEnded = hasEnded(claudePid)
  }

  // Assert
  assert.equal(code, 130)
  assert.deepEqual(fs.readdirSync(temp), ['pid'])
  assert.equal(left.length, 1)
  assert.equal(hasClaudeEnded, true, 'the stand-in for Claude Code still runs')
})

test('a program that is not Claude Code is not run, and the check says it is inconclusive', { skip: !HAS_TMUX }, () => {
  // Arrange: a program that would leave a file
  const trace = path.join(WORKDIR, 'not-claude/was-run')
  const bundle = write('not-claude/versions/2.1.358', `#!/bin/sh\ntouch '${trace}'\n`)
  fs.chmodSync(bundle, 0o755)
  write('not-claude/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('not-claude/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', path.join(WORKDIR, 'not-claude/projects'), '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 2, done.out + done.err)
  assert.match(done.out, /this program is not Claude Code, so it was not run/)
  assert.equal(fs.existsSync(trace), false)
})

test('with no Claude Code on the PATH the script exits 2, however clean the records and the types are', () => {
  // Arrange
  write('no-claude/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('no-claude/types.d.ts', TYPES_WITH_GROUP_CONTRACT)
  const emptyFolder = path.join(WORKDIR, 'no-claude/bin')
  fs.mkdirSync(emptyFolder)

  // Act
  const done = runScript(['--projects', path.join(WORKDIR, 'no-claude/projects'), '--types', types, '--days', '1'], { ...process.env, PATH: emptyFolder })

  // Assert
  assert.equal(done.code, 2, done.out + done.err)
  assert.match(done.out, /NOT CHECKED, no Claude Code to read/)
  assert.doesNotMatch(done.out, /Nothing new/)
})

test('a compiled Claude Code that draws a row from a field this mod does not draw makes the script exit 1 and name it, not its value', { skip: !HAS_TMUX }, () => {
  // Arrange: the rows of 2.1.358 and one more, from a field whose value in the record is private
  const bundle = writeCompiledClaude('compiled-new/versions/2.1.400', { rows: [...ROWS_OF_2_1_358, 'someNewField'] })
  write('compiled-new/projects/s.jsonl', resultRow(['stdout', 'stderr']).replace('"stderr":"some text"', '"stderr":"","someNewField":"my-private-note"'))
  const types = write('compiled-new/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', path.join(WORKDIR, 'compiled-new/projects'), '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 1, done.out + done.err)
  assert.match(done.out, /LOOK: Claude Code draws a row from someNewField, which a coloured block would drop/)
  assert.doesNotMatch(done.out + done.err, /my-private-note/)
})

test('a compiled Claude Code that no longer draws the diff of changed files makes the script exit 1 and name the field', { skip: !HAS_TMUX }, () => {
  // Arrange
  const bundle = writeCompiledClaude('compiled-gone/versions/2.1.400', { rows: ['stderr', 'viewedImagePaths', 'persistedOutputPath'] })
  write('compiled-gone/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('compiled-gone/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', path.join(WORKDIR, 'compiled-gone/projects'), '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 1, done.out + done.err)
  assert.match(done.out, /LOOK: Claude Code no longer draws a row from bashEditDiff/)
})

test('a compiled Claude Code that does not accept a field\'s value makes the script exit 2 and name the field', { skip: !HAS_TMUX }, () => {
  // Arrange
  const bundle = writeCompiledClaude('compiled-refused/versions/2.1.400', { rows: ROWS_OF_2_1_358, refuses: ['viewedImagePaths'] })
  write('compiled-refused/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('compiled-refused/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', path.join(WORKDIR, 'compiled-refused/projects'), '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 2, done.out + done.err)
  assert.match(done.out, /Claude Code drew nothing for a result with viewedImagePaths/)
})
