/**
 * Writes `gitRecordings.ts`: what Git and the disk answer to Changes, in real repositories made for it.
 *
 * Nothing real runs under `claude plugin test`, so the tests answer from that file. This script runs the same reading code with
 * an engine that asks the real Git, so a changed command needs no change here: run it again, on macOS, and look at the diff.
 *
 *   node plugins/sidepanel/tests/fixtures/recordGit.mjs
 *
 * It ends with an error when a reading or the record of a turn changed a name or a content in `.git`.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const GIT = '../../hooks/changes/git'

// The mod leaves the ending out of its imports, as Claude Code allows, and Node wants it. `claude-code` is there for a hook only,
// so here `$.state` is a `Map`
const CLAUDE_CODE = `
  export const atom = ({ key }, first) => ({ key, first })
  export const read = async ({ state }, { key, first }) => (state.has(key) ? state.get(key) : first)
  export const update = async ($, target, change) => void $.state.set(target.key, change(await read($, target)))
`
registerHooks({
  resolve: (name, context, next) =>
    name === 'claude-code'
      ? { url: `data:text/javascript,${encodeURIComponent(CLAUDE_CODE)}`, shortCircuit: true }
      : next(name.startsWith('.') && !/\.\w+$/.test(name) ? `${name}.ts` : name, context),
})
const { findTop } = await import(`${GIT}/findTop.ts`)
const { readDiff } = await import(`${GIT}/readDiff.ts`)
const { listBases } = await import(`${GIT}/listBases.ts`)
const { listCommits } = await import(`${GIT}/listCommits.ts`)
const { listFolder, listKnownFiles } = await import(`${GIT}/listFiles.ts`)
const { fileArguments } = await import(`${GIT}/gitArguments.ts`)
const { runGit } = await import(`${GIT}/runGit.ts`)
const { endTurn, forgetTurn, holdForStart, noteWritten, startTurn } = await import(`${GIT}/turnRecord.ts`)

// Neither the person's settings nor the time may reach a recording
const ENVIRONMENT = {
  PATH: process.env.PATH,
  HOME: '/nonexistent',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'a',
  GIT_AUTHOR_EMAIL: 'a@a',
  GIT_COMMITTER_NAME: 'a',
  GIT_COMMITTER_EMAIL: 'a@a',
  GIT_AUTHOR_DATE: '2027-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2027-01-01T00:00:00Z',
}

const recordings = {}

/** Makes a folder, has `build` fill it and `read` ask about it, and keeps every answer under `name`. */
async function record(name, build, read) {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'sidepanel-git-')))
  const git = (...args) => execFileSync('git', args, { cwd: top, env: ENVIRONMENT, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }).trim()
  const tryGit = (...args) => spawnSync('git', args, { cwd: top, env: ENVIRONMENT })
  const write = (path, text) => {
    mkdirSync(dirname(join(top, path)), { recursive: true })
    writeFileSync(join(top, path), text)
  }
  let recording
  const keepUnder = key => (recordings[key] = recording = { runs: {}, folders: {}, files: {} })
  keepUnder(name)
  // The folder of a turn's record has another name each time
  let recordFolder = null
  const neutral = text => (recordFolder === null ? text : text.replaceAll(recordFolder, '/record')).replaceAll(top, '/repo')
  // A time reads as how often it has changed, or no two recordings would be the same
  const times = new Map()
  const timeOf = path => {
    const { mtimeMs } = lstatSync(path)
    const seen = times.get(path) ?? times.set(path, []).get(path)
    if (!seen.includes(mtimeMs)) seen.push(mtimeMs)
    return seen.indexOf(mtimeMs)
  }

  const engineAt = folder => ({
    session: { root: async () => join(top, folder), surfaces: async () => ['terminal'] },
    state: new Map(),
    clock: { now: async () => 0, after: () => ({ cancel: () => {} }) },
    process: {
      run: async (argv, { cwd = join(top, folder), env } = {}) => {
        const { status, stdout, stderr } = spawnSync(argv[0], argv.slice(1), { cwd, env: { ...ENVIRONMENT, ...env }, encoding: 'utf8', maxBuffer: 2 ** 26 })
        if (argv[0] === 'mktemp') recordFolder = stdout.trim()
        recording.runs[neutral(`${cwd}> ${argv.join(' ')}`)] = [status, neutral(stdout), neutral(stderr)]
        return { exitCode: status, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false }
      },
    },
    fs: {
      list: async folder => {
        const entries = readdirSync(folder, { withFileTypes: true }).map(entry => ({
          name: entry.name,
          kind: entry.isFile() ? 'file' : entry.isDirectory() ? 'dir' : 'other',
          size: entry.isFile() ? statSync(join(folder, entry.name)).size : 0,
          mtimeMs: entry.isFile() ? timeOf(join(folder, entry.name)) : 0,
          isLink: entry.isSymbolicLink(),
        }))
        recording.folders[neutral(folder)] = entries
        return entries
      },
      stat: async path => (recording.stats ??= {})[neutral(path)] = { kind: 'dir', size: 0, mtimeMs: timeOf(path), isLink: false },
      read: async (path, { length } = {}) => {
        const bytes = readFileSync(path)
        recording.files[neutral(path)] = bytes.toString('utf8')
        return bytes.subarray(0, length).toString('utf8')
      },
    },
  })

  /** Runs a part of the mod, which may write to folders of its own only. */
  const unchanged = async work => {
    const before = hashOf(join(top, '.git'))
    await work()
    if (hashOf(join(top, '.git')) !== before) throw new Error(`${name}: .git is not as it was`)
  }
  const tools = { top, git, tryGit, write, unchanged }
  build(tools)
  await read(engineAt, tools, keepUnder)
  rmSync(top, { recursive: true, force: true })
}

/** Records what only reads; the record of a turn is {@link recordTurn}. */
const recordReading = (name, build, read) => record(name, build, (engineAt, { unchanged }) => unchanged(() => read(engineAt)))

/** Gives one hash for all names and contents in a folder, and the same for each one that is not there. */
function hashOf(folder) {
  if (!existsSync(folder)) return ''
  const hash = createHash('sha256')
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
  for (const path of files.map(entry => join(entry.parentPath, entry.name)).sort()) hash.update(`${path}\0`).update(readFileSync(path))
  return hash.digest('hex')
}

/**
 * Records a whole turn. Git gets the same commands at its start and at its end, so the answers of the end are kept under a name
 * of their own, with `, ended` behind it.
 */
async function recordTurn(name, build, act) {
  await record(name, build, async (engineAt, tools, keepUnder) => {
    const engine = engineAt('')
    const { unchanged } = tools
    await unchanged(async () => {
      await startTurn(engine, 'turn-1', null)
      await holdForStart(engine, 'toolu_1')
    })
    act(tools)
    noteWritten()
    keepUnder(`${name}, ended`)
    await unchanged(async () => {
      await endTurn(engine, 'turn-1')
      await diffs(engine, ['last-turn'])
      await forgetTurn(engine)
    })
  })
}

/** Asks for the diff of some entries of the menu, to the end. */
async function diffs(engine, scopes, { base = null, commit = null } = {}) {
  const top = await findTop(engine)
  for (const scope of scopes) for await (const _ of readDiff(engine, top, { scope, base, commit, shownLargeFiles: [], markedFile: null }));
}

const numbers = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => `${from + index}\n`).join('')

/** One change of every kind, on the branch `feature`, which left `origin/main` one commit ago. */
function manyKinds({ top, git, write }) {
  git('init', '-q', '-b', 'main')
  write('src/app.ts', `function main() {\n${numbers(1, 30)}}\n`)
  write('app/[id]/page.tsx', 'page\n')
  write('app/i/page.tsx', 'other page\n')
  write('renamed-before.txt', numbers(1, 20))
  write('edited-before.txt', numbers(101, 120))
  write('mode.sh', '#!/bin/sh\n')
  write('becomes-link.txt', 'one\ntwo\n')
  write('deleted.txt', 'gone\n')
  write('image.png', 'a\0b')
  write('no-newline.txt', 'same\nold')
  write('windows.txt', 'one\r\ntwo\r\nthree\r\n')
  write('line-ends.txt', 'one\r\ntwo\r\n')
  write('dashes.sql', '-- a comment\nselect 1\n')
  write('blank.txt', 'a\n\nb\n')
  write('two-places.txt', numbers(1, 40))
  write('.gitignore', '*.log\n')
  write('build.log', 'ignored\n')
  // At the head of a patch Git puts this name in quotes, and in a command the colon would be a sign of its own
  write(':a "b"\t\\\u0001\u007f.txt', 'same\n')
  write('docs/仕様 書.md', 'は\n')
  git('add', '.')
  git('commit', '-qm', 'base')
  git('init', '-q', '-b', 'main', 'library')
  git('-C', 'library', 'commit', '-q', '--allow-empty', '-m', 'one')
  git('add', 'library')
  git('commit', '-qm', 'submodule')
  git('update-ref', 'refs/remotes/origin/main', 'main')
  git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
  git('checkout', '-qb', 'feature')
  write('committed.ts', 'committed\n')
  git('add', 'committed.ts')
  git('commit', '-qm', 'feature')

  git('-C', 'library', 'commit', '-q', '--allow-empty', '-m', 'two')
  git('mv', 'renamed-before.txt', 'renamed.txt')
  git('mv', 'edited-before.txt', 'edited.txt')
  write('edited.txt', numbers(101, 120).replace('110', 'ten'))
  write('staged.ts', 'staged\n')
  git('add', 'staged.ts')
  write('src/app.ts', `function main() {\n${numbers(1, 30).replace('20', 'twenty')}}\n`)
  write('app/[id]/page.tsx', 'page\nmore\n')
  write('app/i/page.tsx', 'other page\nmore\n')
  chmodSync(join(top, 'mode.sh'), 0o755)
  rmSync(join(top, 'becomes-link.txt'))
  symlinkSync('mode.sh', join(top, 'becomes-link.txt'))
  rmSync(join(top, 'deleted.txt'))
  write('image.png', 'a\0c')
  write('no-newline.txt', 'same\nnew')
  write('windows.txt', 'one\r\n2\r\nthree\r\n')
  write('line-ends.txt', 'one\ntwo\r\n')
  write('dashes.sql', 'select 1\n')
  write('blank.txt', 'a\n\nc\n')
  write('two-places.txt', numbers(1, 40).replace('5\n', 'five\n').replace('35\n', 'thirty-five\n'))
  write(':a "b"\t\\\u0001\u007f.txt', 'same\nmore\n')
  write('docs/仕様 書.md', 'は\nが\n')
  write('new.ts', 'one\r\ntwo')
  write('empty.ts', '')
  write('new.png', 'a\0b')
  symlinkSync('/etc', join(top, 'outside'))
  git('init', '-q', 'nested')
  write('日本 語.md', 'は\n')
  // `が` in two letters, as Finder writes it
  write('docs/か\u3099.md', 'が\n')
  write('say "hi"\tnow\\.txt', 'hi\n')
}

await recordReading('many kinds', manyKinds, async engineAt => {
  await diffs(engineAt(''), ['branch', 'unstaged', 'staged', 'commit'])
  await diffs(engineAt('src'), ['unstaged'])
  await runGit(engineAt(''), await findTop(engineAt('')), fileArguments('index', 'staged.ts'))
  await listBases(engineAt(''))
  await listCommits(engineAt(''))
  await listKnownFiles(engineAt(''))
  await listFolder(engineAt(''), '')
  await listFolder(engineAt(''), 'src')
})

await recordReading(
  'many kinds, own settings',
  tools => {
    manyKinds(tools)
    // Written last, so that they meet the reading only
    const settings = {
      'color.ui': 'always',
      'core.quotePath': 'true',
      'core.splitIndex': 'true',
      'diff.autoRefreshIndex': 'false',
      'diff.context': '0',
      'diff.external': 'echo',
      'diff.interHunkContext': '50',
      'diff.mnemonicPrefix': 'true',
      'diff.noprefix': 'true',
      'diff.relative': 'true',
      'diff.renames': 'false',
      'diff.submodule': 'log',
      'diff.size.textconv': 'wc -c',
      'diff.suppressBlankEmpty': 'true',
      'grep.column': 'true',
      'grep.lineNumber': 'true',
      'format.pretty': 'fuller',
      'i18n.logOutputEncoding': 'ISO-8859-1',
      'log.showSignature': 'true',
      'submodule.recurse': 'true',
    }
    for (const [key, value] of Object.entries(settings)) tools.git('config', key, value)
    tools.write('.git/info/attributes', '*.ts diff=size\n')
    // It would leave a file in the repository
    tools.write('.git/hooks/post-index-change', '#!/bin/sh\ntouch "$(git rev-parse --git-common-dir)/was-run"\n')
    chmodSync(join(tools.top, '.git/hooks/post-index-change'), 0o755)
    // The same content with a new date
    tools.write('committed.ts', 'committed\n')
  },
  async engineAt => {
    await diffs(engineAt('src'), ['branch', 'unstaged', 'commit'])
    await listCommits(engineAt(''))
  },
)

await recordReading(
  'commits',
  tools => {
    const { top, git, write } = tools
    manyKinds(tools)
    // Git cannot commit a repository that has no commit itself
    rmSync(join(top, 'nested'), { recursive: true })
    git('add', '-A')
    git('commit', '-qm', 'Every "kind" of\tchange 設定\n\nMore words')
    git('checkout', '-qb', 'side', 'HEAD~1')
    write('side.ts', 'side\n')
    git('add', 'side.ts')
    git('commit', '-qm', 'side')
    git('checkout', '-q', 'feature')
    git('merge', '-q', '--no-edit', 'side')
    git('commit', '-q', '--allow-empty', '-m', 'nothing')
    // Not in any commit, so no commit shows them
    write('src/app.ts', 'edited since\n')
    write('untracked.ts', 'new\n')
  },
  async engineAt => {
    const engine = engineAt('')
    const top = await findTop(engine)
    const hashOf = async subject => (await listCommits(engine)).find(({ name }) => name.includes(subject)).hash
    await diffs(engine, ['commit'])
    for (const subject of ['Merge', 'Every', 'base']) await diffs(engine, ['commit'], { commit: await hashOf(subject) })
    await diffs(engine, ['commit'], { commit: '0123456789012345678901234567890123456789' })
    await runGit(engine, top, fileArguments({ tree: await hashOf('Every') }, 'src/app.ts'))
  },
)

for (const hasParent of [false, true]) await recordReading(
  hasParent ? 'a shallow clone, with the parent fetched on its own' : 'a shallow clone',
  ({ top, git, write }) => {
    // The clone is the repository, and what it was made of stands in a folder that Git passes over
    const origin = join(top, '.git-origin')
    git('init', '-q', '-b', 'main', origin)
    writeFileSync(join(origin, 'same.ts'), 'same\n')
    git('-C', origin, 'add', '.')
    git('-C', origin, 'commit', '-qm', 'base')
    git('-C', origin, 'branch', 'before')
    writeFileSync(join(origin, 'new.ts'), 'new\n')
    git('-C', origin, 'add', '.')
    git('-C', origin, 'commit', '-qm', 'one file')
    git('init', '-q', '-b', 'main')
    git('fetch', '-q', '--depth=1', `file://${origin}`, 'main')
    git('reset', '-q', '--hard', 'FETCH_HEAD')
    if (hasParent) git('fetch', '-q', '--depth=1', `file://${origin}`, 'before')
    write('.git/info/exclude', '.git-origin\n')
  },
  async engineAt => await diffs(engineAt(''), ['commit']).catch(() => {}),
)

await recordReading(
  'conflict',
  ({ git, tryGit, write }) => {
    git('init', '-q', '-b', 'main')
    write('both.txt', 'a\nb\nc\n')
    write('removed-here.txt', 'a\nb\n')
    git('add', '.')
    git('commit', '-qm', 'base')
    git('checkout', '-qb', 'feature')
    write('both.txt', 'a\nhere\nc\n')
    git('rm', '-q', 'removed-here.txt')
    git('commit', '-qam', 'here')
    git('checkout', '-q', 'main')
    write('both.txt', 'a\nthere\nc\n')
    write('removed-here.txt', 'a\nb2\n')
    git('commit', '-qam', 'there')
    git('checkout', '-q', 'feature')
    tryGit('merge', 'main')
  },
  async engineAt => diffs(engineAt(''), ['branch', 'unstaged', 'staged']),
)

await recordReading(
  'no commit yet',
  ({ git, write }) => {
    git('init', '-q', '-b', 'main')
    write('staged.ts', 'staged\n')
    git('add', '.')
    write('new.ts', 'new\n')
  },
  async engineAt => {
    await diffs(engineAt(''), ['branch', 'staged', 'commit'])
    await listCommits(engineAt(''))
  },
)

await recordReading(
  'bases',
  ({ git, write }) => {
    git('init', '-q', '-b', 'main')
    write('a.ts', 'a\n')
    git('add', '.')
    git('commit', '-qm', 'base')
    git('checkout', '-qb', 'feature')
    write('a.ts', 'a\nb\n')
    git('commit', '-qam', 'feature')
  },
  async engineAt => {
    const engine = engineAt('')
    // No remote; then a picked base that is there, and one that is gone
    await diffs(engine, ['branch'])
    await diffs(engine, ['branch'], { base: 'feature' })
    await diffs(engine, ['branch'], { base: 'gone' })
  },
)

await recordReading(
  'only main',
  ({ git, write }) => {
    git('init', '-q', '-b', 'main')
    write('a.ts', 'a\n')
    git('add', '.')
    git('commit', '-qm', 'base')
    write('a.ts', 'a\nb\n')
  },
  async engineAt => diffs(engineAt(''), ['branch']),
)

await recordReading(
  'detached',
  ({ git, write }) => {
    git('init', '-q', '-b', 'main')
    write('a.ts', 'a\n')
    git('add', '.')
    git('commit', '-qm', 'base')
    git('checkout', '-q', '--detach')
    write('a.ts', 'a\nb\n')
    // What `origin/HEAD` leads to was deleted on the remote
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/gone')
    git('update-ref', 'refs/remotes/origin/master', 'main')
  },
  async engineAt => diffs(engineAt(''), ['branch']),
)

await recordReading(
  'two histories',
  ({ git, write }) => {
    git('init', '-q', '-b', 'main')
    write('a.ts', 'a\n')
    git('add', '.')
    git('commit', '-qm', 'base')
    git('checkout', '-q', '--orphan', 'pages')
    git('commit', '-qm', 'pages')
    write('a.ts', 'a\nb\n')
  },
  async engineAt => diffs(engineAt(''), ['branch']),
)

await recordReading(
  'taken out of the index',
  ({ git, write }) => {
    git('init', '-q', '-b', 'main')
    write('a.ts', 'a\n')
    git('add', '.')
    git('commit', '-qm', 'base')
    git('checkout', '-qb', 'feature')
    git('rm', '-q', '--cached', 'a.ts')
  },
  async engineAt => diffs(engineAt(''), ['branch']),
)

await recordReading(
  'a page that moved and a new one like it',
  ({ git, write }) => {
    const page = `export default function Page() {\n${numbers(1, 40).replace(/^(?=\d)/gm, '  line ')}}\n`
    git('init', '-q', '-b', 'main')
    write('app/settings/page.tsx', page)
    // With a second `page.tsx` gone Git goes by the whole list; among fewer files it goes by the name
    write('app/about/page.tsx', 'about\n')
    git('add', '.')
    git('commit', '-qm', 'base')
    git('mv', 'app/settings/page.tsx', 'app/settings/SettingsPage.tsx')
    write('app/settings/SettingsPage.tsx', page.replace('line 7\n', 'line seven\n'))
    git('rm', '-q', 'app/about/page.tsx')
    write('app/profile/page.tsx', page.replace(/line 1\d/g, 'profile'))
    git('add', '.')
  },
  async engineAt => diffs(engineAt(''), ['staged']),
)

await recordReading(
  'a submodule with edits nobody committed',
  ({ git, write }) => {
    git('init', '-q', '-b', 'main')
    git('init', '-q', '-b', 'main', 'library')
    write('library/a.ts', 'a\n')
    git('-C', 'library', 'add', '.')
    git('-C', 'library', 'commit', '-qm', 'one')
    git('add', 'library')
    git('commit', '-qm', 'base')
    write('library/a.ts', 'b\n')
  },
  async engineAt => diffs(engineAt(''), ['unstaged']),
)

await recordReading(
  'a name like a place in the index',
  ({ git, write }) => {
    git('init', '-q', '-b', 'main')
    write('1:notes.txt', numbers(1, 30))
    git('add', '.')
    git('commit', '-qm', 'base')
    write('1:notes.txt', numbers(1, 30).replace('20', 'twenty'))
    git('add', '.')
  },
  async engineAt => {
    await diffs(engineAt(''), ['staged'])
    await runGit(engineAt(''), await findTop(engineAt('')), fileArguments('index', '1:notes.txt'))
  },
)

await recordReading(
  'no repository',
  ({ write }) => write('a.ts', 'a\n'),
  async engineAt => findTop(engineAt('')),
)

const MORE_THAN_4_MIB = 5 * 1024 * 1024

await recordTurn(
  'a turn',
  ({ top, git, write }) => {
    git('init', '-q', '-b', 'main')
    write('edited.txt', numbers(1, 30))
    write('committed.txt', 'one\n')
    write('deleted.txt', 'gone\n')
    write('renamed-before.txt', numbers(1, 20))
    write('dirty.txt', 'a\n')
    write('dirtier.txt', 'a\n')
    write('grown.txt', 'small\n')
    git('add', '.')
    git('commit', '-qm', 'base')
    // All this was there before the turn
    write('dirty.txt', 'a\nbefore\n')
    write('dirtier.txt', 'a\nbefore\n')
    write('untracked.txt', 'before\n')
    write('ignored-later.txt', 'before\n')
    write('large.bin', 'x'.repeat(MORE_THAN_4_MIB))
    write('large-untouched.bin', 'x'.repeat(MORE_THAN_4_MIB))
    write('locked.txt', 'secret\n')
    chmodSync(join(top, 'locked.txt'), 0)
    // With no commit in it Git cannot even add it
    git('init', '-q', 'nested')
  },
  ({ top, git, write }) => {
    write('edited.txt', numbers(1, 30).replace('20', 'twenty'))
    write('dirtier.txt', 'a\nbefore\nin the turn\n')
    write('committed.txt', 'one\ntwo\n')
    git('add', 'committed.txt')
    git('commit', '-qm', 'in the turn')
    rmSync(join(top, 'deleted.txt'))
    renameSync(join(top, 'renamed-before.txt'), join(top, 'renamed.txt'))
    write('new folder/設定.ts', 'new\n')
    write('.gitignore', 'ignored-later.txt\nlarge-untouched.bin\n')
    write('grown.txt', 'x'.repeat(MORE_THAN_4_MIB))
    write('large.bin', 'y'.repeat(MORE_THAN_4_MIB + 1))
    git('init', '-q', 'new folder/cloned')
  },
)

await recordTurn(
  'a turn that saved a file aside',
  ({ git, write }) => {
    git('init', '-q', '-b', 'main')
    write('app.log', numbers(1, 50))
    write('moved-before.txt', numbers(101, 150))
    write('small.txt', numbers(201, 250))
    write('plain.txt', numbers(301, 350))
    git('add', '.')
    git('commit', '-qm', 'base')
    write('dump.bin', 'y'.repeat(MORE_THAN_4_MIB))
  },
  ({ top, write }) => {
    // To Git it looks as if `app.log` had been renamed, since no tree holds what it is now
    write('app.old.log', numbers(1, 50))
    write('app.log', 'x'.repeat(MORE_THAN_4_MIB))
    renameSync(join(top, 'moved-before.txt'), join(top, 'moved.txt'))
    // Every object of JavaScript has something of this name
    renameSync(join(top, 'plain.txt'), join(top, 'constructor'))
    // And this one as if it were new, since no tree holds what it was before
    renameSync(join(top, 'small.txt'), join(top, 'dump.bin'))
  },
)

await recordTurn(
  'a turn that changed nothing',
  ({ git, write }) => {
    git('init', '-q', '-b', 'main')
    write('a.ts', 'a\n')
    git('add', '.')
    git('commit', '-qm', 'base')
    write('a.ts', 'a\nb\n')
  },
  () => {},
)

await recordTurn(
  'a turn before the first commit',
  ({ git, write }) => {
    git('init', '-q', '-b', 'main')
    write('a.ts', 'a\n')
  },
  ({ write }) => write('b.ts', 'b\n'),
)

await recordTurn(
  'a turn, own settings',
  ({ git, write }) => {
    git('init', '-q', '-b', 'main')
    write('inside/a.ts', 'a\n')
    write('outside/b.ts', 'b\n')
    git('add', '.')
    git('commit', '-qm', 'base')
    git('config', 'core.splitIndex', 'true')
    git('config', 'core.safecrlf', 'true')
    git('config', 'core.autocrlf', 'input')
    git('config', 'color.ui', 'always')
    git('sparse-checkout', 'set', 'inside')
    write('inside/new.ts', 'new\n')
    git('add', 'inside/new.ts')
  },
  ({ write }) => {
    write('inside/a.ts', 'a\nboth\r\n')
    write('outside/new.ts', 'outside\n')
  },
)

writeFileSync(
  join(HERE, 'gitRecordings.ts'),
  `// Written by recordGit.mjs; run it again instead of editing this

/** What Git and the disk answered: runs as \`folder> command\` with exit code, output and error output. */
export type Recording = {
  runs: Record<string, [exitCode: number, stdout: string, stderr: string]>
  folders: Record<string, { name: string; kind: string; size: number; mtimeMs: number; isLink: boolean }[]>
  files: Record<string, string>
  /** Repositories inside the recorded one, as a turn's record looks them up. */
  stats?: Record<string, { kind: string; size: number; mtimeMs: number; isLink: boolean }>
}

export const RECORDINGS = ${JSON.stringify(recordings, null, 2)} satisfies Record<string, unknown>
`,
)
