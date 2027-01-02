import { describe, expect, test } from 'claude-code/testing'

import type { Scope } from '../types'
import type { ChangedFile, Diff } from '../hooks/changes/types'
import { findTop } from '../hooks/changes/git/findTop'
import { listBases } from '../hooks/changes/git/listBases'
import { listCommits } from '../hooks/changes/git/listCommits'
import { listFolder, listKnownFiles } from '../hooks/changes/git/listFiles'
import { readDiff } from '../hooks/changes/git/readDiff'
import { endTurn, holdForStart, noteWritten, startTurn } from '../hooks/changes/git/turnRecord'
import { changeTurn } from '../hooks/changes/git/turnState'
import { RECORDINGS } from './fixtures/gitRecordings'
import type { Recording } from './fixtures/gitRecordings'
import { recorded, recordedTurn, standIn } from './fixtures/standIn'
import type { Ran, World } from './fixtures/standIn'

type Asked = { base?: string | null; commit?: string | null; root?: string; shownLargeFiles?: string[]; markedFile?: string }

/** Reads a diff and gives what was known after each step. */
async function stepsOf(world: World, scope: Scope, { base = null, commit = null, root, shownLargeFiles = [], markedFile }: Asked = {}): Promise<Diff[]> {
  const { $ } = standIn(world, root)
  const steps: Diff[] = []
  for await (const diff of readDiff($, (await findTop($)) ?? '', { scope, base, commit, shownLargeFiles, markedFile: markedFile ?? null })) steps.push(diff)
  return steps
}

/** Reads a diff to the end. */
async function diffOf(world: World, scope: Scope, asked?: Asked): Promise<Diff> {
  return (await stepsOf(world, scope, asked)).at(-1) as Diff
}

/** Writes the files as the tree would: `R old → new +1 -1`. */
function namesOf({ files }: Diff): string[] {
  return files.map(({ state, oldPath, path, added, removed }) => `${state} ${oldPath === null ? '' : `${oldPath} → `}${path} +${added} -${removed}`)
}

/** Finds a file of the diff. */
function fileIn({ files }: Diff, path: string): ChangedFile {
  const file = files.find(candidate => candidate.path === path)
  if (file === undefined) throw new Error(`not in the diff: ${path}`)
  return file
}

/** Writes what stands under a header: words, or each line as `old new mark text`. */
function underHeader(diff: Diff, path: string): string | string[] {
  const { body } = fileIn(diff, path)
  if (body.kind === 'note') return body.text
  if (body.kind === 'large') return `${body.lines} lines [ Show ]`
  if (body.kind !== 'hunks') return body.kind
  const marks = { same: ' ', added: '+', removed: '-', note: '\\' }
  return body.hunks.flatMap(({ oldStart, newStart, context, lines }) => [
    `@ ${oldStart} ${newStart}${context === null ? '' : ` ${context}`}`,
    ...lines.map(line => `${line.old ?? '.'} ${line.new ?? '.'} ${marks[line.kind]}${line.text}`),
  ])
}

describe('the files of each entry of the menu', () => {
  test('Branch lists everything since the branch left origin/main: committed, staged, not staged and untracked', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'branch')

    // Assert
    expect([diff.scope, diff.branch, diff.base, diff.isBaseMissing, diff.moreUntracked]).toEqual(['branch', 'feature', 'origin/main', false, 0])
    expect(namesOf(diff)).toEqual([
      'M :a "b"\t\\\u0001\u007f.txt +1 -0',
      'M app/[id]/page.tsx +1 -0',
      'M app/i/page.tsx +1 -0',
      'M becomes-link.txt +1 -2',
      'M blank.txt +1 -1',
      'A committed.ts +1 -0',
      'M dashes.sql +0 -1',
      'D deleted.txt +0 -1',
      'A docs/が.md +1 -0',
      'M docs/仕様 書.md +1 -0',
      'R edited-before.txt → edited.txt +1 -1',
      'A empty.ts +0 -0',
      'M image.png +0 -0',
      'M library +1 -1',
      'M line-ends.txt +1 -1',
      'M mode.sh +0 -0',
      'A nested +0 -0',
      'A new.png +0 -0',
      'A new.ts +2 -0',
      'M no-newline.txt +1 -1',
      'A outside +0 -0',
      'R renamed-before.txt → renamed.txt +0 -0',
      'A say "hi"\tnow\\.txt +1 -0',
      'M src/app.ts +1 -1',
      'A staged.ts +1 -0',
      'M two-places.txt +2 -2',
      'M windows.txt +1 -1',
      'A 日本 語.md +1 -0',
    ])
  })

  test('Unstaged lists what is not in the index yet, and untracked files as added', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'unstaged')

    // Assert
    expect([diff.scope, diff.branch, diff.base]).toEqual(['unstaged', 'feature', null])
    expect(namesOf(diff)).toEqual([
      'M :a "b"\t\\\u0001\u007f.txt +1 -0',
      'M app/[id]/page.tsx +1 -0',
      'M app/i/page.tsx +1 -0',
      'M becomes-link.txt +1 -2',
      'M blank.txt +1 -1',
      'M dashes.sql +0 -1',
      'D deleted.txt +0 -1',
      'A docs/が.md +1 -0',
      'M docs/仕様 書.md +1 -0',
      'M edited.txt +1 -1',
      'A empty.ts +0 -0',
      'M image.png +0 -0',
      'M library +1 -1',
      'M line-ends.txt +1 -1',
      'M mode.sh +0 -0',
      'A nested +0 -0',
      'A new.png +0 -0',
      'A new.ts +2 -0',
      'M no-newline.txt +1 -1',
      'A outside +0 -0',
      'A say "hi"\tnow\\.txt +1 -0',
      'M src/app.ts +1 -1',
      'M two-places.txt +2 -2',
      'M windows.txt +1 -1',
      'A 日本 語.md +1 -0',
    ])
  })

  test('Staged lists what the next commit would hold, without untracked files', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'staged')

    // Assert
    expect(namesOf(diff)).toEqual(['R edited-before.txt → edited.txt +0 -0', 'R renamed-before.txt → renamed.txt +0 -0', 'A staged.ts +1 -0'])
    expect(fileIn(diff, 'staged.ts').lineCount).toBe(1)
  })

  test('a session that runs in a subfolder sees the changes of the whole repository', async () => {
    // Act
    const inFolder = await diffOf(recorded('many kinds'), 'unstaged', { root: '/repo/src' })

    // Assert
    expect(inFolder.files).toHaveLength(25)
    expect(inFolder).toEqual(await diffOf(recorded('many kinds'), 'unstaged'))
  })

  test("a person's own Git settings, such as diff.external, diff.noprefix and color.ui, change nothing", async () => {
    for (const scope of ['branch', 'unstaged'] as const) {
      // Act
      const diff = await diffOf(recorded('many kinds, own settings'), scope, { root: '/repo/src' })

      // Assert
      expect(diff).toEqual(await diffOf(recorded('many kinds'), scope))
    }
  })

  test('a file taken out of the index that is still on disk stands there once', async () => {
    // Act
    const diff = await diffOf(recorded('taken out of the index'), 'branch')

    // Assert
    expect(namesOf(diff)).toEqual(['A a.ts +1 -0'])
  })

  test('only Git commands that read are run, but for the record of a turn', () => {
    // Arrange
    const recordings = Object.entries(RECORDINGS).filter(([name]) => !name.startsWith('a turn'))
    const commands = recordings.flatMap(([, recording]) => Object.keys(recording.runs).map(run => run.replace(/^.*?> /, '')))

    // Act
    const kinds = new Set(commands.filter(command => command.startsWith('git ')).map(command => command.replace(/^git (-c \S+ )*/, '').split(' ')[0]))
    const others = new Set(commands.filter(command => !command.startsWith('git ')))

    // Assert
    expect([...kinds].sort()).toEqual(['cat-file', 'diff', 'for-each-ref', 'grep', 'hash-object', 'log', 'ls-files', 'merge-base', 'rev-parse', 'show', 'symbolic-ref'])
    expect([...others].sort()).toEqual(['cp -p .git/index /record/index', 'mktemp -d', 'rm -rf /record'])
    // With a second name this one would move a branch
    expect(commands.filter(command => command.startsWith('git symbolic-ref')).every(command => command === 'git symbolic-ref --quiet --short HEAD')).toBe(true)
    // With `-w` this one would write
    expect(commands.filter(command => command.startsWith('git hash-object')).every(command => command === 'git hash-object -t tree /dev/null')).toBe(true)
  })
})

describe('Changes reads from a copy of the index, which Git writes and locks while it compares with the disk', () => {
  /** Notes what runs beside Git, and which index each `git diff` has. */
  function watched(world: World) {
    const seen: string[] = []
    const run: World['run'] = (argv, cwd, env) => {
      if (argv[0] !== 'git') seen.push(argv.join(' '))
      if (argv.includes('diff')) seen.push(`git diff on ${env.GIT_INDEX_FILE ?? 'the index of the repository'}`)
      return world.run(argv, cwd, env)
    }
    return { world: { ...world, run }, seen }
  }

  /** Has a program end with an error after all. */
  const failing = (world: World, program: string, error: Ran): World => ({
    ...world,
    run: async (...asked) => ({ ...(await world.run(...asked)), ...(asked[0].includes(program) ? error : {}) }),
  })

  for (const scope of ['branch', 'unstaged'] as const) {
    test(`a git commit during a reading of ${scope} finds no lock, and the copy is deleted after the reading`, async () => {
      // Arrange
      const { world, seen } = watched(recorded('many kinds'))

      // Act
      const diff = await diffOf(world, scope)

      // Assert
      expect(seen).toEqual(['mktemp -d', 'cp -p .git/index /record/index', 'git diff on /record/index', 'git diff on /record/index', 'rm -rf /record'])
      // Who opens the lines around a hunk later must not look for the copy
      expect(diff.sides?.env).toEqual({})
    })
  }

  test('a file that is staged during the reading is not left out: what Git tracks and what it does not come from the same copy', async () => {
    // Arrange
    const world = recorded('many kinds')
    const indexes = new Set<string>()
    const run: World['run'] = (argv, cwd, env) => {
      if (argv.includes('diff') || argv.includes('ls-files') || argv.includes('grep')) indexes.add(env.GIT_INDEX_FILE ?? 'the index of the repository')
      return world.run(argv, cwd, env)
    }

    // Act
    await diffOf({ ...world, run }, 'branch')

    // Assert
    expect([...indexes]).toEqual(['/record/index'])
  })

  test('the copy is deleted when another entry was picked before the reading has ended', async () => {
    // Arrange
    const { world, seen } = watched(recorded('many kinds'))
    const { $ } = standIn(world)

    // Act
    for await (const _ of readDiff($, '/repo', { scope: 'unstaged', base: null, commit: null, shownLargeFiles: [], markedFile: null })) break

    // Assert
    expect(seen).toEqual(['mktemp -d', 'cp -p .git/index /record/index', 'git diff on /record/index', 'rm -rf /record'])
  })

  test('the copy is deleted when Git fails', async () => {
    // Arrange
    const { world, seen } = watched(failing(recorded('many kinds'), 'diff', { exitCode: 128, stderr: 'fatal: bad object' }))

    // Act
    const failure = await diffOf(world, 'unstaged').catch(String)

    // Assert
    expect([failure, seen.at(-1)]).toEqual(['Error: fatal: bad object', 'rm -rf /record'])
  })

  for (const [name, program] of [
    ['there is no folder for the copy', 'mktemp'],
    ['the copy fails', 'cp'],
  ] as const) {
    test(`the changes show all the same when ${name}`, async () => {
      // Arrange
      const { world, seen } = watched(failing(recorded('many kinds'), program, { exitCode: 1, stderr: `${program}: No space left on device` }))

      // Act
      const diff = await diffOf(world, 'unstaged')

      // Assert
      expect(diff).toEqual(await diffOf(recorded('many kinds'), 'unstaged'))
      expect(seen).toContain('git diff on the index of the repository')
    })
  }
})

describe('Commit', () => {
  /** The commits of the recording, by their subjects. */
  const COMMITS = {
    nothing: 'f55d01de35fcc9121076543675b39bbd19b2b238',
    merge: '7c90efb6d6cd385589c90ab1a98969c440feb48f',
    every: '5e74178581eaf737720c6c4b6ce0aabe1bf178ee',
    base: 'c4cdabffb63e8dc4feb93ffac757e002a4a32893',
    gone: '0123456789012345678901234567890123456789',
  }

  test('a picked commit shows what it changed against its parent, and neither edits made since nor untracked files', async () => {
    // Act
    const diff = await diffOf(recorded('commits'), 'commit', { commit: COMMITS.every })

    // Assert
    expect([diff.scope, diff.commit?.name, diff.base, diff.moreUntracked]).toEqual(['commit', '5e74178 Every "kind" of\tchange 設定', null, 0])
    expect(namesOf(diff)).toEqual([
      'M :a "b"\t\\\u0001\u007f.txt +1 -0',
      'M app/[id]/page.tsx +1 -0',
      'M app/i/page.tsx +1 -0',
      'M becomes-link.txt +1 -2',
      'M blank.txt +1 -1',
      'M dashes.sql +0 -1',
      'D deleted.txt +0 -1',
      'A docs/が.md +1 -0',
      'M docs/仕様 書.md +1 -0',
      'R edited-before.txt → edited.txt +1 -1',
      'A empty.ts +0 -0',
      'M image.png +0 -0',
      'M library +1 -1',
      'M line-ends.txt +1 -1',
      'M mode.sh +0 -0',
      'A new.png +0 -0',
      'A new.ts +2 -0',
      'M no-newline.txt +1 -1',
      'A outside +1 -0',
      'R renamed-before.txt → renamed.txt +0 -0',
      'A say "hi"\tnow\\.txt +1 -0',
      'M src/app.ts +1 -1',
      'A staged.ts +1 -0',
      'M two-places.txt +2 -2',
      'M windows.txt +1 -1',
      'A 日本 語.md +1 -0',
    ])
  })

  test('its files have the same rows as in the other entries, with the number of lines they had in the commit', async () => {
    // Act
    const diff = await diffOf(recorded('commits'), 'commit', { commit: COMMITS.every })

    // Assert
    expect(underHeader(diff, 'src/app.ts')).toEqual([
      '@ 18 18 function main() {',
      '18 18  17',
      '19 19  18',
      '20 20  19',
      '21 . -20',
      '. 21 +twenty',
      '22 22  21',
      '23 23  22',
      '24 24  23',
    ])
    // On disk the file has one line by now
    expect(fileIn(diff, 'src/app.ts').lineCount).toBe(32)
    expect(['deleted.txt', 'image.png', 'mode.sh', 'empty.ts'].map(path => underHeader(diff, path))).toEqual(['none', 'Binary file', 'Mode 100644 → 100755', 'Empty file'])
  })

  test('the first commit shows all its files as added', async () => {
    // Act
    const diff = await diffOf(recorded('commits'), 'commit', { commit: COMMITS.base })

    // Assert
    expect(diff.commit?.name).toBe('c4cdabf base')
    expect(new Set(diff.files.map(({ state }) => state))).toEqual(new Set(['A']))
    expect(underHeader(diff, 'dashes.sql')).toEqual(['@ 0 1', '. 1 +-- a comment', '. 2 +select 1'])
  })

  test('a merge shows what it brought into the branch', async () => {
    // Act
    const diff = await diffOf(recorded('commits'), 'commit', { commit: COMMITS.merge })

    // Assert
    expect([diff.commit?.name, ...namesOf(diff)]).toEqual(["7c90efb Merge branch 'side' into feature", 'A side.ts +1 -0'])
  })

  test('without a picked one the newest commit shows, and so it does when Git no longer has the picked one', async () => {
    // Act
    const unpicked = await diffOf(recorded('commits'), 'commit')
    const gone = await diffOf(recorded('commits'), 'commit', { commit: COMMITS.gone })

    // Assert
    expect([unpicked.commit?.name, unpicked.files]).toEqual(['f55d01d nothing', []])
    expect(gone).toEqual(unpicked)
  })

  test('before the first commit there is none', async () => {
    // Act
    const diff = await diffOf(recorded('no commit yet'), 'commit')

    // Assert
    expect([diff.scope, diff.branch, diff.commit, diff.sides, diff.files]).toEqual(['commit', 'main', null, null, []])
  })

  test('the menu has the commits of the branch, newest first, by their short hash and subject', async () => {
    // Act
    const commits = await listCommits(standIn(recorded('commits')).$)
    const beforeTheFirst = await listCommits(standIn(recorded('no commit yet')).$)

    // Assert
    expect(commits.map(({ name }) => name)).toEqual([
      'f55d01d nothing',
      "7c90efb Merge branch 'side' into feature",
      '5e74178 Every "kind" of\tchange 設定',
      'f5d7dae side',
      'b7fcefc feature',
      '7db4952 submodule',
      'c4cdabf base',
    ])
    expect(commits[2]?.hash).toBe(COMMITS.every)
    expect(beforeTheFirst).toEqual([])
  })

  test("a person's own Git settings, such as log.showSignature, format.pretty and color.ui, change nothing", async () => {
    // Act
    const diffs = await Promise.all((['many kinds', 'many kinds, own settings'] as const).map(name => diffOf(recorded(name), 'commit')))
    const lists = await Promise.all((['many kinds', 'many kinds, own settings'] as const).map(name => listCommits(standIn(recorded(name)).$)))

    // Assert
    expect(namesOf(diffs[1] as Diff)).toEqual(['A committed.ts +1 -0'])
    expect(diffs[1]).toEqual(diffs[0] as Diff)
    expect(lists[1]).toEqual(lists[0] as { hash: string; name: string }[])
  })
})

describe('the oldest commit of a shallow clone', () => {
  test('says that the one before it is missing, and does not show the whole repository as added', async () => {
    // Act, Assert
    await expect(diffOf(recorded('a shallow clone'), 'commit')).rejects.toThrow('The commit before it is not in this shallow clone')
  })

  test('shows what it changed when the one before it was fetched on its own', async () => {
    // Act
    const diff = await diffOf(recorded('a shallow clone, with the parent fetched on its own'), 'commit')

    // Assert
    expect(namesOf(diff)).toEqual(['A new.ts +1 -0'])
  })
})

describe('Last turn', () => {
  /** Runs a turn that calls a tool which may write, and reads what it changed. */
  async function lastTurnOf(name: Parameters<typeof recordedTurn>[0], change: (world: World) => World = world => world) {
    const turn = recordedTurn(name)
    const world = change(turn)
    const commands: { command: string; env: Readonly<Record<string, string>> }[] = []
    const { $ } = standIn({
      ...world,
      run: (argv, cwd, env) => {
        commands.push({ command: argv.join(' '), env })
        return world.run(argv, cwd, env)
      },
    })
    // The mod runs in one session, and here the turn of the test before is still known
    await changeTurn($, () => null)
    await startTurn($, 'turn-1', null)
    await holdForStart($, 'toolu_1')
    turn.act()
    noteWritten()
    await endTurn($, 'turn-1')
    const steps: Diff[] = []
    for await (const diff of readDiff($, '/repo', { scope: 'last-turn', base: null, commit: null, shownLargeFiles: [], markedFile: null })) steps.push(diff)
    return { diff: steps.at(-1) as Diff, commands }
  }

  test('lists what the turn changed by any means, committed or not, and nothing that was changed before it', async () => {
    // Act
    const { diff } = await lastTurnOf('a turn')

    // Assert: `dirty.txt`, `untracked.txt`, `nested`, `ignored-later.txt` and `large-untouched.bin` were there before, the last
    // two are ignored since the turn, and `locked.txt` may not be read
    expect([diff.scope, diff.base, diff.commit, diff.moreUntracked]).toEqual(['last-turn', null, null, 0])
    expect(namesOf(diff)).toEqual([
      'A .gitignore +2 -0',
      'M committed.txt +1 -0',
      'D deleted.txt +0 -1',
      'M dirtier.txt +1 -0',
      'M edited.txt +1 -1',
      'M grown.txt +0 -0',
      'M large.bin +0 -0',
      'A new folder/cloned +0 -0',
      'A new folder/設定.ts +1 -0',
      'R renamed-before.txt → renamed.txt +0 -0',
    ])
  })

  test('a file that was changed before the turn and in it shows the lines of the turn only', async () => {
    // Act
    const { diff } = await lastTurnOf('a turn')

    // Assert
    expect(underHeader(diff, 'dirtier.txt')).toEqual(['@ 1 1', '1 1  a', '2 2  before', '. 3 +in the turn'])
    expect(underHeader(diff, 'edited.txt')).toEqual(['@ 17 17', '17 17  17', '18 18  18', '19 19  19', '20 . -20', '. 20 +twenty', '21 21  21', '22 22  22', '23 23  23'])
    expect(fileIn(diff, 'edited.txt').lineCount).toBe(30)
  })

  test('a file over 4 MiB and a repository inside this one are not copied, and say so', async () => {
    // Act
    const { diff, commands } = await lastTurnOf('a turn')

    // Assert
    expect(['grown.txt', 'large.bin', 'new folder/cloned'].map(path => underHeader(diff, path))).toEqual(['Too large to show', 'Too large to show', 'Git repository'])
    const excluded = commands.filter(({ command }) => command.includes(' add ')).map(({ command }) => command.split(' :(exclude,literal)').slice(1).sort())
    expect(excluded).toEqual([
      ['large-untouched.bin', 'large.bin', 'nested'],
      ['grown.txt', 'large-untouched.bin', 'large.bin', 'nested', 'new folder/cloned'],
    ])
  })

  test('a file that grows over 4 MiB or shrinks below it is not taken for the new name of another one, and a renamed file is', async () => {
    // Act
    const { diff } = await lastTurnOf('a turn that saved a file aside')

    // Assert: `app.log` was saved as `app.old.log` and grew, and `small.txt` took the place of the large `dump.bin`
    expect(namesOf(diff)).toEqual(['M app.log +0 -0', 'A app.old.log +50 -0', 'R plain.txt → constructor +0 -0', 'M dump.bin +0 -0', 'R moved-before.txt → moved.txt +0 -0', 'D small.txt +0 -50'])
    expect([underHeader(diff, 'app.log'), fileIn(diff, 'app.old.log').body.kind]).toEqual(['Too large to show', 'hunks'])
  })

  test('a turn that changed nothing has no files', async () => {
    // Act
    const { diff } = await lastTurnOf('a turn that changed nothing')

    // Assert
    expect([diff.files, diff.sides === null]).toEqual([[], false])
  })

  test('says so when the index could not be copied, and does not pass over a tracked file that .gitignore names', async () => {
    // Arrange
    const withoutCopy = (world: World): World => ({
      ...world,
      run: async (...asked) => ({ ...(await world.run(...asked)), ...(asked[0][0] === 'cp' ? { exitCode: 1, stderr: 'cp: Permission denied' } : {}) }),
      stat: path => (path === '/repo/.git/index' ? { size: 1, mtimeMs: 0 } : (world.stat?.(path) ?? { size: 0, mtimeMs: 0 })),
    })

    // Act
    const failure = await lastTurnOf('a turn that changed nothing', withoutCopy).catch(String)

    // Assert
    expect(failure).toBe('Error: Could not copy the index of Git')
  })

  test('before the first commit it shows what the turn added', async () => {
    // Act
    const { diff } = await lastTurnOf('a turn before the first commit')

    // Assert
    expect(namesOf(diff)).toEqual(['A b.ts +1 -0'])
  })

  test("a person's own Git settings change nothing: core.safecrlf, core.splitIndex, and a file outside a sparse checkout", async () => {
    // Act
    const { diff } = await lastTurnOf('a turn, own settings')

    // Assert
    expect(namesOf(diff)).toEqual(['M inside/a.ts +1 -0', 'A outside/new.ts +1 -0'])
  })

  test("no command of the record gets the repository's own index or objects to write to", async () => {
    // Act
    const { commands } = await lastTurnOf('a turn')

    // Assert
    const writing = commands.filter(({ command }) => /^git (-c \S+ )*(add|update-index|write-tree) /.test(command))
    expect(writing.length).toBe(6)
    // Else Git would run the person's `post-index-change` hook for an index that is none of theirs
    for (const { command } of writing) expect(command).toContain('-c core.hooksPath=/dev/null ')
    // And Git LFS would keep a copy of each changed file in the repository: `ls-files` and `write-tree` ask its filter too
    const onRecord = commands.filter(({ env }) => env.GIT_INDEX_FILE !== undefined)
    expect(onRecord.length).toBe(8)
    for (const { command } of onRecord) expect(command).toContain('-c lfs.storage=/record/lfs ')
    for (const { env } of writing) expect([env.GIT_INDEX_FILE, env.GIT_OBJECT_DIRECTORY, env.GIT_ALTERNATE_OBJECT_DIRECTORIES]).toEqual(['/record/index', '/record', '"/repo/.git/objects"'])
    const others = commands.filter(({ command }) => !command.startsWith('git ')).map(({ command }) => command)
    expect(others).toEqual(['mktemp -d', 'cp -p /repo/.git/index /record/index'])
  })
})

describe("what stands under a file's header", () => {
  test('a changed line stands between its neighbours with the number of each side, and the enclosing function is named', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'branch')

    // Assert
    expect(underHeader(diff, 'src/app.ts')).toEqual([
      '@ 18 18 function main() {',
      '18 18  17',
      '19 19  18',
      '20 20  19',
      '21 . -20',
      '. 21 +twenty',
      '22 22  21',
      '23 23  22',
      '24 24  23',
    ])
    expect(fileIn(diff, 'src/app.ts').lineCount).toBe(32)
  })

  test('two changes far apart are two pieces, each with the line numbers it starts at', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'branch')

    // Assert
    expect((underHeader(diff, 'two-places.txt') as string[]).filter(line => /^@|[-+]/.test(line))).toEqual([
      '@ 2 2',
      '5 . -5',
      '. 5 +five',
      '@ 32 32',
      '35 . -35',
      '. 35 +thirty-five',
    ])
  })

  test('names with brackets, quotes, tabs, spaces and Japanese letters have their own diff', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'branch')

    // Assert
    expect(underHeader(diff, 'app/[id]/page.tsx')).toEqual(['@ 1 1', '1 1  page', '. 2 +more'])
    expect(underHeader(diff, 'app/i/page.tsx')).toEqual(['@ 1 1', '1 1  other page', '. 2 +more'])
    expect(underHeader(diff, ':a "b"\t\\\u0001\u007f.txt')).toEqual(['@ 1 1', '1 1  same', '. 2 +more'])
    expect(underHeader(diff, 'docs/仕様 書.md')).toEqual(['@ 1 1', '1 1  は', '. 2 +が'])
    expect(underHeader(diff, 'say "hi"\tnow\\.txt')).toEqual(['@ 0 1', '. 1 +hi'])
    expect(underHeader(diff, '日本 語.md')).toEqual(['@ 0 1', '. 1 +は'])
    expect(underHeader(diff, 'docs/が.md')).toEqual(['@ 0 1', '. 1 +が'])
  })

  test('a renamed file shows its edits, and nothing when only the name changed', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'branch')

    // Assert
    expect(underHeader(diff, 'edited.txt')).toEqual([
      '@ 7 7',
      '7 7  107',
      '8 8  108',
      '9 9  109',
      '10 . -110',
      '. 10 +ten',
      '11 11  111',
      '12 12  112',
      '13 13  113',
    ])
    expect(underHeader(diff, 'renamed.txt')).toBe('none')
  })

  test('a file that moved and a new one like it have their own diff each, although Git pairs them otherwise among fewer files', async () => {
    // Act
    const diff = await diffOf(recorded('a page that moved and a new one like it'), 'staged')

    // Assert
    expect(namesOf(diff)).toEqual(['D app/about/page.tsx +0 -1', 'A app/profile/page.tsx +42 -0', 'R app/settings/page.tsx → app/settings/SettingsPage.tsx +1 -1'])
    expect(underHeader(diff, 'app/profile/page.tsx')).toHaveLength(43)
    expect((underHeader(diff, 'app/settings/SettingsPage.tsx') as string[]).filter(line => /^@|[-+]/.test(line))).toEqual([
      '@ 5 5 export default function Page() {',
      '8 . -  line 7',
      '. 8 +  line seven',
    ])
  })

  test('words stand where there are no lines: mode, binary, empty, link and repository', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'branch')

    // Assert
    expect(underHeader(diff, 'mode.sh')).toBe('Mode 100644 → 100755')
    expect(underHeader(diff, 'image.png')).toBe('Binary file')
    expect(underHeader(diff, 'new.png')).toBe('Binary file')
    expect(underHeader(diff, 'empty.ts')).toBe('Empty file')
    expect(underHeader(diff, 'outside')).toBe('Symbolic link')
    expect(underHeader(diff, 'nested')).toBe('Git repository')
    expect(underHeader(diff, 'deleted.txt')).toBe('none')
  })

  test('a file that became a link has one diff: its lines went, the link came', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'branch')

    // Assert
    expect(underHeader(diff, 'becomes-link.txt')).toEqual(['@ 1 1', '1 . -one', '2 . -two', '. 1 +mode.sh', '. . \\No newline at end of file'])
  })

  test('a submodule shows the commit it was on and the one it is on', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'branch')

    // Assert
    const lines = underHeader(diff, 'library') as string[]
    expect(lines.map(line => line.replace(/[0-9a-f]{40}/, '<commit>'))).toEqual(['@ 1 1', '1 . -Subproject commit <commit>', '. 1 +Subproject commit <commit>'])
  })

  test('a submodule with edits nobody committed says so, where its commit is the same', async () => {
    // Act
    const diff = await diffOf(recorded('a submodule with edits nobody committed'), 'unstaged')

    // Assert
    expect(namesOf(diff)).toEqual(['M library +0 -0'])
    expect(underHeader(diff, 'library')).toBe('Uncommitted changes')
  })

  test('a missing newline at the end is a row of its own on each side', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'branch')

    // Assert
    expect(underHeader(diff, 'no-newline.txt')).toEqual([
      '@ 1 1',
      '1 1  same',
      '2 . -old',
      '. . \\No newline at end of file',
      '. 2 +new',
      '. . \\No newline at end of file',
    ])
    expect(underHeader(diff, 'new.ts')).toEqual(['@ 0 1', '. 1 +one', '. 2 +two', '. . \\No newline at end of file'])
  })

  test('a Windows line end is not drawn, unless it is all that changed', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'branch')

    // Assert
    expect(underHeader(diff, 'windows.txt')).toEqual(['@ 1 1', '1 1  one', '2 . -two', '. 2 +2', '3 3  three'])
    expect(underHeader(diff, 'line-ends.txt')).toEqual(['@ 1 1', '1 . -one␍', '. 1 +one', '2 2  two'])
  })

  test('a removed SQL comment is a line of the file, not the head of a patch', async () => {
    // Act
    const diff = await diffOf(recorded('many kinds'), 'branch')

    // Assert
    expect(underHeader(diff, 'dashes.sql')).toEqual(['@ 1 1', '1 . --- a comment', '2 1  select 1'])
  })
})

describe('a file in conflict', () => {
  test('Branch and Unstaged show it once, with U and the marks of the conflict', async () => {
    for (const [scope, firstLines] of [
      ['branch', ['@ 1 1', '1 1  a', '2 . -b', '. 2 +<<<<<<< HEAD']],
      ['unstaged', ['@ 1 1', '1 1  a', '. 2 +<<<<<<< HEAD', '2 3  here']],
    ] as const) {
      // Act
      const diff = await diffOf(recorded('conflict'), scope)

      // Assert
      expect(diff.files.map(({ state, path }) => `${state} ${path}`)).toEqual(['U both.txt', 'U removed-here.txt'])
      expect(underHeader(diff, 'both.txt').slice(0, 4)).toEqual([...firstLines])
    }
  })

  test('Staged says Conflict, since the index holds no result', async () => {
    // Act
    const diff = await diffOf(recorded('conflict'), 'staged')

    // Assert
    expect(namesOf(diff)).toEqual(['U both.txt +0 -0', 'U removed-here.txt +0 -0'])
    expect(underHeader(diff, 'both.txt')).toBe('Conflict')
  })

  test('a file that one side removed has no lines to compare in Unstaged, so it says Conflict', async () => {
    // Act
    const diff = await diffOf(recorded('conflict'), 'unstaged')

    // Assert
    expect(underHeader(diff, 'removed-here.txt')).toBe('Conflict')
  })
})

describe('what the branch is compared with', () => {
  test('without a remote it is main', async () => {
    // Act
    const diff = await diffOf(recorded('bases'), 'branch')

    // Assert
    expect([diff.branch, diff.base, namesOf(diff)]).toEqual(['feature', 'main', ['M a.ts +1 -0']])
  })

  test('a picked base wins, and one that was deleted falls back to the default', async () => {
    // Act
    const picked = await diffOf(recorded('bases'), 'branch', { base: 'feature' })
    const gone = await diffOf(recorded('bases'), 'branch', { base: 'gone' })

    // Assert
    expect([picked.base, picked.files]).toEqual(['feature', []])
    expect(gone.base).toBe('main')
  })

  test('on a detached HEAD the left name is the short commit; an origin/HEAD that leads nowhere is passed over', async () => {
    // Act
    const diff = await diffOf(recorded('detached'), 'branch')

    // Assert
    expect(diff.branch).toMatch(/^[0-9a-f]{7}$/)
    expect([diff.base, namesOf(diff)]).toEqual(['origin/master', ['M a.ts +1 -0']])
  })

  test('with no base, no commit yet or no common commit Changes shows Unstaged and says that the base is missing', async () => {
    for (const [name, branch, files] of [
      ['only main', 'main', ['M a.ts +1 -0']],
      ['no commit yet', 'main', ['A new.ts +1 -0']],
      ['two histories', 'pages', ['M a.ts +1 -0']],
    ] as const) {
      // Act
      const diff = await diffOf(recorded(name), 'branch')

      // Assert
      expect([diff.scope, diff.isBaseMissing, diff.branch, diff.base]).toEqual(['unstaged', true, branch, null])
      expect(namesOf(diff)).toEqual([...files])
    }
  })

  test('before the first commit Staged lists what was added', async () => {
    // Act
    const diff = await diffOf(recorded('no commit yet'), 'staged')

    // Assert
    expect(namesOf(diff)).toEqual(['A staged.ts +1 -0'])
  })

  test('a folder without Git has no top folder', async () => {
    // Act
    const top = await findTop(standIn(recorded('no repository')).$)

    // Assert
    expect(top).toBeNull()
  })
})

/** One made-up changed file: its name, how many lines were added, and the text of each. */
type MadeFile = { path: string; added: number; text?: string }

/** Answers as Git would in a repository on `main` whose only changes are these. No patch is longer than 4 MiB allows. */
function madeUp(changed: MadeFile[], untracked: { path: string; size: number; lines?: number }[] = []): World & { patchSizes: number[] } {
  const patchSizes: number[] = []
  const patchOf = ({ path, added, text = 'x' }: MadeFile) =>
    `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1,${added} @@\n${`+${text}\n`.repeat(added)}`
  const run = (argv: readonly string[]): Ran => {
    const paths = new Set(argv.slice(argv.indexOf('--') + 1))
    if (argv.includes('--show-toplevel')) return { stdout: '/repo\n' }
    if (argv.includes('symbolic-ref')) return { stdout: 'main\n' }
    if (argv.includes('ls-files')) return { stdout: untracked.map(({ path }) => `${path}\0`).join('') }
    if (argv.includes('grep')) return { stdout: untracked.flatMap(({ path, lines }) => (paths.has(path) && lines ? [`${path}\0${lines}\n`] : [])).join('') }
    if (argv.includes('--raw')) {
      const names = changed.map(({ path }) => `:100644 100644 1 2 M\0${path}\0`).join('')
      return { stdout: names + changed.map(({ path, added }) => `${added}\t0\t${path}\0`).join('') }
    }
    if (!argv.includes('--patch')) return { exitCode: 0 }
    const asked = changed.filter(({ path }) => paths.has(path))
    patchSizes.push(asked.length)
    const patch = asked.map(patchOf).join('')
    return { stdout: patch.slice(0, 4 * 1024 * 1024), isStdoutTruncated: patch.length > 4 * 1024 * 1024 }
  }
  return {
    patchSizes,
    run,
    list: () => untracked.map(({ path, size }) => ({ name: path, kind: 'file', size, isLink: false })),
    read: path => (path.endsWith('.bin') ? 'a\0' : 'line\n'),
  }
}

describe('more than can be shown at once', () => {
  test('a diff of many thousand lines does not make the list of files too long to read: real Git sends no patch with it', () => {
    // Arrange: some arguments, such as -U3, have Git add every patch to the list
    const answers = (Object.values(RECORDINGS) as unknown as Recording[]).flatMap(({ runs }) => Object.entries(runs))

    // Act
    const lists = answers.flatMap(([command, [, stdout]]) => (command.includes(' --raw ') ? [stdout] : []))

    // Assert
    expect(lists.length).toBeGreaterThan(5)
    expect(lists.filter(list => list.includes('diff --git'))).toEqual([])
  })

  test('the list with its counts comes first, then the patches 200 files at a time, the marked file before all others', async () => {
    // Arrange
    const world = madeUp(Array.from({ length: 450 }, (_, index) => ({ path: `f${1000 + index}.ts`, added: 1 })))

    // Act
    const steps = await stepsOf(world, 'staged', { markedFile: 'f1449.ts' })

    // Assert
    const waiting = steps.map(({ files }) => files.filter(({ body }) => body.kind === 'waiting').length)
    expect(waiting).toEqual([450, 250, 50, 0])
    expect(world.patchSizes).toEqual([200, 200, 50])
    expect(fileIn(steps[0] as Diff, 'f1449.ts').added).toBe(1)
    expect(underHeader(steps[1] as Diff, 'f1449.ts')).toEqual(['@ 0 1', '. 1 +x'])
  })

  test('patches over 4 MiB are read again in halves, and a file that alone is too much says so', async () => {
    // Arrange
    const wide = 'w'.repeat(1_000)
    const world = madeUp([
      { path: 'a.ts', added: 1_500, text: wide },
      { path: 'b.ts', added: 1_500, text: wide },
      { path: 'c.ts', added: 1_500, text: wide },
      { path: 'd.ts', added: 1, text: 'w'.repeat(5 * 1024 * 1024) },
    ])

    // Act
    const diff = await diffOf(world, 'staged')

    // Assert
    expect(world.patchSizes).toEqual([4, 2, 2, 1, 1])
    expect(['a.ts', 'b.ts', 'c.ts'].map(path => underHeader(diff, path).length)).toEqual([1_501, 1_501, 1_501])
    expect(underHeader(diff, 'd.ts')).toBe('Too large to show')
  })

  test('a file of more than 2,000 changed lines waits for Show', async () => {
    // Arrange
    const world = madeUp([
      { path: 'fits.ts', added: 2_000 },
      { path: 'large.ts', added: 8_200 },
    ])

    // Act
    const diff = await diffOf(world, 'staged')
    const shown = await diffOf(world, 'staged', { shownLargeFiles: ['large.ts'] })

    // Assert
    expect(underHeader(diff, 'fits.ts')).toHaveLength(2_001)
    expect(underHeader(diff, 'large.ts')).toBe('8200 lines [ Show ]')
    expect(underHeader(shown, 'large.ts')).toHaveLength(8_201)
  })

  test('files after the first 50,000 changed lines wait for Show', async () => {
    // Arrange
    const world = madeUp(Array.from({ length: 27 }, (_, index) => ({ path: `f${10 + index}.ts`, added: 2_000 })))

    // Act
    const diff = await diffOf(world, 'staged')

    // Assert
    expect(underHeader(diff, 'f34.ts')).toHaveLength(2_001)
    expect(underHeader(diff, 'f35.ts')).toBe('2000 lines [ Show ]')
    expect(underHeader(diff, 'f36.ts')).toBe('2000 lines [ Show ]')
  })

  test('a line of a million characters is kept up to 10,000', async () => {
    // Arrange
    const world = madeUp([{ path: 'bundle.js', added: 1, text: 'm'.repeat(1_000_000) }])

    // Act
    const diff = await diffOf(world, 'staged')

    // Assert
    expect(underHeader(diff, 'bundle.js')).toEqual(['@ 0 1', `. 1 +${'m'.repeat(10_000)}`])
  })

  test('of 501 untracked files the first 500 are listed and the other one is counted', async () => {
    // Arrange
    const world = madeUp(
      [],
      Array.from({ length: 501 }, (_, index) => ({ path: `f${1000 + index}.ts`, size: 5, lines: 1 })),
    )

    // Act
    const diff = await diffOf(world, 'unstaged')

    // Assert
    expect([diff.files.length, diff.files.at(-1)?.path, diff.moreUntracked]).toEqual([500, 'f1499.ts', 1])
  })

  test('a list of untracked files over 4 MiB, which Claude Code cuts, says that there are more than it counts', async () => {
    // Arrange: the last name is not whole
    const names = Array.from({ length: 700 }, (_, index) => ({ path: `f${1000 + index}.ts`, size: 5, lines: 1 }))
    const world = madeUp([], names)
    const run = (argv: readonly string[], cwd: string) =>
      argv.includes('ls-files') ? { stdout: `${names.map(({ path }) => `${path}\0`).join('')}f17`, isStdoutTruncated: true } : world.run(argv, cwd, {})

    // Act
    const cut = await diffOf({ ...world, run }, 'unstaged')
    const whole = await diffOf(world, 'unstaged')

    // Assert
    expect([cut.files.length, cut.moreUntracked, cut.isUntrackedCut]).toEqual([500, 200, true])
    expect([whole.files.length, whole.moreUntracked, whole.isUntrackedCut]).toEqual([500, 200, false])
  })

  test('an untracked file over 1 MiB waits for Show; over 4 MiB there is nothing to show, and nothing counts its lines', async () => {
    // Arrange
    const world = madeUp(
      [],
      [
        { path: 'log.txt', size: 1024 * 1024 + 1, lines: 300 },
        { path: 'dump.txt', size: 5 * 1024 * 1024, lines: 9 },
        { path: 'disk.bin', size: 5 * 1024 * 1024 * 1024 },
      ],
    )

    // Act
    const diff = await diffOf(world, 'unstaged')

    // Assert
    expect(underHeader(diff, 'log.txt')).toBe('300 lines [ Show ]')
    expect(namesOf(diff)).toContain('A dump.txt +0 -0')
    expect(underHeader(diff, 'dump.txt')).toBe('Too large to show')
    expect(underHeader(diff, 'disk.bin')).toBe('Binary file')
  })

  test('an untracked file that is gone before it is read is left out', async () => {
    // Arrange
    const world = madeUp(
      [],
      [
        { path: 'gone.ts', size: 5, lines: 1 },
        { path: 'here.ts', size: 5, lines: 1 },
      ],
    )
    const read = (path: string) => {
      if (path === '/repo/gone.ts') throw new Error('sidepanel: $.fs.read(/repo/gone.ts) failed: ENOENT')
      return 'line\n'
    }

    // Act
    const diff = await diffOf({ ...world, read }, 'unstaged')

    // Assert
    expect(namesOf(diff)).toEqual(['A here.ts +1 -0'])
  })

  test('an untracked file that may not be read stays in the list and says so', async () => {
    // Arrange: Git counts no line in it either
    const world = madeUp([], [{ path: 'locked.env', size: 5 }])
    const read = () => {
      throw new Error('sidepanel: $.fs.read(/repo/locked.env) failed: EACCES')
    }

    // Act
    const diff = await diffOf({ ...world, read }, 'unstaged')

    // Assert
    expect(namesOf(diff)).toEqual(['A locked.env +0 -0'])
    expect(underHeader(diff, 'locked.env')).toBe('Not readable')
  })

  test('a list of files over 4 MiB is an error, not a diff without counts', async () => {
    // Arrange
    const world = madeUp([])
    const run = (argv: readonly string[], cwd: string) => (argv.includes('--raw') ? { stdout: ':100644 1', isStdoutTruncated: true } : world.run(argv, cwd, {}))

    // Act
    const reading = diffOf({ ...world, run }, 'staged')

    // Assert
    await expect(reading).rejects.toThrow('Too many changed files')
  })
})

describe('the menu of the base and All files', () => {
  test('the menu has local and remote branches, and not origin/HEAD, which is no branch', async () => {
    // Act
    const bases = await listBases(standIn(recorded('many kinds')).$)

    // Assert
    expect([...bases].sort()).toEqual(['feature', 'main', 'origin/main'])
  })

  test('a local branch named like a remote one is one entry with it, since only one of the two can be picked by that name', async () => {
    // Arrange
    const run = (argv: readonly string[]) => ({ stdout: argv.includes('for-each-ref') ? 'feature \norigin/main \nmain \norigin/main \n' : '/repo\n' })

    // Act
    const bases = await listBases(standIn({ run }).$)

    // Assert
    expect(bases).toEqual(['feature', 'origin/main', 'main'])
  })

  test('the menu ends after the 50 branches with the newest commits', async () => {
    // Arrange
    const names = Array.from({ length: 70 }, (_, index) => `branch-${index}`)
    const run = (argv: readonly string[]) => ({
      stdout: argv.includes('for-each-ref') ? `origin/HEAD refs/remotes/origin/main\n${names.join(' \n')} \n` : '/repo\n',
    })

    // Act
    const bases = await listBases(standIn({ run }).$)

    // Assert
    expect([bases.length, bases[0], bases[49]]).toEqual([50, 'branch-0', 'branch-49'])
  })

  test('a folder of All files has folders first, dot folders too, each group by name', async () => {
    // Act
    const entries = await listFolder(standIn(recorded('many kinds')).$, '')

    // Assert
    expect(entries.filter(entry => entry.isFolder).map(entry => entry.name)).toEqual(['.git', 'app', 'docs', 'library', 'nested', 'src'])
    expect(entries.slice(6).map(entry => entry.name)).toEqual([
      ':a "b"\t\\\u0001\u007f.txt',
      '.gitignore',
      'becomes-link.txt',
      'blank.txt',
      'build.log',
      'committed.ts',
      'dashes.sql',
      'edited.txt',
      'empty.ts',
      'image.png',
      'line-ends.txt',
      'mode.sh',
      'new.png',
      'new.ts',
      'no-newline.txt',
      'outside',
      'renamed.txt',
      'say "hi"\tnow\\.txt',
      'staged.ts',
      'two-places.txt',
      'windows.txt',
      '日本 語.md',
    ])
    expect(await listFolder(standIn(recorded('many kinds'), '/repo/src').$, 'src')).toEqual([{ name: 'app.ts', isFolder: false }])
  })

  test('a folder that may not be read says so and is not shown as empty; one that is gone is empty', async () => {
    // Arrange
    const list = (code: string) => () => {
      throw new Error(`sidepanel: $.fs.list(/repo/locked) failed: ${code}`)
    }

    // Act
    const locked = await listFolder(standIn({ ...recorded('many kinds'), list: list('EACCES') }).$, 'locked').catch(String)
    const gone = await listFolder(standIn({ ...recorded('many kinds'), list: list('ENOENT') }).$, 'gone')

    // Assert
    expect(locked).toContain('EACCES')
    expect(gone).toEqual([])
  })

  test('the filter searches tracked and untracked files of the whole repository', async () => {
    // Act
    const { paths } = await listKnownFiles(standIn(recorded('many kinds')).$)

    // Assert
    expect(paths).toContain('app/i/page.tsx')
    expect(paths).toContain('say "hi"\tnow\\.txt')
    expect(paths).not.toContain('nested/')
    expect(paths).not.toContain('build.log')
  })
})
