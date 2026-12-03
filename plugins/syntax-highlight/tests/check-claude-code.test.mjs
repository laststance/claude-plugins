// scripts/check-claude-code.mjs reads files on the machine, which `claude plugin test` cannot, so these run under Node's own
// test runner: node --test plugins/syntax-highlight/tests/check-claude-code.test.mjs
// Everything it reads here is made up in a folder of its own: no real transcript or Claude Code install is touched.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { compareWithTable, directReadsIn, groupContractIn, keysOfRecentResults, rendererFieldsIn, rendererFieldsOf, windowsBefore } from '../scripts/check-claude-code.mjs'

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

/** One made-up transcript row holding a Bash result with these keys. */
const resultRow = keys => JSON.stringify({ type: 'user', toolUseResult: Object.fromEntries(keys.map(key => [key, key === 'stdout' || key === 'stderr' ? 'some text' : false])) })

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

test('a renderer that cannot be found makes the script exit 2, and says to read it by hand', () => {
  // Arrange
  const bundle = write('cli-lost/bundle.js', 'function other(){return"(No output)"}')
  const projects = path.join(WORKDIR, 'cli-lost/projects')
  write('cli-lost/projects/s.jsonl', resultRow(['stdout', 'stderr']))
  const types = write('cli-lost/types.d.ts', TYPES_WITH_GROUP_CONTRACT)

  // Act
  const done = runScript(['--bundle', bundle, '--projects', projects, '--types', types, '--days', '1'])

  // Assert
  assert.equal(done.code, 2, done.out + done.err)
  assert.match(done.out, /NOT FOUND in the bundle/)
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
  // Arrange
  const cases = [['--nonsense', 'x'], ['--days'], ['--days', '0'], ['--bundle', path.join(WORKDIR, 'no-such-bundle')]]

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
