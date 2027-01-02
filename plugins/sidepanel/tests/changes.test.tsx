import type { ProcessRunResult } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import { adoptDiff } from '../hooks/changes/adoptDiff'
import { getLists } from '../hooks/changes/folderState'
import { forgetPullRequest, getPullRequest, readPullRequest, requestPullRequest } from '../hooks/changes/git/pullRequest'
import { goToFile } from '../hooks/changes/goToFile'
import { loadLists } from '../hooks/changes/loadLists'
import { readChangesView } from '../hooks/changes/readChangesView'
import { scrollChanges } from '../hooks/changes/scrollChanges'
import type { ChangedFile, Commit, Diff, DiffStatus } from '../hooks/changes/types'
import { changeView, FIRST_VIEW } from '../hooks/changes/viewState'
import { viewToKeep } from '../hooks/changes/viewToKeep'
import { takePanel } from '../hooks/keptPanel'
import type { ChangesView } from '../types'
import { changed, changesWorld, clientKeysOf, diffOf, hunk, mountChanges, raise } from './changesWorld'

/** The file of the drawings in the spec. */
const MENU: ChangedFile = changed(
  'src-tauri/src/menu.rs',
  [
    hunk(89, 89, [
      '     let mut tray_menu = MenuBuilder::new(app)',
      '         .item(&toggle_item(app)?)',
      '         .item(&settings_item(app)?)',
      '+        .item(&check_for_updates_item(app)?)',
      '         .separator();',
    ]),
    hunk(113, 114, [' ', ' fn app_menu(app: &AppHandle) {', '-    about(None)', '+    about(Some(app))']),
  ],
  { added: 14, removed: 8 },
)

/** Files around it, so that the counts are those of the spec. */
const SPEC_FILES: ChangedFile[] = [
  MENU,
  changed('.github/workflows/safe.yml', [], { state: 'D', added: 0, removed: 37, body: { kind: 'none' } }),
  changed('app/components/AboutSignage.test.tsx', [hunk(0, 1, ['+test'])], { state: 'A', added: 68 }),
  changed('app/components/SettingsPage.tsx', [hunk(1, 1, ['-a', '+b'])], { added: 417, removed: 181 }),
]

/** A file of many changed lines, `line 1` and so on. */
const longFile = (path: string, lines: number): ChangedFile =>
  changed(path, [hunk(0, 1, Array.from({ length: lines }, (_, index) => `+line ${index + 1}`))], { state: 'A', lineCount: lines })

/** Two commits as the menu lists them. */
const NEWEST: Commit = { hash: '1111111111111111111111111111111111111111', name: '1111111 Read the theme from Ghostty' }
const OLDER: Commit = { hash: '2222222222222222222222222222222222222222', name: '2222222 Add the menu' }

/** The rows of the code alone. */
const codeOf = (screen: string[]) => screen.slice(2)

describe('the docked panel at 58 columns', () => {
  test('two rows stand above the code, which has the whole width', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 9 })
    await world.start()
    await world.read(diffOf(SPEC_FILES))

    // Act
    const ui = await mountChanges($, on, world)

    // Assert
    expect(await ui.screen()).toEqual([
      'Branch⌄ +499 -226 origin/main⌄            ⟳ ◧ ≡ ▥ 4 [ PR ]',
      'RS src-tauri/src/menu.rs                            +14 -8',
      '     ⌃ 88 unmodified lines',
      '  89     let mut tray_menu = MenuBuilder::new(app)',
      '  90         .item(&toggle_item(app)?)',
      '  91         .item(&settings_item(app)?)',
      '▌ 92         .item(&check_for_updates_item(app)?)',
      '  93         .separator();',
      '     ↕ 20 unmodified lines',
    ])
  })

  test('without a pull request its button is dim words that nobody can press', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 9 })
    await world.start()
    await world.read(diffOf(SPEC_FILES))

    // Act
    const ui = await mountChanges($, on, world)
    await ui.screen()

    // Assert
    expect((await ui.find({ type: 'Text', text: '[ PR ]' }))?.props.color).toBe('inactive')
    expect(await ui.find({ type: 'Button', text: 'PR' })).toBeUndefined()
  })

  test('▥ opens the tree over the diff with the filter first, and a file in it closes the tree and comes to the top', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 16 })
    await world.start()
    await world.read(diffOf([...SPEC_FILES, longFile('zoo.ts', 40)]))
    const ui = await mountChanges($, on, world)

    // Act
    await ui.press({ key: 'files' })
    const opened = await ui.screen()
    await ui.press({ key: 'tree changed zoo.ts' })
    const gone = await ui.screen()

    // Assert
    expect(opened).toEqual([
      'Branch⌄ +539 -226 origin/main⌄            ⟳ ◧ ≡ ▥ 5 [ PR ]',
      '╭────────────────────────────────────────────────────────╮',
      '│⌕ Filter files                                          │',
      '│⌄ Changed files                                         │',
      '│  ⌄ .github                                             │',
      '│    ⌄ workflows                                         │',
      '│      YM safe.yml                                  -37 D│',
      '│  ⌄ app                                                 │',
      '│    ⌄ components                                        │',
      '│      TS AboutSignage.test.tsx                     +68 A│',
      '│      TS SettingsPage.tsx                    +417 -181 M│',
      '│  ⌄ src-tauri                                           │',
      '│    ⌄ src                                               │',
      '│      RS menu.rs                                +14 -8 M│',
      '│  TS zoo.ts                                        +40 A│',
      '╰────────────────────────────────────────────────────────╯',
    ])
    expect(gone.slice(1, 4)).toEqual(['TS zoo.ts                                           +40 -0', '▌  1 line 1', '▌  2 line 2'])
  })

  test('▥ names what changed for five seconds, and a press then goes there', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 9 })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 30), MENU]))
    const ui = await mountChanges($, on, world)
    const first = (await ui.screen())[0]

    // Act
    await world.read(diffOf([longFile('a.ts', 30), { ...MENU, added: 15 }]))
    const named = (await ui.screen())[0]
    await ui.press({ key: 'files' })
    const gone = await ui.screen()
    await world.advance(5000)
    const later = (await ui.screen())[0]

    // Assert
    expect([first, named, later]).toEqual([
      'Branch⌄ +44 -8 origin/main⌄          ⟳ ◧ ≡ ▥ 2 [ Open PR ]',
      'Branch⌄ +45 -8 origin/main⌄  ⟳ ◧ ≡ ▥ menu.rs +15 -8 [ PR ]',
      'Branch⌄ +45 -8 origin/main⌄          ⟳ ◧ ≡ ▥ 2 [ Open PR ]',
    ])
    expect(gone[1]).toBe('RS src-tauri/src/menu.rs                            +15 -8')
  })

  test('with several changed files ▥ counts them, and a press opens the tree', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 9 })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 3), longFile('b.ts', 3)]))
    const ui = await mountChanges($, on, world)

    // Act
    await world.read(diffOf([longFile('a.ts', 4), longFile('b.ts', 4)]))
    const named = (await ui.screen())[0]
    await ui.press({ key: 'files' })
    const opened = (await ui.screen())[2]

    // Assert
    expect(named).toContain('▥ 2 files changed')
    expect(opened).toContain('⌕ Filter files')
  })
})

describe('a wide panel', () => {
  test('the scope row, the icons, and the tree beside a unified diff', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 89, rows: 11 })
    await world.start()
    await world.read(diffOf(SPEC_FILES))

    // Act
    const ui = await mountChanges($, on, world)

    // Assert
    expect(await ui.screen()).toEqual([
      ' Branch ⌄ +499 -226   main → origin/main ⌄                                    [ Open PR ]',
      ' ⟳  ◧  ≡                                                     ⌕ Filter files             ▥',
      ' RS src-tauri/src/menu.rs                              +14 -8│⌄ Changed files',
      '      ⌃ 88 unmodified lines                                  │ ⌄ .github',
      '   89     let mut tray_menu = MenuBuilder::new(app)          │  ⌄ workflows',
      '   90         .item(&toggle_item(app)?)                      │   YM safe.yml        -37 D',
      '   91         .item(&settings_item(app)?)                    │ ⌄ app',
      ' ▌ 92         .item(&check_for_updates_item(app)?)           │  ⌄ components',
      '   93         .separator();                                  │   TS AboutSi…est.tsx +68 A',
      '      ↕ 20 unmodified lines                                  │   TS Sett….tsx +417 -181 M',
      '  114                                                        │ ⌄ src-tauri',
    ])
  })
})

describe('the words in the place of a diff', () => {
  const ready = (diff: Partial<Diff>, rest: { isRefreshing?: boolean; error?: string } = {}): DiffStatus => ({
    kind: 'ready',
    diff: diffOf([], diff),
    isRefreshing: false,
    error: null,
    ...rest,
  })
  const noted = (text: string) => ready({ files: [changed('a.bin', [], { body: { kind: 'note', text } })] })

  const CASES: [string, DiffStatus, string[]][] = [
    ['before the first reading', { kind: 'loading' }, ['Loading…']],
    ['outside a repository', { kind: 'no-repository' }, ['Not a Git repository']],
    ['when Git fails at once', { kind: 'failed', error: 'git: not found' }, ['Could not read the changes: git: not found  [ Retry ]']],
    ['when Git fails on a refresh', ready({ files: [MENU] }, { error: 'index.lock' }), ['Could not refresh: index.lock  [ Retry ]', 'RS src-tauri/src/menu.rs                            +14 -8']],
    ['without changes', ready({}), ['No changes against origin/main']],
    ['without a base', ready({ scope: 'unstaged', isBaseMissing: true, base: null }), ['No base to compare with. Showing Unstaged.', 'No unstaged changes']],
    ['before the first commit', ready({ scope: 'commit', sides: null, base: null }), ['No commits yet']],
    ['for a commit that changed nothing', ready({ scope: 'commit', base: null, commit: NEWEST }), ['No changes in this commit']],
    ['for a binary file', noted('Binary file'), ['BI a.bin                                             +0 -0', '     Binary file']],
    ['for an empty file', noted('Empty file'), ['BI a.bin                                             +0 -0', '     Empty file']],
    ['for another file mode', noted('Mode 100644 → 100755'), ['BI a.bin                                             +0 -0', '     Mode 100644 → 100755']],
    ['for a conflict', noted('Conflict'), ['BI a.bin                                             +0 -0', '     Conflict']],
    ['for a repository inside this one', noted('Git repository'), ['BI a.bin                                             +0 -0', '     Git repository']],
    [
      'for a file that only got another name',
      ready({ files: [changed('src/new.rs', [], { oldPath: 'src/old.rs', state: 'R', body: { kind: 'none' } })] }),
      ['RS src/old.rs → src/new.rs                           +0 -0', ''],
    ],
    [
      'for more than 500 untracked files',
      ready({ files: [changed('a.ts', [], { body: { kind: 'none' } })], moreUntracked: 1234 }),
      ['TS a.ts                                              +0 -0', '1,234 more untracked files'],
    ],
    ['for a large file', ready({ files: [changed('a.ts', [], { body: { kind: 'large', lines: 8200 } })] }), ['TS a.ts                                              +0 -0', '     8,200 lines  [ Show ]']],
  ]

  for (const [when, status, rows] of CASES) {
    test(`tell what is the matter ${when}`, async ($, on) => {
      // Arrange
      const world = changesWorld({ columns: 58, rows: 6 })
      await world.start()

      // Act
      await adoptDiff(world.$, status)
      const ui = await mountChanges($, on, world)
      const screen = await ui.screen()

      // Assert
      // Without a repository there is nothing to choose, so the words stand alone
      expect(screen.slice(status.kind === 'no-repository' ? 0 : 1).slice(0, rows.length)).toEqual(rows)
    })
  }

  test('a file without a name of letters, a line feed in a name and an escape code in the code do not cost the drawing', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 })
    await world.start()

    // Act
    await world.read(diffOf([changed('odd\nname\u001b[31m.設定', [hunk(0, 1, ['+\tred \u001b[31m and \u0007', '+設定の区分'])])]))
    const ui = await mountChanges($, on, world)

    // Assert
    expect((await ui.screen()).slice(1, 4)).toEqual(['·· odd␊name␛[31m.設定                                +2 -0', '▌  1     red ␛[31m and ␇', '▌  2 設定の区分'])
  })

  test('`Refreshing…` stands in the free room, or in the place of the base where there is none', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 })
    await world.start()

    // Act
    await adoptDiff(world.$, ready({ files: [{ ...MENU, added: 12_499, removed: 226 }] }, { isRefreshing: true }))
    const ui = await mountChanges($, on, world)
    const narrow = (await ui.screen())[0]
    world.room.columns = 80
    const wider = (await ui.screen())[0]

    // Assert
    expect(narrow).toBe('Branch⌄ +12499 -226 Refreshing…⌄          ⟳ ◧ ≡ ▥ 1 [ PR ]')
    expect(wider).toBe('Branch⌄ +12499 -226 main → origin/main⌄ Refreshing…        ⟳ ◧ ≡ ▥ 1 [ Open PR ]')
  })
})

describe('the base in the scope row', () => {
  test('after a change from Staged to Branch nothing stands there until Git has told it, and `No base` only when there is none', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 }, { scope: 'staged' })
    await world.start()
    const files = [longFile('a.ts', 2)]
    await world.read(diffOf(files, { scope: 'staged', base: null }))
    const ui = await mountChanges($, on, world)
    const scopeRow = async () => (await ui.screen())[0]?.replace(/ {2,}/, '  ')
    await ui.screen()

    // Act
    await ui.press({ key: 'scope menu' })
    await ui.screen()
    await ui.press({ key: 'pick Branch' })
    const untilTheReading = await scopeRow()
    await world.read(diffOf(files))
    const withBase = await scopeRow()
    await world.read(diffOf(files, { scope: 'unstaged', base: null, isBaseMissing: true }))
    const withoutBase = await scopeRow()

    // Assert
    expect([untilTheReading, withBase, withoutBase]).toEqual([
      'Branch⌄ +2 -0  ⟳ ◧ ≡ ▥ 1 [ Open PR ]',
      'Branch⌄ +2 -0 origin/main⌄  ⟳ ◧ ≡ ▥ 1 [ Open PR ]',
      'Branch⌄ +2 -0 No base⌄  ⟳ ◧ ≡ ▥ 1 [ Open PR ]',
    ])
  })
})

describe('the commit in the scope row', () => {
  const ofCommit = (commit: Commit) => diffOf([longFile('a.ts', 2)], { scope: 'commit', base: null, commit, comparison: `commit ${commit.hash}` })
  const listOf = (...commits: Commit[]) => ({ stdout: commits.map(({ hash, name }) => `${hash} ${name}\n`).join('') })

  test('it stands where the base is, and is cut as the base is', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 }, { scope: 'commit' })
    await world.start()
    await world.read(ofCommit(NEWEST))
    const ui = await mountChanges($, on, world)

    // Act
    const narrow = (await ui.screen())[0]
    world.room.columns = 120
    const wide = (await ui.screen())[0]?.replace(/ {4,}/, '    ')

    // Assert
    expect(narrow).toBe('Commit⌄ +2 -0 1111111 Read the theme fr…⌄ ⟳ ◧ ≡ ▥ 1 [ PR ]')
    expect(wide).toBe(' Commit ⌄ +2 -0   1111111 Read the theme from Ghostty ⌄    [ Open PR ]')
  })

  test('a press lists the commits with a check mark at the one that shows, and another press picks one', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 8 }, { scope: 'commit' })
    world.answerGit('log', listOf(NEWEST, OLDER))
    await world.start()
    await world.read(ofCommit(NEWEST))
    const ui = await mountChanges($, on, world)
    await ui.screen()

    // Act
    await ui.press({ key: 'commit menu' })
    const menu = (await ui.screen()).slice(1, 5)
    await ui.press({ key: `pick ${OLDER.name}` })

    // Assert: it begins under the name
    expect(menu.map(row => row.slice(14, 55))).toEqual([
      '╭───────────────────────────────────────╮',
      '│ ✓ 1111111 Read the theme from Ghostty │',
      '│   2222222 Add the menu                │',
      '╰───────────────────────────────────────╯',
    ])
    expect([world.view().commit, world.view().menu]).toEqual([OLDER.hash, null])
  })

  test('the wheel over the menu brings the commits that do not fit, up to the last one', async ($, on) => {
    // Arrange: 50 commits, and room for five of them
    const world = changesWorld({ columns: 58, rows: 8 }, { scope: 'commit' })
    const commits = Array.from({ length: 50 }, (_, index) => ({ hash: `${index + 10}`.repeat(20), name: `commit ${index + 1}` }))
    world.answerGit('log', listOf(...commits))
    await world.start()
    await world.read(ofCommit(NEWEST))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await ui.press({ key: 'commit menu' })
    await ui.screen()
    const shownCommits = async () => (await ui.screen()).flatMap(row => row.match(/commit \d+/g) ?? [])

    // Act
    const first = await shownCommits()
    await scrollChanges(world.$, { by: 3, pointer: { column: 20, row: 4 } })
    const next = await shownCommits()
    await scrollChanges(world.$, { by: 100, pointer: { column: 20, row: 4 } })

    // Assert
    expect([first, next, await shownCommits()]).toEqual([
      ['commit 1', 'commit 2', 'commit 3', 'commit 4', 'commit 5'],
      ['commit 4', 'commit 5', 'commit 6', 'commit 7', 'commit 8'],
      ['commit 46', 'commit 47', 'commit 48', 'commit 49', 'commit 50'],
    ])
  })

  test('a press on a commit shows that one, also the first of the list, and `Commit` picked once more goes back to the newest', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 10 }, { scope: 'commit', commit: OLDER.hash })
    world.answerGit('log', listOf(NEWEST, OLDER))
    await world.start()
    await world.read(ofCommit(OLDER))
    const ui = await mountChanges($, on, world)
    await ui.screen()

    // Act
    await ui.press({ key: 'commit menu' })
    await ui.screen()
    await ui.press({ key: `pick ${NEWEST.name}` })
    const picked = world.view().commit
    const afterEach: (string | null)[] = []
    for (const name of ['Staged', 'Commit', 'Commit']) {
      await ui.press({ key: 'scope menu' })
      await ui.screen()
      await ui.press({ key: `pick ${name}` })
      afterEach.push(world.view().commit)
    }

    // Assert: on the way back from another entry the picked one is still there
    expect([picked, ...afterEach]).toEqual([NEWEST.hash, NEWEST.hash, NEWEST.hash, null])
  })

  test('a commit that could not be read keeps its menu, so that another one can be picked', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 8 }, { scope: 'commit', commit: OLDER.hash })
    world.answerGit('log', listOf(NEWEST, OLDER))
    await world.start()
    await world.show({ kind: 'failed', error: 'Too many changed files' })
    const ui = await mountChanges($, on, world)
    const row = (await ui.screen())[0]

    // Act
    await ui.press({ key: 'commit menu' })
    await ui.screen()
    await ui.press({ key: `pick ${NEWEST.name}` })

    // Assert
    expect(row).toContain('Commit⌄ 2222222⌄')
    expect([world.view().commit, world.view().menu]).toEqual([NEWEST.hash, null])
  })

  test('another commit begins at its first file, also when both changed a file further down', async ($, on) => {
    // Arrange: the person reads `package.json` in the one
    const world = changesWorld({ columns: 58, rows: 6 }, { scope: 'commit' })
    const withFirst = (commit: Commit, first: string) => ({ ...ofCommit(commit), files: [longFile(first, 30), longFile('package.json', 30)] })
    await world.start()
    await world.read(withFirst(NEWEST, 'a.ts'))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await scrollChanges(world.$, { by: 40 * 5, pointer: { column: 5, row: 4 } })
    const before = (await ui.screen())[1]

    // Act
    await world.read(withFirst(OLDER, 'b.ts'))

    // Assert
    expect(before).toMatch(/^JS package.json|^JN package.json|package.json/)
    expect((await ui.screen())[1]).toContain('b.ts')
    expect(world.view().diffTop).toBe(0)
  })

  test('a commit that Claude makes while the menu of the commits is open shows when the menu is closed', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 8 }, { scope: 'commit' })
    world.answerGit('log', listOf(OLDER))
    await world.start()
    await world.read(ofCommit(OLDER))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await ui.press({ key: 'commit menu' })
    await ui.screen()

    // Act
    await world.read(ofCommit(NEWEST))
    const whileOpen = (await ui.screen())[0]
    await ui.press({ key: 'commit menu' })
    await ui.screen()

    // Assert
    expect(whileOpen).toContain('2222222')
    expect((await ui.screen())[0]).toContain('1111111')
  })

  test('the menu says why Git could not list the commits, and asks again when it is opened again', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 12 }, { scope: 'commit' })
    world.answerGit('log', { exitCode: 128, stdout: '', stderr: 'fatal: bad object HEAD\n' })
    await world.start()
    await world.read(ofCommit(NEWEST))
    const ui = await mountChanges($, on, world)
    await ui.screen()

    // Act
    await ui.press({ key: 'commit menu' })
    await ui.screen()
    const failed = (await ui.findAll({ type: 'Text' })).map(({ text }) => text)
    await ui.press({ key: 'commit menu' })
    world.answerGit('log', listOf(NEWEST, OLDER))
    await ui.press({ key: 'commit menu' })
    await ui.screen()

    // Assert
    expect(failed).toContain('Could not read the commits: fatal: bad object HEAD')
    expect(await ui.find({ key: `pick ${OLDER.name}` })).toBeDefined()
  })

  test('a subject with an escape code does not cost the drawing', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 8 }, { scope: 'commit' })
    const foreign = { hash: NEWEST.hash, name: '1111111 \u001b[31mred\u202e' }
    world.answerGit('log', listOf(foreign))
    await world.start()
    await world.read(ofCommit(foreign))
    const ui = await mountChanges($, on, world)
    await ui.screen()

    // Act
    await ui.press({ key: 'commit menu' })
    const screen = await ui.screen()

    // Assert
    expect([screen[0]?.slice(0, 32), screen[2]?.slice(14)]).toEqual(['Commit⌄ +2 -0 1111111 ␛[31mred\ufffd⌄', '│ ✓ 1111111 ␛[31mred\ufffd │'])
  })
})

describe('the line numbers', () => {
  test('removed lines over 999 before many added ones under it at the end of a file keep all code in one column', async ($, on) => {
    // Arrange
    const added = Array.from({ length: 9 }, (_, index) => `+new ${index + 1}`)
    const world = changesWorld({ columns: 58, rows: 20 })
    await world.start()
    await world.read(diffOf([changed('a.ts', [hunk(998, 5, [' same', '-old 1', '-old 2', ...added])], { lineCount: 14 })]))
    const ui = await mountChanges($, on, world)

    // Assert
    expect((await ui.screen()).slice(3, 8)).toEqual(['    5 same', '▌ 999 old 1', '▌1000 old 2', '▌   6 new 1', '▌   7 new 2'])
  })
})

describe('reading the diff', () => {
  test('the header of the file in view stays at the top while its code scrolls, and the next file takes its place', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 })
    await world.start()
    await world.read(diffOf([longFile('first.ts', 20), longFile('second.ts', 20)]))
    const ui = await mountChanges($, on, world)

    // Act
    const wheel = { pointer: { column: 5, row: 4 } }
    await scrollChanges(world.$, { by: 10, ...wheel })
    const inFirst = await ui.screen()
    await scrollChanges(world.$, { by: 11, ...wheel })
    const atSecond = await ui.screen()

    // Assert
    expect(inFirst.slice(1)).toEqual(['TS first.ts                                         +20 -0', '▌ 11 line 11', '▌ 12 line 12', '▌ 13 line 13', '▌ 14 line 14'])
    expect(atSecond.slice(1, 3)).toEqual(['TS second.ts                                        +20 -0', '▌  1 line 1'])
  })

  test('a scroll key moves the diff by what shows, so that no row is left out', async ($, on) => {
    // Arrange: the pane tells a page of 20 rows, and the diff shows 5 with its header over one of them
    const world = changesWorld({ columns: 58, rows: 6 })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 40)]))
    const ui = await mountChanges($, on, world)
    const before = codeOf(await ui.screen())

    // Act
    await scrollChanges(world.$, { by: 20 })

    // Assert
    expect(before).toEqual(['▌  1 line 1', '▌  2 line 2', '▌  3 line 3', '▌  4 line 4'])
    expect(codeOf(await ui.screen())).toEqual(['▌  4 line 4', '▌  5 line 5', '▌  6 line 6', '▌  7 line 7'])
  })

  test('the wheel stops at the end, and the way back begins at once', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 10)]))
    const ui = await mountChanges($, on, world)
    await ui.screen()

    // Act
    for (let tick = 0; tick < 30; tick += 1) await scrollChanges(world.$, { by: 1, pointer: { column: 5, row: 4 } })
    const end = codeOf(await ui.screen())
    await scrollChanges(world.$, { by: -1, pointer: { column: 5, row: 4 } })

    // Assert
    expect(end).toEqual(['▌  7 line 7', '▌  8 line 8', '▌  9 line 9', '▌ 10 line 10'])
    expect(codeOf(await ui.screen())[0]).toBe('▌  6 line 6')
  })

  test('the wheel moves the tree over the tree and the diff over the diff', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 100, rows: 8 })
    await world.start()
    await world.read(diffOf(Array.from({ length: 20 }, (_, index) => longFile(`file-${10 + index}.ts`, 20))))
    const ui = await mountChanges($, on, world)
    await ui.screen()

    // Act
    await scrollChanges(world.$, { by: 3, pointer: { column: 73, row: 5 } })
    const overTree = world.view()
    await scrollChanges(world.$, { by: 2, pointer: { column: 71, row: 5 } })
    const overDiff = world.view()

    // Assert
    expect([overTree.treeTop, overTree.diffTop]).toEqual([3, 0])
    expect([overDiff.treeTop, overDiff.diffTop]).toEqual([3, 2])
  })

  test('the wheel over the tree that lies on the diff moves the tree, and under it the diff', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 12 }, { isTreeOver: true, isAllOpen: false })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 50), longFile('b.ts', 50)]))
    const ui = await mountChanges($, on, world)
    const screen = await ui.screen()

    // Act: the tree has four rows, its field and its border, so it ends at row 7 of Changes and row 8 of the pane
    await scrollChanges(world.$, { by: 1, pointer: { column: 20, row: 8 } })
    const onBorder = world.view().diffTop
    await scrollChanges(world.$, { by: 1, pointer: { column: 20, row: 9 } })

    // Assert
    expect(screen[7]?.startsWith('╰')).toBe(true)
    expect([onBorder, world.view().diffTop]).toEqual([0, 1])
  })

  test('a line that does not fit is cut, opens on a click, and stays open when Git is read again', async ($, on) => {
    // Arrange
    const long = `const text = "${'これは長い行です。'.repeat(5)}"`
    const world = changesWorld({ columns: 58, rows: 8 })
    await world.start()
    await world.read(diffOf([changed('a.ts', [hunk(1, 1, [' one', `+${long}`, ' two'])])]))
    const ui = await mountChanges($, on, world)
    const cut = codeOf(await ui.screen())

    // Act
    await raise(world, 'ui.message', { component: 'Pane', requestId: 'sidepanel', element: 'cut new 2 0 a.ts', data: 'down' })
    const wrapped = codeOf(await ui.screen())
    // A line above it moved it down
    await world.read(diffOf([changed('a.ts', [hunk(1, 1, ['+zero', ' one', `+${long}`, ' two'])])]))
    const after = codeOf(await ui.screen())

    // Assert
    expect(cut).toEqual(['   1 one', '▌  2 const text = "これは長い行です。これは長い行です。こ…', '   3 two', '', '', ''])
    expect(wrapped).toEqual([
      '   1 one',
      '▌  2 const text = "これは長い行です。これは長い行です。こ',
      '▌    れは長い行です。これは長い行です。これは長い行です。"',
      '   3 two',
      '',
      '',
    ])
    expect(after).toEqual([
      '▌  1 zero',
      '   2 one',
      '▌  3 const text = "これは長い行です。これは長い行です。こ',
      '▌    れは長い行です。これは長い行です。これは長い行です。"',
      '   4 two',
      '',
    ])
  })
})

describe('a click on a line that is cut, when Claude Code refuses a drawing with a key that stands twice', () => {
  const LONG = Array.from({ length: 60 }, (_, index) => `word${index}`).join(' ')
  const NOTE = '\\No newline at end of file'
  const click = (world: Parameters<typeof mountChanges>[2], element: string) => raise(world, 'ui.message', { component: 'Pane', requestId: 'sidepanel', element, data: 'down' })

  test('in a split diff the line opens beside one that is rows shorter, and the click again cuts it', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 84, rows: 14 }, { isTreeShown: false })
    await world.start()
    await world.read(diffOf([changed('a.ts', [hunk(1, 1, ['-short', `+${LONG}`, ' end'])])]))
    const ui = await mountChanges($, on, world)
    const cut = (await ui.screen()).slice(3)

    // Act
    await click(world, 'cut new 1 0 a.ts')
    const open = (await ui.screen()).slice(3)
    await click(world, 'cut new 1 0 a.ts')

    // Assert
    expect(cut.slice(0, 3)).toEqual([' ▌  1 short                               ▌  1 word0 word1 word2 word3 word4 word5 …', '    2 end                                    2 end', ''])
    expect(open.slice(0, 3)).toEqual([
      ' ▌  1 short                               ▌  1 word0 word1 word2 word3 word4 word5',
      ' ▌                                        ▌    word6 word7 word8 word9 word10 word1',
      ' ▌                                        ▌    1 word12 word13 word14 word15 word16',
    ])
    expect((await ui.screen()).slice(3)).toEqual(cut)
  })

  test('no key stands twice in any shape of a diff, at any width, with any line open', async () => {
    // Arrange
    const same = [' one', `-${LONG}`, `+${LONG} 2`, ' two']
    const shapes: Record<string, ChangedFile[]> = {
      'the new line is longer': [changed('a.ts', [hunk(1, 1, ['-short', `+${LONG}`, ' end'])])],
      'the old line is longer': [changed('a.ts', [hunk(1, 1, [`-${LONG}`, '+short', ' end'])])],
      'both are long, and one side has more lines': [changed('a.ts', [hunk(1, 1, [`-${LONG}`, `-${LONG} ${LONG}`, `+${LONG} ${LONG}`, ` ${LONG}`])])],
      'one side has no line': [changed('a.ts', [hunk(1, 1, [`-${LONG}`, ' middle', `+${LONG}`])])],
      'no final newline before and after': [changed('a.json', [hunk(1, 1, [`-${LONG}`, NOTE, `+${LONG} 2`, NOTE])])],
      'no final newline any more': [changed('a.json', [hunk(1, 1, [`-${LONG}`, `+${LONG}`, NOTE])])],
      'files with the same lines': ['a.ts', 'b.ts', 'src/a.ts'].map(path => changed(path, [hunk(1, 1, same), hunk(40, 40, same)])),
    }
    const world = changesWorld({ columns: 29, rows: 200 }, { isTreeShown: false })
    const doubled = new Set<string>()
    let clicks = 0
    const look = async (shape: string) => {
      const keys = await clientKeysOf(world)
      for (const [index, key] of keys.entries()) if (keys.indexOf(key) !== index) doubled.add(`${shape}, ${world.room.columns} columns: ${key}`)
      return keys
    }

    // Act
    for (const columns of [29, 58, 84, 200]) {
      world.room.columns = columns
      await clientKeysOf(world)
      await world.advance()
      for (const [shape, files] of Object.entries(shapes)) {
        await world.start()
        await world.read(diffOf(files))
        for (const key of await look(shape)) {
          await click(world, key)
          await look(shape)
          clicks += 1
        }
      }
    }

    // Assert
    expect([...doubled]).toEqual([])
    expect(clicks).toBeGreaterThan(60)
  })
})

describe('a line of emoji', () => {
  const FAMILY = '👨\u200d👩\u200d👧'

  test('it is cut with the ellipsis where the panel ends, so nobody takes a part of it for the whole', async ($, on) => {
    // Arrange: 53 cells are left for the code
    const world = changesWorld({ columns: 58, rows: 6 })
    await world.start()

    // Act
    await world.read(diffOf([changed('a.md', [hunk(0, 1, [`+${'✅'.repeat(30)}`, `+${FAMILY.repeat(30)}`, `+${'✅'.repeat(26)}`])])]))
    const ui = await mountChanges($, on, world)

    // Assert
    expect(codeOf(await ui.screen()).slice(0, 3)).toEqual([`▌  1 ${'✅'.repeat(26)}…`, `▌  2 ${FAMILY.repeat(26)}…`, `▌  3 ${'✅'.repeat(26)}`])
  })
})

/** A file whose change stands 30 lines below its first one, with the code around both. */
const twoHunks = (path: string) =>
  changed(path, [
    hunk(1, 1, ['-old first', '+new first', ...Array.from({ length: 20 }, (_, index) => ` early ${index + 2}`)]),
    hunk(50, 50, [...Array.from({ length: 30 }, (_, index) => ` late ${index + 50}`), '-old last', '+new last', ' end']),
  ])

describe('what a drawing asks for, when Claude Code refuses the first writes because the drawing has not ended', () => {
  test('the line the person reads stays when the panel goes to the whole window', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 8 })
    await world.start()
    await world.read(diffOf([twoHunks('a.ts'), longFile('b.ts', 60)]))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await scrollChanges(world.$, { by: 30, pointer: { column: 5, row: 5 } })
    const before = await ui.screen()

    // Act
    world.refuse(2)
    world.room.columns = 120
    const refused = await ui.screen()
    const isStillRefused = world.view().layout.columns
    await world.advance(16)
    await world.advance(16)
    const written = world.view()
    const after = await ui.screen()

    // Assert: a split diff has one row less above it, since both first lines stand side by side
    expect(before[2]).toBe('  57 late 57')
    expect(refused[3]).toStartWith('   57 late 57')
    expect(isStillRefused).toBe(58)
    expect(written.layout).toEqual({ columns: 120, isWide: true, isSplit: true })
    expect(after[3]).toStartWith('   57 late 57')
  })

  test('a reading that waited under the tree shows after the tree is closed', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 8 })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 20)]))
    const ui = await mountChanges($, on, world)
    await ui.press({ key: 'files' })
    await ui.screen()
    await world.read(diffOf([longFile('a.ts', 21)]))
    const waiting = (await ui.screen())[0]

    // Act
    await ui.press({ key: 'files' })
    world.refuse(1)
    const refused = (await ui.screen())[0]
    await world.advance(16)
    const shown = (await ui.screen())[0]

    // Assert
    expect(waiting).toContain('+20 -0')
    expect([refused?.includes('+20 -0'), world.refusals()]).toEqual([true, 0])
    expect(shown).toContain('+21 -0')
  })
})

describe('reading on while files change', () => {
  const head = (lines: readonly string[]) => changed('a.ts', [hunk(1, 1, lines)])
  const LINES = Array.from({ length: 12 }, (_, index) => ` line ${index + 1}`)

  test('the line at the top keeps its height when lines are added above it', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 })
    await world.start()
    await world.read(diffOf([head(LINES)]))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await scrollChanges(world.$, { by: 4, pointer: { column: 5, row: 4 } })
    const before = codeOf(await ui.screen())[0]

    // Act
    await world.read(diffOf([head(['+new 1', '+new 2', ...LINES])]))

    // Assert
    expect(before).toBe('   5 line 5')
    expect(codeOf(await ui.screen())[0]).toBe('   7 line 5')
  })

  test('the line above takes the place of a line that is gone', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 })
    await world.start()
    await world.read(diffOf([head(LINES.map(line => line.replace(' line 5', '+line 5')))]))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await scrollChanges(world.$, { by: 4, pointer: { column: 5, row: 4 } })
    await ui.screen()

    // Act
    await world.read(diffOf([head(LINES.filter(line => line !== ' line 5'))]))

    // Assert
    expect(codeOf(await ui.screen())[0]).toBe('   4 line 4')
  })

  test('the next file takes the place of a file that was reverted', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 })
    await world.start()
    const around = [longFile('a.ts', 10), longFile('c.ts', 10), longFile('d.ts', 10)]
    await world.read(diffOf([around[0], longFile('b.ts', 10), around[1], around[2]].filter(file => file !== undefined)))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await scrollChanges(world.$, { by: 15, pointer: { column: 5, row: 4 } })
    const before = (await ui.screen())[1]

    // Act
    await world.read(diffOf(around))

    // Assert
    expect(before).toStartWith('TS b.ts')
    expect((await ui.screen())[1]).toStartWith('TS c.ts')
  })

  test('the end of the diff stays in view after its last file was reverted, whatever is read or dragged next', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 20), longFile('b.ts', 20), longFile('c.ts', 20)]))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await scrollChanges(world.$, { by: 50, pointer: { column: 5, row: 4 } })
    const before = (await ui.screen())[1]

    // Act
    await world.read(diffOf([longFile('a.ts', 20), longFile('b.ts', 20)]))
    const end = codeOf(await ui.screen())
    await world.read(diffOf([longFile('a.ts', 25), longFile('b.ts', 20)]))
    const readAgain = codeOf(await ui.screen())
    await world.read(diffOf([longFile('a.ts', 25)]))
    await ui.screen()
    world.room.columns = 60
    const dragged = codeOf(await ui.screen())

    // Assert
    expect(before).toStartWith('TS c.ts')
    expect(end).toEqual(['▌ 17 line 17', '▌ 18 line 18', '▌ 19 line 19', '▌ 20 line 20'])
    expect(readAgain).toEqual(end)
    expect(dragged).toEqual(['▌ 22 line 22', '▌ 23 line 23', '▌ 24 line 24', '▌ 25 line 25'])
  })

  test('new rows wait while the tree lies over the diff, and the diff under it does not move', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 12 }, { isTreeOver: true, isChangedOpen: false })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 30)]))
    const ui = await mountChanges($, on, world)
    const before = await ui.screen()

    // Act
    await world.read(diffOf([changed('a.ts', [hunk(0, 1, ['+first', ...Array.from({ length: 30 }, (_, index) => `+line ${index + 1}`)])])]))
    const during = await ui.screen()
    await ui.press({ key: 'files' })
    await ui.screen()
    const after = codeOf(await ui.screen())

    // Assert
    expect(during).toEqual(before)
    expect(after[0]).toBe('▌  1 first')
  })

  test('a reading that waited under the tree does not take the place of a newer one that is on its way when the tree closes', async ($, on) => {
    // Arrange: lines 1 to 20 are open, and their text is read from a slow disk before a reading shows
    const disk = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`)
    const reading = (added: number) => diffOf([changed('a.ts', [hunk(28, 28, [' line 28', '+line 29', ' line 30'])], { lineCount: 30, added })])
    const world = changesWorld({ columns: 58, rows: 40 }, {}, { 'a.ts': `${disk.join('\n')}\n` })
    await world.start()
    await world.read(reading(1))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await ui.press({ key: 'open 1 a.ts' })
    await ui.press({ key: 'files' })
    await ui.screen()
    await world.read(reading(2))
    await ui.screen()

    // Act
    let release = () => {}
    world.holdDisk(new Promise(resolve => (release = resolve)))
    await ui.press({ key: 'files' })
    const newer = world.read(reading(3))
    const meanwhile = (await ui.screen())[0]
    release()
    await newer
    await world.advance()

    // Assert
    expect(meanwhile).toContain('+1 -0')
    expect((await ui.screen())[0]).toContain('+3 -0')
  })
})

describe('the styles', () => {
  const PAIR = changed('a.rs', [
    hunk(10, 10, [' fn help() {', '-    item(app, "About Signage")', '-    gone()', '+    item(app, "Laststance.io")', ' }']),
    hunk(40, 39, ['+added']),
  ])

  test('a split diff has the old lines left and the new ones right, and hatching where a side has none', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 84, rows: 9 }, { isTreeShown: false })
    await world.start()
    await world.read(diffOf([PAIR]))

    // Act
    const ui = await mountChanges($, on, world)

    // Assert
    expect((await ui.screen()).slice(2)).toEqual([
      ' RS a.rs                                                                       +2 -2',
      '      ⌃ 9 unmodified lines',
      '   10 fn help() {                           10 fn help() {',
      ' ▌ 11     item(app, "About Signage")      ▌ 11     item(app, "Laststance.io")',
      ' ▌ 12     gone()                               ╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱╱',
      '   13 }                                     12 }',
      '   ⌄  ⌃ 26 unmodified lines',
    ])
  })

  test('hiding the files gives the diff more room, and Auto changes to split; ◧ goes through the three styles', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 89, rows: 9 })
    await world.start()
    await world.read(diffOf([PAIR]))
    const ui = await mountChanges($, on, world)
    const isSplit = async () => (await ui.screen()).some(row => row.includes('About Signage') && row.includes('Laststance.io'))
    const tips = async () => (await ui.findAll({ type: 'Text' })).map(({ text }) => text.trim()).filter(text => /^(Auto|Unified|Split) diff|^(Hide|Show) files/.test(text))

    // Act
    const withTree = [await isSplit(), ...(await tips())]
    await ui.press({ key: 'files' })
    const auto = [await isSplit(), ...(await tips())]
    await ui.press({ key: 'style' })
    const unified = [await isSplit(), ...(await tips())]
    await ui.press({ key: 'style' })
    const split = [await isSplit(), ...(await tips())]
    await ui.press({ key: 'style' })
    const again = [await isSplit(), ...(await tips())]

    // Assert
    expect(withTree).toEqual([false, 'Auto diff: switch to unified diff', 'Hide files'])
    expect(auto).toEqual([true, 'Auto diff: switch to unified diff', 'Show files'])
    expect(unified).toEqual([false, 'Unified diff: switch to split diff', 'Show files'])
    expect(split).toEqual([true, 'Split diff: switch to auto diff', 'Show files'])
    expect(again).toEqual(auto)
  })

  test('changed words have a brighter background, and the lines around them have syntax colours', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 9 })
    await world.start()
    await world.read(diffOf([PAIR]))

    // Act
    const ui = await mountChanges($, on, world)
    await ui.screen()
    const words = (await ui.findAll({ type: 'Text' })).flatMap(({ text, props }) =>
      ['diffAddedWord', 'diffRemovedWord'].includes(String(props.backgroundColor)) ? [[text, props.backgroundColor]] : [],
    )
    const code = (await ui.findAll({ type: 'Code' })).map(({ props }) => props.source)

    // Assert
    expect(words).toEqual([
      ['About Signage', 'diffRemovedWord'],
      ['Laststance.io', 'diffAddedWord'],
    ])
    expect(code).toEqual(['fn help() {', '    gone()', '}'])
  })

  test('a line inside a block comment is dim, and not coloured as code', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 9 })
    await world.start()
    await world.read(diffOf([changed('a.ts', [hunk(1, 1, ['+/**', '+ * return the sum', '+ */', '+const a = 1'])])]))

    // Act
    const ui = await mountChanges($, on, world)
    await ui.screen()
    const dim = (await ui.findAll({ type: 'Text', text: /return the sum|\*\// })).map(({ text, props }) => [text, props.color])

    // Assert
    expect(dim).toEqual([
      [' * return the sum', 'inactive'],
      [' */', 'inactive'],
    ])
    expect((await ui.findAll({ type: 'Code' })).map(({ props }) => props.source)).toEqual(['/**', 'const a = 1'])
  })

  test('≡ collapses all files to their headers and opens them again; a file asked for in the tree opens alone', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 7 })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 9), longFile('b.ts', 9)]))
    const ui = await mountChanges($, on, world)
    await ui.screen()

    // Act
    await ui.press({ key: 'collapse' })
    const collapsed = await ui.screen()
    await ui.press({ key: 'files' })
    await ui.screen()
    await ui.press({ key: 'tree changed b.ts' })
    const one = await ui.screen()
    await ui.press({ key: 'collapse' })
    const open = await ui.screen()

    // Assert
    expect(collapsed.slice(1)).toEqual(['TS a.ts                                              +9 -0', 'TS b.ts                                              +9 -0', '', '', '', ''])
    expect(one.slice(1, 4)).toEqual(['TS b.ts                                              +9 -0', '▌  1 line 1', '▌  2 line 2'])
    expect(open.slice(1, 3)).toEqual(['TS b.ts                                              +9 -0', '▌  1 line 1'])
  })

  test('only keys of the theme colour the panel, so it follows /theme', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 120, rows: 30 }, { menu: 'scope', markedFile: 'a.rs' })
    await world.start()
    const states = (['A', 'D', 'M', 'R', 'U'] as const).map(state => changed(`${state}.ts`, [], { state, body: { kind: 'note', text: 'Conflict' } }))
    await adoptDiff(world.$, { kind: 'ready', diff: diffOf([PAIR, ...states]), isRefreshing: true, error: 'no' })
    await world.advance()

    // Act
    const ui = await mountChanges($, on, world)
    await ui.screen()
    const colours = new Set(JSON.stringify(await ui.drawn()).match(/"(?:color|backgroundColor|borderColor)":"[^"]+"/g)?.map(found => found.split('"')[3]))

    // Assert
    const THEME = ['claude', 'diffAdded', 'diffAddedWord', 'diffRemoved', 'diffRemovedWord', 'error', 'inactive', 'promptBorder', 'subtle', 'success', 'suggestion', 'text', 'userMessageBackground', 'warning']
    expect([...colours].filter(colour => !THEME.includes(String(colour)))).toEqual([])
    expect(colours.has('diffAdded')).toBe(true)
  })
})

describe('the file tree', () => {
  test('a click closes and opens sections and folders', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 100, rows: 9 })
    await world.start()
    await world.read(diffOf([longFile('app/lib/desktop.ts', 2), longFile('app/page.tsx', 2)]))
    const ui = await mountChanges($, on, world)
    const tree = async () => (await ui.screen()).slice(2).map(row => row.slice(73).trimEnd())

    // Act
    const open = await tree()
    await ui.press({ key: 'tree changed app/lib/' })
    const folder = await tree()
    await ui.press({ key: 'tree changed' })
    const section = await tree()

    // Assert
    expect(open).toEqual(['⌄ Changed files', ' ⌄ app', '  ⌄ lib', '   TS desktop.ts       +2 A', '  TS page.tsx          +2 A', '› All files', ''])
    expect(folder.slice(0, 4)).toEqual(['⌄ Changed files', ' ⌄ app', '  › lib', '  TS page.tsx          +2 A'])
    expect(section.slice(0, 3)).toEqual(['› Changed files', '› All files', ''])
  })

  test('a file keeps a name and its letter at any depth: first its counts go, then the folders stop moving to the right', async ($, on) => {
    // Arrange: one file in 12 folders, one in 20
    const counts = { added: 417, removed: 181 }
    const deep = (folders: string) => changed(`${[...folders].join('/')}/Deep.java`, [hunk(1, 1, ['-a', '+b'])], counts)
    const world = changesWorld({ columns: 100, rows: 42 })
    await world.start()
    await world.read(diffOf([deep('abcdefghijkl'), deep('mnopqrstuvwxyz012345'), changed('page.java', [hunk(1, 1, ['-a', '+b'])], counts)]))

    // Act
    const ui = await mountChanges($, on, world)
    const tree = (await ui.screen()).slice(2).map(row => row.slice(73).trimEnd())

    // Assert
    expect(tree.slice(11, 14)).toEqual(['           ⌄ k', '            ⌄ l', '             JA Deep.java M'])
    expect(tree.slice(26, 29)).toEqual(['             ⌄ y', '              ⌄ z', '              ⌄ 0'])
    expect(tree.slice(33, 36)).toEqual(['              ⌄ 5', '              JA Deep…ava M', ' JA page.java   +417 -181 M'])
  })

  test('the filter shows what it finds, and says when it finds nothing', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 100, rows: 9 })
    await world.start()
    await world.read(diffOf([longFile('app/lib/desktop.ts', 2), longFile('app/page.tsx', 2)]))
    const ui = await mountChanges($, on, world)
    const tree = async () => (await ui.screen()).slice(2).map(row => row.slice(73).trimEnd())

    // Act
    await ui.input({ key: 'filter-session-a', text: 'PAGE', kind: 'change' })
    const found = await tree()
    await ui.input({ key: 'filter-session-a', text: 'nowhere', kind: 'change' })
    const none = await tree()

    // Assert
    expect(found.slice(0, 4)).toEqual(['⌄ Changed files', ' ⌄ app', '  TS page.tsx          +2 A', ''])
    expect(none.slice(0, 2)).toEqual(['No files match', ''])
  })

  test('after /clear the filter field is a new one, or it would show the filter of the session before, which filters nothing', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 14 }, { isTreeOver: true })
    await world.start()
    await world.read(diffOf([longFile('app/page.tsx', 2)]))
    const ui = await mountChanges($, on, world)
    expect(await ui.find({ key: 'filter-session-a' })).toBeDefined()

    // Act
    world.swapSession('session-b')
    await ui.redraw()

    // Assert
    expect(await ui.find({ key: 'filter-session-b' })).toBeDefined()
  })

  test('with a filter a press on a part or a folder changes nothing, since all that was found is open; files still open', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 14 }, { isTreeOver: true, isAllOpen: true })
    await world.start()
    await world.read(diffOf([longFile('app/lib/desktop.ts', 2), longFile('app/page.tsx', 2)]))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    const before = world.view()

    // Act
    await ui.input({ key: 'filter-session-a', text: 'p', kind: 'change' })
    const found = await ui.screen()
    for (const key of ['tree changed', 'tree all', 'tree changed app/', 'tree changed app/lib/']) if ((await ui.find({ key })) !== undefined) await ui.press({ key })
    const pressed = await ui.screen()
    const after = world.view()
    await ui.press({ key: 'tree changed app/page.tsx' })

    // Assert
    expect(found.slice(3, 8).map(row => row.slice(1, -1).trimEnd())).toEqual(['⌄ Changed files', '  ⌄ app', '    ⌄ lib', '      TS desktop.ts                                 +2 A', '    TS page.tsx                                     +2 A'])
    expect(pressed).toEqual(found)
    expect([after.isChangedOpen, after.isAllOpen, after.closedFolders]).toEqual([before.isChangedOpen, before.isAllOpen, before.closedFolders])
    expect(world.view().markedFile).toBe('app/page.tsx')
  })

  test('letters typed while the panel is still drawing stay in the filter field', async ($, on) => {
    // Arrange: a drawing that gives the field another text would undo the letters typed since
    const world = changesWorld({ columns: 58, rows: 9 }, { isTreeOver: true })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 2)]))
    const ui = await mountChanges($, on, world)
    const given = async () => (await ui.find({ key: 'filter-session-a' }))?.props.value
    await ui.screen()

    // Act
    const values = []
    for (const text of ['a', 'ab', 'abc']) {
      await ui.input({ key: 'filter-session-a', text, kind: 'change' })
      await ui.screen()
      values.push(await given())
    }
    await ui.press({ key: 'files' })
    await ui.screen()
    await ui.press({ key: 'files' })
    await ui.screen()

    // Assert
    expect(values).toEqual(['', '', ''])
    expect([world.view().filter, await given()]).toEqual(['abc', 'abc'])
  })

  test('Enter leaves the filter in its field, where Claude Code empties it, each time it is pressed', async ($, on) => {
    // Arrange: the field takes a text from the mod only when it is another than the last one it was given
    const world = changesWorld({ columns: 58, rows: 9 }, { isTreeOver: true })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 2), longFile('b.ts', 2)]))
    const ui = await mountChanges($, on, world)
    const field = { text: '', given: '' }
    const draw = async () => {
      await ui.screen()
      const given = String((await ui.find({ key: 'filter-session-a' }))?.props.value)
      if (given !== field.given) Object.assign(field, { given, text: given })
    }
    await draw()

    // Act
    await ui.input({ key: 'filter-session-a', text: 'a.ts', kind: 'change' })
    field.text = 'a.ts'
    await draw()
    const seen: string[] = []
    for (let press = 0; press < 2; press += 1) {
      await ui.input({ key: 'filter-session-a', text: 'a.ts', kind: 'submit' })
      field.text = ''
      await draw()
      await world.advance(50)
      await draw()
      seen.push(field.text)
    }

    // Assert
    expect(seen).toEqual(['a.ts', 'a.ts'])
    expect(world.view().filter).toBe('a.ts')
  })

  test('the filter field holds the filter that is in force after the panel moved to another width', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 9 }, { isTreeOver: true })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 2)]))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await ui.input({ key: 'filter-session-a', text: 'abc', kind: 'change' })

    // Act
    world.room.columns = 120
    await ui.screen()

    // Assert
    expect((await ui.find({ key: 'filter-session-a' }))?.props.value).toBe('abc')
  })
})

test('an older answer of gh does not replace the newer one', async () => {
  // Arrange: the first answer is slow, and Refresh asks again
  const world = changesWorld({ columns: 58, rows: 12 })
  let release = (_: Partial<ProcessRunResult>): void => {}
  world.answerGit('pr', new Promise(resolve => (release = resolve)))
  requestPullRequest()
  const first = readPullRequest(world.$, '/repo', 'feature')
  await world.advance()
  world.answerGit('pr', { stdout: '{"url":"https://github.com/me/app/pull/2"}' })
  requestPullRequest()
  await readPullRequest(world.$, '/repo', 'feature')

  // Act
  release({ exitCode: 1, stdout: '' })
  await first

  // Assert
  expect(getPullRequest()).toBe('https://github.com/me/app/pull/2')
  await forgetPullRequest(world.$)
})

test('two files whose names look the same have rows of their own, or the panel could not be drawn', async ($, on) => {
  // Arrange: a line feed is drawn as the sign that the other name really holds, and both have a line that is cut
  const world = changesWorld({ columns: 100, rows: 12 })
  const withLongLine = (path: string) => changed(path, [hunk(0, 1, [`+${'x'.repeat(300)}`])], { state: 'A', lineCount: 1 })
  await world.start()

  // Act
  await world.read(diffOf([withLongLine('a\nb.ts'), withLongLine('a␊b.ts')]))
  const ui = await mountChanges($, on, world)
  const rows = await ui.screen()

  // Assert
  expect(rows.filter(row => row.includes('a␊b.ts')).length).toBeGreaterThan(1)
})

describe('a list that Git cannot give', () => {
  /** The words of Git 2.98 for a branch whose commit is gone. */
  const MISSING = 'fatal: missing object 0123456789012345678901234567890123456789 for refs/heads/broken'
  const fails = (stderr: string) => ({ exitCode: 128, stdout: '', stderr: `${stderr}\n` })

  test('the menu of the base says why it has no branches, and asks Git again after the next reading only', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 12 })
    world.answerGit('for-each-ref', fails(MISSING))
    await world.start()
    await world.read(diffOf([longFile('a.ts', 2)]))
    const ui = await mountChanges($, on, world)
    const texts = async () => (await ui.findAll({ type: 'Text' })).map(({ text }) => text)
    await ui.screen()

    // Act
    await ui.press({ key: 'base menu' })
    for (let drawing = 0; drawing < 3; drawing += 1) await ui.screen()
    const failed = await texts()
    const asked = world.runsOf('for-each-ref')
    await ui.press({ key: 'base menu' })
    world.answerGit('for-each-ref', { stdout: 'origin/main \nfeature \n' })
    await world.read(diffOf([longFile('a.ts', 3)]))
    await ui.press({ key: 'base menu' })
    await ui.screen()

    // Assert
    expect(failed).toContain(`Could not read the branches: ${MISSING}`)
    expect(failed).not.toContain('Loading…')
    expect([asked, world.runsOf('for-each-ref')]).toEqual([1, 2])
    expect(await ui.find({ key: 'pick feature' })).toBeDefined()
  })

  test('the menu of the base asks again when it is opened again', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 12 })
    world.answerGit('for-each-ref', fails(MISSING))
    await world.start()
    await world.read(diffOf([longFile('a.ts', 2)]))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await ui.press({ key: 'base menu' })
    await ui.screen()
    await ui.press({ key: 'base menu' })

    // Act
    world.answerGit('for-each-ref', { stdout: 'origin/main \nfeature \n' })
    await ui.press({ key: 'base menu' })
    await ui.screen()

    // Assert
    expect(await ui.find({ key: 'pick feature' })).toBeDefined()
  })

  test('branches that arrive after the session went to another repository do not show there', async () => {
    // Arrange: the first repository answers late
    const world = changesWorld({ columns: 58, rows: 12 })
    let release = (_: Partial<ProcessRunResult>): void => {}
    world.answerGit('for-each-ref', new Promise(resolve => (release = resolve)))
    const first = loadLists(world.$, ['bases'])
    await world.advance()
    world.moveTo('/other')
    world.answerGit('for-each-ref', { stdout: 'other-branch \n' })
    await loadLists(world.$, ['bases'])

    // Act
    release({ stdout: 'first-branch \n' })
    await first

    // Assert
    expect(getLists().bases).toEqual(['other-branch'])
  })

  for (const [what, filter, command] of [
    ['the filter over All files', 'a', 'ls-files'],
    ['a folder of All files', '', 'rev-parse'],
  ] as const) {
    test(`${what} says why it has no files, in the narrow tree of a wide panel too, and does not ask Git at each drawing`, async ($, on) => {
      // Arrange
      const world = changesWorld({ columns: 100, rows: 12 }, { isChangedOpen: false, isAllOpen: true, filter })
      world.answerGit(command, fails('fatal: index file corrupt'))
      await world.start()
      await world.read(diffOf([longFile('b.ts', 2)]))
      const ui = await mountChanges($, on, world)

      // Act
      await ui.screen()
      const asked = world.runsOf(command)
      for (let drawing = 0; drawing < 3; drawing += 1) await ui.screen()
      const tree = (await ui.screen()).slice(2).map(row => row.slice(73).trimEnd())

      // Assert
      expect(tree.slice(tree.indexOf('⌄ All files'), tree.indexOf('⌄ All files') + 4)).toEqual(['⌄ All files', ' Could not read the files:', ' fatal: index file corrupt', ''])
      expect(world.runsOf(command)).toBe(asked)
    })
  }
})

describe('a list of all files that Claude Code cut after 4 MiB', () => {
  for (const [filter, found] of [
    ['page', [' ⌄ app', '  TS page.tsx']],
    ['nowhere', []],
  ] as const) {
    test(`the filter \`${filter}\` says that not all files were searched, and a whole list does not`, async ($, on) => {
      // Arrange
      const world = changesWorld({ columns: 100, rows: 12 }, { isAllOpen: true, filter })
      world.answerGit('ls-files', { stdout: 'app/page.tsx\0README.md\0app/pag', isStdoutTruncated: true })
      await world.start()
      await world.read(diffOf([longFile('b.ts', 2)]))
      const ui = await mountChanges($, on, world)
      const tree = async () => (await ui.screen()).slice(2).map(row => row.slice(73).trimEnd()).filter(row => row !== '')

      // Act
      await ui.screen()
      const cut = await tree()
      world.answerGit('ls-files', { stdout: 'app/page.tsx\0README.md\0' })
      await world.read(diffOf([longFile('b.ts', 3)]))
      await ui.screen()
      const whole = await tree()

      // Assert
      expect(cut).toEqual(['⌄ All files', ' Not all files searched', ...found])
      expect(whole).toEqual(found.length === 0 ? ['No files match'] : ['⌄ All files', ...found])
    })
  }
})

describe('what was kept of Changes', () => {
  test('a field that does not fit has its first value, and no menu is open', () => {
    // Arrange
    const kept = { ...FIRST_VIEW, style: 'split', menu: 'base', diffTop: -4, treeTop: 'x', closedFolders: ['app', 7], filter: 'ab', layout: { columns: 'wide' }, reading: 9 }

    // Act
    const view = readChangesView(kept)

    // Assert
    const expected: ChangesView = { ...FIRST_VIEW, style: 'split', closedFolders: ['app'], filter: 'ab', filterField: 'ab' }
    expect(view).toEqual(expected)
    expect(readChangesView('broken')).toEqual(FIRST_VIEW)
  })

  test('a view that an older version left in the running session gets what is new in this one', async () => {
    // Arrange: 0.1.1 knew no commit
    const world = changesWorld({ columns: 58, rows: 6 }, { style: 'split', commit: undefined as never })

    // Act
    await takePanel(world.$, 'session-a')

    // Assert
    expect([world.view().style, world.view().commit]).toEqual(['split', null])
  })

  test('a picked commit comes back, and nothing else that stands in its place, since Git gets it as an argument', () => {
    // Act
    const picked = ['1111111111111111111111111111111111111111', '--output=/tmp/x', 'HEAD', 7].map(commit => readChangesView({ scope: 'commit', commit }))

    // Assert
    expect(picked.map(({ scope, commit }) => `${scope} ${commit}`)).toEqual(['commit 1111111111111111111111111111111111111111', 'commit null', 'commit null', 'commit null'])
  })

  test('the row that was read last shows again after a restart', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 }, readChangesView({ ...FIRST_VIEW, diffTop: 7, layout: { columns: 58, isWide: false, isSplit: false } }))
    await world.start()
    const ui = await mountChanges($, on, world)
    await ui.screen()

    // Act
    await world.read(diffOf([longFile('a.ts', 20)]))

    // Assert
    expect(codeOf(await ui.screen())[0]).toBe('▌  8 line 8')
  })

  // Git tells the list first and the code of 200 files at a time after it
  const NAMES = Array.from({ length: 30 }, (_, index) => `file-${10 + index}.ts`)
  const withCodeOf = (count: number) =>
    diffOf(NAMES.map((name, index) => (index < count ? longFile(name, 20) : { ...longFile(name, 20), body: { kind: 'waiting' } })))
  const atRow = (diffTop: number) => readChangesView({ ...FIRST_VIEW, diffTop, layout: { columns: 58, isWide: false, isSplit: false } })

  for (const [where, row, file, line] of [
    ['above the end of the list of files', 50, 'file-12.ts', '▌  9 line 9'],
    ['past the end of the list of files', 100, 'file-14.ts', '▌ 17 line 17'],
    ['near the end of the code that is there first', 580, 'file-37.ts', '▌ 14 line 14'],
  ] as const) {
    test(`it shows again as soon as the code above it is there, for a row ${where}`, async ($, on) => {
      // Arrange
      const world = changesWorld({ columns: 58, rows: 30 }, atRow(row))
      await world.start()
      const ui = await mountChanges($, on, world)

      // Act
      await world.read(withCodeOf(0))
      const list = await ui.screen()
      await scrollChanges(world.$, { by: 1, pointer: { column: 5, row: 4 } })
      await world.read(withCodeOf(28))
      await ui.screen()
      await world.read(withCodeOf(30))
      const whole = await ui.screen()

      // Assert
      expect(list.slice(1, 3)).toEqual(['Loading…', ''])
      expect(whole[1]).toStartWith(`TS ${file}`)
      expect(codeOf(whole)[0]).toBe(line)
    })
  }

  test('it is the same line when the next session opens at a width where the diff is split', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 120, rows: 8 }, { ...atRow(28), isTreeShown: false })
    await world.start()
    const ui = await mountChanges($, on, world)
    await ui.screen()

    // Act
    await world.read(diffOf([twoHunks('a.ts')]))

    // Assert
    expect((await ui.screen())[3]).toStartWith('   55 late 55')
  })

  test('without a row to come back to, the list shows before the code is there, and a file asked for then comes to the top', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 30 }, atRow(0))
    await world.start()
    const ui = await mountChanges($, on, world)
    await ui.screen()

    // Act
    await world.read(withCodeOf(0))
    const list = await ui.screen()
    await goToFile(world.$, 'file-38.ts')
    await ui.screen()
    await world.read(withCodeOf(30))

    // Assert
    expect(list.slice(1, 3)).toEqual(['TS file-10.ts                                       +20 -0', '     Loading…'])
    expect((await ui.screen())[1]).toStartWith('TS file-38.ts')
  })

  test('lines that are not kept are not counted: opened ones, and those of enclosing functions', async ($, on) => {
    // Arrange: 200 lines on disk, and a change with its function at line 30 above the line that is read
    const disk = Array.from({ length: 200 }, (_, index) => (index === 29 ? 'fn create(app: &AppHandle) {' : `line ${index + 1}`))
    const file = changed(
      'a.rs',
      [hunk(60, 60, [' line 60', '+line 61', ' line 62'], 'fn create(app: &AppHandle) {'), hunk(99, 100, [' line 100', '+line 101', ...disk.slice(101, 140).map(line => ` ${line}`)])],
      { lineCount: 200 },
    )
    const world = changesWorld({ columns: 58, rows: 8 }, {}, { 'a.rs': `${disk.join('\n')}\n` })
    await world.start()
    await world.read(diffOf([file]))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await ui.press({ key: 'open up 31 a.rs' })
    await ui.screen()
    await scrollChanges(world.$, { by: 50, pointer: { column: 5, row: 4 } })
    const before = codeOf(await ui.screen())[0]

    // Act: what the store holds goes through JSON, and the next session reads Git again
    const kept = JSON.stringify(await viewToKeep(world.$))
    await changeView(world.$, () => readChangesView(JSON.parse(kept)))
    await world.read(diffOf([JSON.parse(JSON.stringify(file)) as ChangedFile]))
    const after = codeOf(await ui.screen())[0]

    // Assert
    expect(before).toBe(' 123 line 123')
    expect(after).toBe(before)
  })
})

describe('keys and the wheel', () => {
  // A click opens the tree and leaves the keys with the prompt
  const ESCAPE = { component: 'Prompt', requestId: 'site:prompt', key: 'escape' }
  const TICK = { component: 'Pane', requestId: 'sidepanel', by: 1, pointer: { column: 5, row: 4 } }

  test('Esc closes the tree that lies over the diff, and the next one goes on to Claude Code', async () => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 9 }, { isTreeOver: true })

    // Act
    const first = await raise(world, 'ui.key', ESCAPE)
    const isTreeOver = world.view().isTreeOver
    const second = await raise(world, 'ui.key', ESCAPE)

    // Assert
    expect([first, isTreeOver, second]).toEqual(['taken', false, 'passed'])
  })

  test("while another plugin's tab covers the panel, Esc goes on to Claude Code, where it stops the answer", async () => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 9 }, { isTreeOver: true })
    world.coverPanel()

    // Act
    const answer = await raise(world, 'ui.key', ESCAPE)

    // Assert
    expect([answer, world.view().isTreeOver]).toEqual(['passed', true])
  })

  test('Esc closes an open menu', async () => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 9 }, { menu: 'base' })

    // Act
    const answer = await raise(world, 'ui.key', ESCAPE)

    // Assert
    expect([answer, world.view().menu]).toEqual(['taken', null])
  })

  test('while another tool shows, keys and the wheel go on to it', async () => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 9 }, { isTreeOver: true })
    world.showSideChat()

    // Act
    const answers = [await raise(world, 'ui.key', ESCAPE), await raise(world, 'ui.key', { ...TICK, key: 'down' }), await raise(world, 'ui.scroll', TICK)]

    // Assert
    expect(answers).toEqual(['passed', 'passed', 'passed'])
    expect(world.view().isTreeOver).toBe(true)
  })

  test('the wheel and the arrows move the diff by a row', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 })
    await world.start()
    await world.read(diffOf([longFile('a.ts', 20)]))
    const ui = await mountChanges($, on, world)
    await ui.screen()

    // Act
    const wheel = [await raise(world, 'ui.scroll', TICK), world.view().diffTop]
    const down = [await raise(world, 'ui.key', { component: 'Pane', requestId: 'sidepanel', key: 'down' }), world.view().diffTop]
    const up = [await raise(world, 'ui.key', { component: 'Pane', requestId: 'sidepanel', key: 'up' }), world.view().diffTop]

    // Assert
    expect([wheel, down, up]).toEqual([['taken', 1], ['taken', 2], ['taken', 1]])
  })
})
