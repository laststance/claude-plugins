import { describe, expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import type { ChangesView, Scope } from '../types'
import { adoptDiff } from '../hooks/changes/adoptDiff'
import { getDiffStatus, getReading } from '../hooks/changes/diffState'
import { getPullRequest, openPullRequest } from '../hooks/changes/git/pullRequest'
import { readUnmodified } from '../hooks/changes/git/readUnmodified'
import { refreshDiff } from '../hooks/changes/git/refreshDiff'
import { setChangesShown } from '../hooks/changes/git/setChangesShown'
import { findUnsearched, locateContexts } from '../hooks/changes/locateContexts'
import { openLines } from '../hooks/changes/openLines'
import { rowsOf } from '../hooks/changes/rowsOf'
import type { ChangedFile, Sides } from '../hooks/changes/types'
import { changeView, getView } from '../hooks/changes/viewState'
import { changed, changesWorld, diffOf, mountChanges } from './changesWorld'
import { recorded, standIn } from './fixtures/standIn'
import type { Ran } from './fixtures/standIn'
import { mountPanel, start, world } from './panelWorld'

type Engine = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]

/** A repository whose only change is in one file, one line of it at first. Each part can be changed while a test runs. */
type SmallRepository = {
  top: string
  branch: string
  /** The name of the changed file, by what Git compares. */
  changed: { staged: string; unstaged: string }
  /** How many lines of it are new. */
  added: number
  /** Whether the folder is no repository. */
  isGone: boolean
  /** When set, `git diff` fails with it. */
  error: string | null
  /** When set, the list waits for it. */
  hold: Promise<void> | null
  /** What `gh` answers. */
  pullRequest: Ran
}

/** Makes a repository for one test. Each has a folder of its own, since the mod remembers what it read of the last one. */
function smallRepository(top: string): SmallRepository {
  return { top, branch: 'main', changed: { staged: 'staged.ts', unstaged: 'unstaged.ts' }, added: 1, isGone: false, error: null, hold: null, pullRequest: { exitCode: 1 } }
}

/** Answers as Git, `gh` and `open` would. */
async function answer(repository: SmallRepository, argv: readonly string[]): Promise<Ran> {
  if (argv[0] === 'gh') return repository.pullRequest
  if (repository.isGone) return { exitCode: 128, stderr: 'fatal: not a git repository (or any of the parent directories): .git\n' }
  if (argv.includes('--show-toplevel')) return { stdout: `${repository.top}\n` }
  if (argv.includes('symbolic-ref')) return { stdout: `${repository.branch}\n` }
  const path = repository.changed[argv.includes('--cached') ? 'staged' : 'unstaged']
  const { error } = repository
  if (argv.includes('--raw')) {
    await repository.hold
    if (error !== null) return { exitCode: 128, stderr: error }
    return { stdout: `:100644 100644 1 2 M\0${path}\0` + `${repository.added}\t0\t${path}\0` }
  }
  if (argv.includes('--patch')) return { stdout: `diff --git a/${path} b/${path}\n@@ -0,0 +1 @@\n+x\n` }
  return {}
}

/** Says in one line what Changes would draw. */
function shown(): string {
  const status = getDiffStatus()
  if (status.kind === 'failed') return `failed: ${status.error}`
  if (status.kind !== 'ready') return status.kind
  const files = status.diff.files.map(file => `${file.path} ${file.body.kind}`).join(', ')
  return `${status.diff.scope}: ${files}${status.isRefreshing ? ', refreshing' : ''}${status.error === null ? '' : `, error: ${status.error}`}`
}

/** What the diff that shows compares. */
function sidesNow(): Sides {
  const status = getDiffStatus()
  if (status.kind !== 'ready' || status.diff.sides === null) throw new Error('nothing is compared')
  return status.diff.sides
}

/** Opens Changes on a repository, with the clock where the reading has not started yet. */
async function openOn(repository: SmallRepository, scope: Scope = 'staged') {
  const world = standIn({ run: argv => answer(repository, argv), read: () => 'x\n' }, repository.top)
  await setChangesShown(world.$, false)
  await changeView(world.$, view => ({ ...view, scope }))
  await setChangesShown(world.$, true)
  return { ...world, lists: () => world.commands.filter(command => command.includes('--raw')).length }
}

/** Opens the panel with Changes as a person does, with the mod's own hooks at work. */
async function openPanel($: Engine, on: On) {
  const clock = mock.clock(on)
  const repository = smallRepository('/repo')
  const commands: string[] = []
  /** Where the panel stands: whether the tab of another plugin's pane covers it, and how often something in it has changed. */
  const seat = { isOpen: false, isCovered: false, changes: 0 }
  mock.store(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.surfaces', () => ({ value: ['terminal'] }))
  on('session.id', () => ({ value: 'session' }))
  on('session.root', () => ({ value: '/repo' }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('command.run', () => ({ text: 'moved' }))
  on('tool.call', () => ({ result: 'done' }) as never)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('ui.open', () => {
    seat.isOpen = true
    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({ value: seat.isOpen ? [{ id: 'sidepanel', title: 'Side panel', isShown: !seat.isCovered, isFocused: false, isPlaced: true }] : [] }))
  on('state.set', { plugin: 'sidepanel' }, (_, e, next) => {
    seat.changes += 1
    return next(e)
  })
  on('process.run', async (_, { argv }) => {
    commands.push(argv.join(' '))
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...(await answer(repository, argv)) } }
  })
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'sidepanel', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })
  const panel = await $.ui.mount({
    plugin: 'sidepanel',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'sidepanel',
    props: { title: 'Side panel', bodyColumns: 89, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  } as never)
  await panel.press({ key: 'open-changes' })
  await clock.advance(300)
  return { clock, panel, repository, commands, seat, lists: () => commands.filter(command => command.includes('--raw')).length }
}

describe('what Changes shows while it reads', () => {
  test('the first load says loading, then the files', async () => {
    // Arrange
    const { advance } = await openOn(smallRepository('/first'))

    // Act, Assert
    await advance(299)
    expect(shown()).toBe('loading')
    await advance(1)
    expect(shown()).toBe('staged: staged.ts hunks')
  })

  test('the first load shows the list before the patches; a refresh never shows rows without theirs', async () => {
    // Arrange
    const repository = smallRepository('/list-first')
    const shownBeforeThePatches: string[] = []
    const run = (argv: readonly string[]) => {
      if (argv.includes('--patch')) shownBeforeThePatches.push(shown())
      return answer(repository, argv)
    }
    const { $, advance } = standIn({ run }, repository.top)
    await setChangesShown($, false)
    await changeView($, view => ({ ...view, scope: 'staged' }))

    // Act
    await setChangesShown($, true)
    await advance(300)
    refreshDiff($)
    await advance(300)

    // Assert
    expect(shownBeforeThePatches).toEqual(['staged: staged.ts waiting, refreshing', 'staged: staged.ts hunks, refreshing'])
  })

  test('a refresh keeps the old rows until all new ones are there', async () => {
    // Arrange
    const repository = smallRepository('/refresh')
    const { $, advance } = await openOn(repository)
    await advance(300)
    let release = () => {}
    repository.hold = new Promise(resolve => (release = resolve))
    repository.changed.staged = 'next.ts'

    // Act, Assert
    refreshDiff($)
    await advance(300)
    expect(shown()).toBe('staged: staged.ts hunks, refreshing')
    release()
    await advance(0)
    expect(shown()).toBe('staged: next.ts hunks')
  })

  test('a failed first load gives the last line of what Git said, and Retry reads again', async () => {
    // Arrange
    const repository = smallRepository('/fails-first')
    repository.error = 'warning: something\nfatal: bad object HEAD\n'
    const { $, advance } = await openOn(repository)

    // Act, Assert
    await advance(300)
    expect(shown()).toBe('failed: fatal: bad object HEAD')
    repository.error = null
    refreshDiff($)
    await advance(300)
    expect(shown()).toBe('staged: staged.ts hunks')
  })

  test('a failed refresh leaves the old rows and says why; the next good one takes the words away', async () => {
    // Arrange
    const repository = smallRepository('/fails-later')
    const { $, advance } = await openOn(repository)
    await advance(300)

    // Act, Assert
    repository.error = 'fatal: index file corrupt'
    refreshDiff($)
    await advance(300)
    expect(shown()).toBe('staged: staged.ts hunks, error: fatal: index file corrupt')
    repository.error = null
    refreshDiff($)
    await advance(300)
    expect(shown()).toBe('staged: staged.ts hunks')
  })

  test('a refresh that failed while a menu lay over the diff still says why when the rows that waited under the menu show', async ($, on) => {
    // Arrange: the first edit gives a second line, which waits under the menu, and Git fails at the second edit
    const { clock, panel, repository } = await openPanel($, on)
    const edit = async () => {
      await $.tool.call({ tool: 'Bash', command: 'make' } as never)
      await clock.advance(300)
    }
    await panel.press({ key: 'scope menu' })
    repository.added = 2
    await edit()
    repository.error = 'fatal: index file corrupt'
    await edit()

    // Act
    await panel.press({ key: 'scope menu' })
    await clock.advance(100)
    await panel.redraw()

    // Assert
    const texts = (await panel.findAll({ type: 'Text' })).map(({ text }) => text)
    expect(texts).toContain('+2')
    expect(texts).toContain('Could not refresh: fatal: index file corrupt')
  })

  test('without Git on the computer the words name it', async () => {
    // Arrange
    const run = () => {
      throw new Error('sidepanel: $.process.run(git) failed to start: ENOENT: Executable not found in $PATH: "git"')
    }
    const { $, advance } = standIn({ run }, '/no-git')

    // Act
    await setChangesShown($, false)
    await setChangesShown($, true)
    await advance(300)

    // Assert
    expect(shown()).toBe('failed: git failed to start: ENOENT: Executable not found in $PATH: "git"')
  })

  test('a folder without Git says so', async () => {
    // Arrange
    const run = () => ({ exitCode: 128, stderr: 'fatal: not a git repository (or any of the parent directories): .git\n' })
    const { $, advance } = standIn({ run }, '/plain-folder')

    // Act
    await setChangesShown($, false)
    await setChangesShown($, true)
    await advance(300)

    // Assert
    expect(shown()).toBe('no-repository')
  })

  test('a folder without Git below a mount point, such as a disk in /Volumes, says so too', async () => {
    // Arrange: the words of Git 2.98 in a folder of a disk image
    const stderr = 'fatal: not a git repository (or any parent up to mount point /Volumes/X)\nStopping at filesystem boundary (GIT_DISCOVERY_ACROSS_FILESYSTEM not set).\n'
    const { $, advance } = standIn({ run: () => ({ exitCode: 128, stderr }) }, '/Volumes/X/folder')

    // Act
    await setChangesShown($, false)
    await setChangesShown($, true)
    await advance(300)

    // Assert
    expect(shown()).toBe('no-repository')
  })

  test('a repository that belongs to somebody else says so, and not only the command Git suggests', async () => {
    // Arrange: the words of Git 2.98
    const stderr =
      "fatal: detected dubious ownership in repository at '/shared/app'\nTo add an exception for this directory, call:\n\n\tgit config --global --add safe.directory /shared/app\n"
    const { $, advance } = standIn({ run: () => ({ exitCode: 128, stderr }) }, '/shared/app')

    // Act
    await setChangesShown($, false)
    await setChangesShown($, true)
    await advance(300)

    // Assert
    expect(shown()).toBe("failed: fatal: detected dubious ownership in repository at '/shared/app'")
  })
})

describe('a list of untracked files that Claude Code cut after 4 MiB', () => {
  test('is counted with a +, under the diff and beside ▥, and without one when the list is whole', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 6 })
    await world.start()
    const files = [changed('a.ts', [], { body: { kind: 'none' } })]
    const ui = await mountChanges($, on, world)

    // Act
    await world.read(diffOf(files, { moreUntracked: 37869, isUntrackedCut: true }))
    const cut = await ui.screen()
    await world.read(diffOf(files, { moreUntracked: 37869 }))
    const whole = await ui.screen()

    // Assert
    expect([cut[0]?.match(/▥ \S+/)?.[0], cut[2]]).toEqual(['▥ 37870+', '37,869+ more untracked files'])
    expect([whole[0]?.match(/▥ \S+/)?.[0], whole[2]]).toEqual(['▥ 37870', '37,869 more untracked files'])
  })
})

describe('a slow reading that nobody wants any more is thrown away', () => {
  test('after another entry was picked, and the new one does not wait for it', async () => {
    // Arrange
    const repository = smallRepository('/other-entry')
    let release = () => {}
    repository.hold = new Promise(resolve => (release = resolve))
    const { $, advance } = await openOn(repository)
    await advance(300)
    repository.hold = null

    // Act
    await changeView($, view => ({ ...view, scope: 'unstaged' }))
    refreshDiff($)
    await advance(300)
    const beforeTheSlowOneEnds = shown()
    release()
    await advance(0)

    // Assert
    expect(beforeTheSlowOneEnds).toBe('unstaged: unstaged.ts hunks')
    expect(shown()).toBe('unstaged: unstaged.ts hunks')
  })

  test('after the session moved to another folder, where Changes starts again', async () => {
    // Arrange
    const repository = smallRepository('/move-from')
    const { $, advance, moveTo } = await openOn(repository)
    await advance(300)
    let release = () => {}
    repository.hold = new Promise(resolve => (release = resolve))
    repository.changed.staged = 'slow.ts'
    refreshDiff($)
    await advance(300)
    let releaseNext = () => {}
    repository.hold = new Promise(resolve => (releaseNext = resolve))
    repository.changed.staged = 'there.ts'

    // Act, Assert
    moveTo('/move-to')
    refreshDiff($)
    await advance(300)
    expect(shown()).toBe('loading')
    release()
    await advance(0)
    expect(shown()).toBe('loading')
    releaseNext()
    await advance(0)
    expect(shown()).toBe('staged: there.ts hunks')
  })

  test('after Changes was hidden, and no further command runs', async () => {
    // Arrange
    const repository = smallRepository('/hidden')
    let release = () => {}
    repository.hold = new Promise(resolve => (release = resolve))
    const { $, advance, commands } = await openOn(repository)
    await advance(300)

    // Act
    await setChangesShown($, false)
    release()
    await advance(0)

    // Assert
    expect(commands.filter(command => command.includes('--patch'))).toEqual([])
    expect(shown()).toBe('loading')
  })

  test('an edit during a reading has Git read once more after it', async () => {
    // Arrange
    const repository = smallRepository('/edit-meanwhile')
    let release = () => {}
    repository.hold = new Promise(resolve => (release = resolve))
    const { $, advance, lists } = await openOn(repository)
    await advance(300)

    // Act
    refreshDiff($)
    refreshDiff($)
    await advance(300)
    const whileOneRuns = lists()
    repository.hold = null
    release()
    await advance(0)
    repository.changed.staged = 'edited-meanwhile.ts'
    await advance(300)

    // Assert
    expect([whileOneRuns, lists()]).toEqual([1, 2])
    expect(shown()).toBe('staged: edited-meanwhile.ts hunks')
  })
})

describe('when Changes reads', () => {
  test('telling it twice that it shows changes nothing, but another entry that came with /resume is read', async () => {
    // Arrange
    const { $, advance, lists } = await openOn(smallRepository('/twice'))
    await advance(300)

    // Act, Assert
    await setChangesShown($, true)
    await advance(300)
    expect(lists()).toBe(1)
    await changeView($, view => ({ ...view, scope: 'unstaged' }))
    await setChangesShown($, true)
    await advance(300)
    expect(shown()).toBe('unstaged: unstaged.ts hunks')
  })

  test('/resume from one session with Changes to another in the same folder shows the files, and does not stay at Loading…', async ($, on) => {
    // Arrange
    const kept = {
      version: 1,
      savedAt: 1,
      tabs: { isOpen: true, tabs: [{ id: 'tab-1', tool: 'changes', title: 'Changes', isBusy: false }], activeId: 'tab-1', nextNumber: 2 },
      changes: { scope: 'unstaged' },
      chats: {},
    }
    const engine = world(on, { 'session:session-a': kept, 'session:session-b': kept })
    engine.isPaneOpen = true
    const repository = smallRepository('/resume')
    on('session.root', () => ({ value: '/resume' }))
    on('process.run', async (_, { argv }) => ({
      value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...(await answer(repository, argv)) },
    }))
    await start($)
    const panel = await mountPanel($)
    const isListed = async () => {
      await panel.redraw()
      return (await panel.findAll({ type: 'Text' })).some(({ text }) => text.includes('unstaged.ts'))
    }
    await engine.clock.advance(300)
    const beforeTheResume = await isListed()

    // Act
    engine.session.next = 'session-b'
    await $.session.load({ messages: [] } as never)
    await engine.clock.advance(300)

    // Assert
    expect([beforeTheResume, await isListed()]).toEqual([true, true])
  })

  // The tabs and the view as the store holds them; row 200 of the diff is its line 200 under the header of the file
  const keptWith = (changes: Partial<ChangesView>) => ({
    version: 1,
    savedAt: 1,
    tabs: { isOpen: true, tabs: [{ id: 'tab-1', tool: 'changes', title: 'Changes', isBusy: false }], activeId: 'tab-1', nextNumber: 2 },
    changes: { layout: { columns: 58, isWide: false, isSplit: false }, ...changes },
    chats: {},
  })

  for (const [what, before, after, isHeld] of [
    ['another entry of the menu', { scope: 'staged' }, { scope: 'branch', diffTop: 200 }, false],
    ['another base', { scope: 'branch' }, { scope: 'branch', base: 'origin/next', diffTop: 200 }, false],
    ['another entry, while a reading of the old one waits under the tree,', { scope: 'staged' }, { scope: 'branch', diffTop: 200 }, true],
  ] as const) {
    test(`/resume to ${what} in the same repository shows no row of the session before, and the row that was read last`, async ($, on) => {
      // Arrange: what the session before compares has 3 lines, what the next one compares has 400
      const engine = world(on, { 'session:session-a': keptWith(before), 'session:session-b': keptWith(after) })
      engine.isPaneOpen = true
      const compared = after.scope === 'branch' && 'base' in after ? 'refs/remotes/origin/next' : 'refs/remotes/origin/main'
      let hold: Promise<void> | null = null
      let edits = 0
      const run = async (argv: readonly string[]): Promise<Ran> => {
        if (argv.includes('--show-toplevel')) return { stdout: '/resume-other\n' }
        if (argv.includes('for-each-ref')) return { stdout: 'refs/remotes/origin/main \nrefs/remotes/origin/next \n' }
        if (argv.includes('merge-base')) return { stdout: `${argv.at(-1)}\n` }
        const isNext = argv.includes(compared)
        const lines = isNext ? 400 : 3 + edits
        if (argv.includes('--raw')) {
          await hold
          return { stdout: `:000000 100644 0 1 A\0a.ts\0${lines}\t0\ta.ts\0` }
        }
        if (!argv.includes('--patch')) return {}
        const text = Array.from({ length: lines }, (_, index) => `+${isNext ? 'next' : 'old'} ${index + 1}\n`).join('')
        return { stdout: `diff --git a/a.ts b/a.ts\n@@ -0,0 +1,${lines} @@\n${text}` }
      }
      on('session.root', () => ({ value: '/resume-other' }))
      on('tool.call', () => ({ result: 'done' }) as never)
      on('process.run', async (_, { argv }) => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...(await run(argv)) } }))
      await start($)
      const panel = await mountPanel($)
      const texts = async () => {
        await panel.redraw()
        await engine.clock.advance(0)
        await panel.redraw()
        const codes = (await panel.findAll({ type: 'Code' })).map(code => String(code.props.source))
        const isLoading = (await panel.findAll({ type: 'Text' })).some(({ text }) => text === 'Loading…')
        return isLoading ? 'Loading…' : codes[0]
      }
      await engine.clock.advance(300)
      await texts()
      if (isHeld) {
        await panel.press({ key: 'files' })
        edits = 1
        await $.tool.call({ tool: 'Bash', command: 'make' } as never)
        await engine.clock.advance(300)
      }
      const beforeTheResume = await texts()

      // Act
      engine.session.next = 'session-b'
      await $.session.load({ messages: [] } as never)
      let release = () => {}
      hold = new Promise(resolve => (release = resolve))
      const atOnce = await texts()
      await engine.clock.advance(300)
      const whileGitRuns = await texts()
      release()
      await engine.clock.advance(300)

      // Assert
      expect(beforeTheResume).toBe('old 1')
      expect([atOnce, whileGitRuns]).toEqual(['Loading…', 'Loading…'])
      expect(await texts()).toBe('next 201')
    })
  }

  test('an edit, an MCP tool, the end of a turn and /cd read again; a tool that only reads does not', async ($, on) => {
    // Arrange
    const { clock, lists } = await openPanel($, on)
    const seen = [lists()]
    const note = async () => {
      await clock.advance(300)
      seen.push(lists())
    }

    // Act
    await $.tool.call({ tool: 'Edit', file_path: '/repo/a.ts', old_string: 'a', new_string: 'b', agentId: 'subagent' } as never)
    await note()
    await $.tool.call({ tool: 'mcp__files__write' } as never)
    await note()
    await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' } as never)
    await note()
    await $.command.run({ command: 'cd', args: '/repo/src', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })
    await note()
    for (const tool of ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch']) await $.tool.call({ tool } as never)
    await note()

    // Assert
    expect(seen).toEqual([1, 2, 3, 4, 5, 5])
  })

  test('a tool call is answered before Git runs, and ten in a row are read once', async ($, on) => {
    // Arrange
    const { clock, lists, commands } = await openPanel($, on)
    const before = commands.length

    // Act
    for (let call = 0; call < 10; call += 1) await $.tool.call({ tool: 'Bash', command: 'make' } as never)
    const afterTheCalls = commands.length
    await clock.advance(300)

    // Assert
    expect(afterTheCalls).toBe(before)
    expect(lists()).toBe(2)
  })

  test('nothing is read while another tab shows, and coming back reads once', async ($, on) => {
    // Arrange
    const { clock, panel, lists, commands } = await openPanel($, on)
    await panel.press({ key: 'add' })
    const before = commands.length

    // Act
    for (let call = 0; call < 3; call += 1) {
      await $.tool.call({ tool: 'Edit', file_path: '/repo/a.ts', old_string: 'a', new_string: 'b' } as never)
      await clock.advance(1_000)
    }
    const whileHidden = commands.length
    await panel.press({ key: 'show-tab-1' })
    await clock.advance(300)

    // Assert
    expect(whileHidden).toBe(before)
    expect(lists()).toBe(2)
  })

  test('nothing is read while the pane of another plugin covers the panel, not by gh on a new branch either, and the panel that comes back reads once', async ($, on) => {
    // Arrange
    const { clock, panel, lists, commands, repository, seat } = await openPanel($, on)
    const before = commands.length
    const changesBefore = seat.changes

    // Act
    seat.isCovered = true
    repository.branch = 'feature'
    for (let call = 0; call < 3; call += 1) {
      await $.tool.call({ tool: 'Edit', file_path: '/repo/a.ts', old_string: 'a', new_string: 'b' } as never)
      await clock.advance(1_000)
      // A drawing under the other pane, should one come, starts nothing
      await panel.redraw()
      await clock.advance(1_000)
    }
    const whileCovered = commands.length
    const changesWhileCovered = seat.changes - changesBefore
    seat.isCovered = false
    await panel.redraw()
    await clock.advance(1_000)

    // Assert
    expect(whileCovered).toBe(before)
    // Claude Code draws a pane that comes back only when something it shows has changed
    expect(changesWhileCovered).toBe(1)
    expect(lists()).toBe(2)
    expect(commands.filter(command => command.startsWith('gh'))).toHaveLength(2)
  })
})

describe('a panel that another plugin\'s pane covered', () => {
  const edit = async ($: Engine, clock: { advance: (ms: number) => Promise<void> }) => {
    await $.tool.call({ tool: 'Bash', command: 'make' } as never)
    await clock.advance(1_000)
  }

  test('a look too short for a reading leaves it due, and changes the panel again so that the next look draws it', async ($, on) => {
    // Arrange: a reading is due, and the panel shows for a moment
    const { clock, panel, lists, seat } = await openPanel($, on)
    seat.isCovered = true
    await edit($, clock)
    seat.isCovered = false
    await panel.redraw()
    const changesBefore = seat.changes

    // Act
    seat.isCovered = true
    await clock.advance(1_000)
    const changesSince = seat.changes - changesBefore
    const listsThen = lists()
    seat.isCovered = false
    await panel.redraw()
    await clock.advance(300)

    // Assert
    expect([changesSince, listsThen, lists()]).toEqual([1, 1, 2])
  })

  test('a folder that became a repository under the cover shows its changes', async ($, on) => {
    // Arrange
    const { clock, panel, repository, seat } = await openPanel($, on)
    repository.isGone = true
    await edit($, clock)
    await panel.redraw()
    const before = (await panel.findAll({ type: 'Text' })).map(({ text }) => text)
    seat.isCovered = true
    repository.isGone = false
    await edit($, clock)

    // Act
    seat.isCovered = false
    await panel.redraw()
    await clock.advance(300)
    await panel.redraw()

    // Assert
    expect(before).toContain('Not a Git repository')
    expect((await panel.findAll({ type: 'Text' })).map(({ text }) => text)).not.toContain('Not a Git repository')
  })
})

describe('the commit that shows', () => {
  /** A repository whose commits each change a file named after them; `commits` is its branch, newest first. */
  function committed(top: string) {
    const repository = { commits: ['b', 'a'], kept: ['b', 'a'] }
    const run = (argv: readonly string[]): Ran => {
      if (argv.includes('--show-toplevel')) return { stdout: `${top}\n` }
      if (argv.includes('--no-walk=unsorted')) {
        const asked = [argv.at(-3)?.charAt(0), repository.commits[0]].filter(commit => commit !== undefined && repository.kept.includes(commit))
        return { stdout: asked.map(commit => `${commit?.repeat(40)}\n${'0'.repeat(40)}\n${commit} subject\n`).join('') }
      }
      if (argv.includes('--raw')) return { stdout: `:000000 100644 0 1 A\0${argv.at(-2)?.charAt(0)}.ts\0` + `0\t0\t${argv.at(-2)?.charAt(0)}.ts\0` }
      return {}
    }
    return { repository, world: standIn({ run }, top) }
  }

  test('is the newest one, also after a new one was made, and a picked one stays until Git no longer has it', async () => {
    // Arrange
    const { repository, world } = committed('/commits')
    const { $, advance } = world
    await setChangesShown($, false)
    await changeView($, view => ({ ...view, scope: 'commit' }))
    await setChangesShown($, true)
    const readAgain = async () => {
      refreshDiff($)
      await advance(300)
      return shown()
    }

    // Act
    const first = await readAgain()
    Object.assign(repository, { commits: ['c', 'b', 'a'], kept: ['c', 'b', 'a'] })
    const afterANewOne = await readAgain()
    await changeView($, view => ({ ...view, commit: 'b'.repeat(40) }))
    const picked = await readAgain()
    // An amend took `b` and `c` off the branch
    Object.assign(repository, { commits: ['d', 'a'], kept: ['d', 'c', 'b', 'a'] })
    const offTheBranch = await readAgain()
    repository.kept = ['d', 'a']
    const gone = await readAgain()

    // Assert
    expect([first, afterANewOne, picked, offTheBranch, gone]).toEqual(['commit: b.ts note', 'commit: c.ts note', 'commit: b.ts note', 'commit: b.ts note', 'commit: d.ts note'])
  })
})

describe('Open PR', () => {
  /** How often `gh` was asked. */
  const asked = (commands: string[]) => commands.filter(command => command === 'gh pr view --json url').length
  const answerWith = (url: string): Ran => ({ stdout: JSON.stringify({ url }) })

  test('the button has the address that gh gives when Changes opens and on Refresh', async () => {
    // Arrange
    const repository = smallRepository('/pull-request')
    repository.pullRequest = { exitCode: 1, stderr: 'no pull requests found for branch "main"' }
    const { $, advance, commands } = await openOn(repository)

    // Act, Assert
    await advance(300)
    expect([asked(commands), getPullRequest()]).toEqual([1, null])
    repository.pullRequest = answerWith('https://github.com/me/app/pull/1')
    refreshDiff($)
    await advance(300)
    expect([asked(commands), getPullRequest()]).toEqual([2, 'https://github.com/me/app/pull/1'])
  })

  test('an edit does not ask gh, which goes over the network, until another branch is checked out', async ($, on) => {
    // Arrange
    const { clock, commands, repository } = await openPanel($, on)
    const edit = async () => {
      await $.tool.call({ tool: 'Bash', command: 'make' } as never)
      await clock.advance(300)
      return asked(commands)
    }

    // Act
    const counts = [asked(commands), await edit(), await edit()]
    repository.branch = 'feature'
    counts.push(await edit(), await edit())

    // Assert
    expect(counts).toEqual([1, 1, 1, 2, 2])
  })

  test('Show, Retry and another entry read Git again and do not ask gh; Refresh does', async ($, on) => {
    // Arrange
    const { clock, panel, commands, repository, lists } = await openPanel($, on)
    repository.added = 2_001
    const counts = [[lists(), asked(commands)]]
    const press = async (key: string) => {
      await panel.press({ key })
      await clock.advance(300)
      counts.push([lists(), asked(commands)])
    }

    // Act
    await panel.press({ key: 'scope menu' })
    await press('pick Staged')
    await press('show staged.ts')
    repository.error = 'fatal: index file corrupt'
    await $.tool.call({ tool: 'Bash', command: 'make' } as never)
    await clock.advance(300)
    repository.error = null
    await press('retry')
    await press('refresh')

    // Assert
    expect(counts).toEqual([
      [1, 1],
      [2, 1],
      [3, 1],
      [5, 1],
      [6, 2],
    ])
  })

  test('without gh, or with an address that is not https, there is nothing to open', async () => {
    for (const [top, pullRequest] of [
      ['/no-gh', () => Promise.reject(new Error('ENOENT'))],
      ['/file-address', () => Promise.resolve(answerWith('file:///Applications/Calculator.app'))],
    ] as const) {
      // Arrange
      const repository = smallRepository(top)
      const world = standIn({ run: argv => (argv[0] === 'gh' ? pullRequest() : answer(repository, argv)) }, top)

      // Act
      await setChangesShown(world.$, false)
      await setChangesShown(world.$, true)
      await world.advance(300)
      await openPullRequest(world.$)

      // Assert
      expect(getPullRequest()).toBeNull()
      expect(world.commands.filter(command => command.startsWith('open'))).toEqual([])
    }
  })

  test('after a move out of the repository its pull request cannot be opened', async () => {
    // Arrange
    const repository = smallRepository('/left')
    repository.pullRequest = answerWith('https://github.com/me/app/pull/3')
    let isOutside = false
    const run = (argv: readonly string[]) => (isOutside ? { exitCode: 128, stderr: 'fatal: not a git repository' } : answer(repository, argv))
    const { $, advance, moveTo } = standIn({ run }, '/left')
    await setChangesShown($, false)
    await setChangesShown($, true)
    await advance(300)
    const before = getPullRequest()

    // Act
    isOutside = true
    moveTo('/outside')
    await setChangesShown($, true)
    await advance(300)

    // Assert
    expect([before, shown(), getPullRequest()]).toEqual(['https://github.com/me/app/pull/3', 'no-repository', null])
  })

  test('a press opens the page and says so, or says why it could not', async () => {
    // Arrange
    const repository = smallRepository('/open')
    repository.pullRequest = answerWith('https://github.com/me/app/pull/2')
    let opened: Ran = {}
    const world = standIn({ run: argv => (argv[0] === 'open' ? opened : answer(repository, argv)) }, '/open')
    await setChangesShown(world.$, false)
    await setChangesShown(world.$, true)
    await world.advance(300)

    // Act
    await openPullRequest(world.$)
    opened = { exitCode: 1, stderr: 'No application knows how to open URL\n' }
    await openPullRequest(world.$)

    // Assert
    expect(world.commands.at(-1)).toBe('open https://github.com/me/app/pull/2')
    expect(world.toasts).toEqual(['Opened https://github.com/me/app/pull/2', 'Could not open the pull request: No application knows how to open URL'])
  })
})

describe('opening unmodified lines', () => {
  /** Twenty lines of which the tenth became two. */
  const text = Array.from({ length: 21 }, (_, index) => `line ${index + 1}\r\n`).join('')
  const file: ChangedFile = {
    path: 'a.ts',
    oldPath: null,
    state: 'M',
    added: 2,
    removed: 1,
    lineCount: 21,
    body: {
      kind: 'hunks',
      hunks: [
        {
          oldStart: 9,
          newStart: 9,
          context: null,
          lines: [
            { kind: 'same', old: 9, new: 9, text: 'line 9' },
            { kind: 'removed', old: 10, new: null, text: 'old' },
            { kind: 'added', old: null, new: 10, text: 'line 10␍' },
            { kind: 'added', old: null, new: 11, text: 'line 11' },
            { kind: 'same', old: 11, new: 12, text: 'line 12' },
          ],
        },
      ],
    },
  }

  /** Opens Unstaged or Staged on a repository where `a.ts` has this text on disk and in the index. */
  async function openWith(top: string, scope: Scope, disk: () => string, index = '') {
    const repository = smallRepository(top)
    const world = standIn({ run: argv => (argv.includes('show') ? { stdout: index } : answer(repository, argv)), read: disk }, top)
    await setChangesShown(world.$, false)
    await changeView(world.$, view => ({ ...view, scope }))
    await setChangesShown(world.$, true)
    await world.advance(300)
    return { ...world, lists: () => world.commands.filter(command => command.includes('--raw')).length }
  }

  test('lines before and after a change have the number of each side', async () => {
    // Arrange
    const { $ } = await openWith('/gap', 'unstaged', () => text)

    // Act
    const above = await readUnmodified($, sidesNow(), file, { from: 1, to: 2 })
    const below = await readUnmodified($, sidesNow(), file, { from: 20, to: 21 })

    // Assert
    expect(above).toEqual({ old: 1, new: 1, lines: ['line 1', 'line 2'] })
    expect(below).toEqual({ old: 19, new: 20, lines: ['line 20', 'line 21'] })
  })

  test('in Staged they come from the index, not from the file on disk', async () => {
    // Arrange
    const { $ } = await openWith('/gap-staged', 'staged', () => 'edited since\n', text)

    // Act
    const lines = await readUnmodified($, sidesNow(), file, { from: 1, to: 1 })

    // Assert
    expect(lines).toEqual({ old: 1, new: 1, lines: ['line 1'] })
  })

  test('in Staged a name that begins like a place in the index, such as 1:notes.txt, has its lines too', async () => {
    // Arrange
    const { $, advance } = standIn(recorded('a name like a place in the index'))
    await setChangesShown($, false)
    await changeView($, view => ({ ...view, scope: 'staged' }))
    await setChangesShown($, true)
    await advance(300)
    const status = getDiffStatus()
    const notes = status.kind === 'ready' ? status.diff.files[0] : undefined
    if (notes === undefined) throw new Error('not in the diff')

    // Act
    const lines = await readUnmodified($, sidesNow(), notes, { from: 1, to: 2 })

    // Assert
    expect([notes.path, lines]).toEqual(['1:notes.txt', { old: 1, new: 1, lines: ['1', '2'] }])
  })

  test('in Commit they come from the commit, not from the file on disk', async () => {
    // Arrange: on disk the file has one other line
    const { $, advance } = standIn(recorded('commits'))
    await setChangesShown($, false)
    await changeView($, view => ({ ...view, scope: 'commit', commit: '5e74178581eaf737720c6c4b6ce0aabe1bf178ee' }))
    await setChangesShown($, true)
    await advance(300)
    const status = getDiffStatus()
    const app = status.kind === 'ready' ? status.diff.files.find(({ path }) => path === 'src/app.ts') : undefined
    if (app === undefined) throw new Error('not in the diff')

    // Act
    const lines = await readUnmodified($, sidesNow(), app, { from: 1, to: 3 })

    // Assert
    expect(lines).toEqual({ old: 1, new: 1, lines: ['function main() {', '1', '2'] })
  })

  test('they come from the commit the file was read in, also when another entry shows by then', async () => {
    // Arrange: on disk the file has one other line
    const { $, advance } = standIn(recorded('commits'))
    await setChangesShown($, false)
    await changeView($, view => ({ ...view, scope: 'commit', commit: '5e74178581eaf737720c6c4b6ce0aabe1bf178ee' }))
    await setChangesShown($, true)
    await advance(300)
    const ofCommit = getDiffStatus()
    if (ofCommit.kind !== 'ready' || ofCommit.diff.sides === null) throw new Error('not read')
    const { files, sides } = ofCommit.diff
    const app = files.find(({ path }) => path === 'src/app.ts')
    if (app === undefined) throw new Error('not in the diff')

    // Act
    await adoptDiff($, { kind: 'ready', diff: diffOf([]), isRefreshing: false, error: null })
    const lines = await readUnmodified($, sides, app, { from: 1, to: 3 })

    // Assert
    expect(lines).toEqual({ old: 1, new: 1, lines: ['function main() {', '1', '2'] })
  })

  test('a file that changed since gives no lines, and Git is read again', async () => {
    for (const [top, changed] of [
      ['/gap-longer', `new first line\n${text}`],
      ['/gap-longer-below', `${text}line 22\n`],
      ['/gap-edited', text.replace('line 12', 'line twelve')],
    ] as const) {
      // Arrange
      const { $, advance, lists } = await openWith(top, 'unstaged', () => changed)

      // Act
      const lines = await readUnmodified($, sidesNow(), file, { from: 1, to: 2 })
      await advance(300)

      // Assert
      expect(lines).toBeNull()
      expect(lists()).toBe(2)
    }
  })

})

describe('a press on a bar whose lines cannot be had', () => {
  /** What the file held when Git compared it: 40 lines, the 20th changed, in a function that begins at line 5. */
  const COMPARED = Array.from({ length: 40 }, (_, index) => (index === 4 ? 'function add(a) {' : index === 19 ? 'line twenty' : `line ${index + 1}`)).join('\n') + '\n'

  /** Opens Changes on a repository where `a.js` is changed and reads from disk as `disk` says. */
  async function openOnFile(top: string, disk: () => string) {
    const repository = smallRepository(top)
    repository.changed.unstaged = 'a.js'
    // Git's own text of the file, which is not always the one on disk
    const git = { text: COMPARED }
    const run = (argv: readonly string[]) => {
      const lines = git.text.split('\n').slice(0, -1)
      const at = lines.indexOf('line twenty')
      if (argv.includes('grep')) return { stdout: `a.js\0${lines.length}\n` }
      if (!argv.includes('--patch')) return answer(repository, argv)
      return {
        stdout: `diff --git a/a.js b/a.js\n@@ -19,3 +${at},3 @@ function add(a) {\n ${lines[at - 1]}\n-line 20\n+line twenty\n ${lines[at + 1]}\n`,
      }
    }
    const world = standIn({ run, read: disk }, top)
    const { $, commands, advance } = world
    const reading = async () => getReading(await getView($))
    const rows = async () => rowsOf(await getView($), await reading())
    await setChangesShown($, false)
    await changeView($, view => ({ ...view, scope: 'unstaged' }))
    await setChangesShown($, true)
    await advance(300)
    return {
      ...world,
      repository,
      git,
      lists: () => commands.filter(command => command.includes('--raw')).length,
      /** Looks for the lines of enclosing functions, as a drawing of the rows does. */
      draw: async () => locateContexts($, sidesNow(), findUnsearched(await rows(), (await reading()).memories)),
      /** Presses the bar under the last changed line. */
      press: async () => {
        const bar = (await rows()).findLast(row => row.kind === 'bar')
        if (bar?.kind !== 'bar') throw new Error('no bar')
        await openLines($, bar, 'down')
      },
      /** Lets readings run, one after the other, until nothing is due for a while. */
      settle: async () => {
        for (let round = 0; round < 10; round += 1) await advance(300)
      },
      /** The texts of the last lines on the screen. */
      lastLine: async () => (await rows()).flatMap(row => (row.kind === 'line' ? [row.side.line.text] : [])).at(-1),
    }
  }

  test('a tracked file over 4 MiB says why after the press, and says nothing when it is drawn or read again', async () => {
    // Arrange
    const disk = () => {
      throw new Error('sidepanel: $.fs.read: /too-long/a.js refused: the file is over the 4194304-byte limit')
    }
    const { $, draw, press, settle, toasts } = await openOnFile('/too-long', disk)

    // Act
    await draw()
    await settle()
    const unasked = [...toasts]
    await press()
    const afterThePress = [...toasts]
    for (let edit = 0; edit < 3; edit += 1) {
      refreshDiff($)
      await settle()
      await draw()
    }

    // Assert
    expect(unasked).toEqual([])
    expect(afterThePress).toEqual(['Could not read a.js: the file is over the 4194304-byte limit'])
    expect(toasts).toEqual(afterThePress)
  })

  test('a file that may not be read says so after the press, without its path, which would leave no room for the reason', async () => {
    // Arrange
    const disk = () => {
      throw new Error('sidepanel: $.fs.read(/a/long/way/down/a.js) failed: EACCES')
    }
    const { press, toasts } = await openOnFile('/a/long/way/down', disk)

    // Act
    await press()

    // Assert
    expect(toasts).toEqual(['Could not read a.js: EACCES'])
  })

  test('a file whose text on disk is never the one Git compares, as with Git LFS, has Git read once more and not for ever', async () => {
    // Arrange: `ident` puts the blob's name into the file when Git writes it to disk
    const disk = COMPARED.replace('line 19', 'line 19 $Id: 1d6e3b77 $')
    const { $, press, settle, lists, toasts } = await openOnFile('/filtered', () => disk)

    // Act
    await press()
    const atThePress = [...toasts]
    await settle()
    const afterThePress = lists()
    refreshDiff($)
    await settle()
    const afterAnEdit = lists()
    const toldOnce = [...toasts]
    await press()
    await settle()

    // Assert
    expect(atThePress).toEqual([])
    expect([afterThePress, afterAnEdit, lists()]).toEqual([2, 3, 3])
    expect(toldOnce).toEqual(['Could not read a.js: the text on disk is not the one Git compares'])
    expect(toasts).toEqual([...toldOnce, ...toldOnce])
  })

  test('a file that changed since the last reading is read again, and its lines open without a word, pressed once or twice', async () => {
    // Arrange
    const longer = `first\n${COMPARED}`
    let disk = COMPARED
    const { repository, git, advance, press, settle, lists, lastLine, toasts } = await openOnFile('/edited-since', () => disk)
    let release = () => {}
    repository.hold = new Promise(resolve => (release = resolve))
    disk = longer
    git.text = longer

    // Act
    await press()
    await advance(300)
    await press()
    repository.hold = null
    release()
    await settle()

    // Assert: the second press asked again while the reading ran
    expect(lists()).toBe(3)
    expect(await lastLine()).toBe('line 40')
    expect(toasts).toEqual([])
  })

  test('a file that changes while a slow reading runs has its lines open after the next one, without a word', async () => {
    // Arrange: the slow reading still has the old text
    let disk = COMPARED
    const { $, repository, git, advance, press, settle, lastLine, toasts } = await openOnFile('/edited-meanwhile', () => disk)
    let release = () => {}
    repository.hold = new Promise(resolve => (release = resolve))
    refreshDiff($)
    await advance(300)
    disk = `first\n${COMPARED}`

    // Act
    await press()
    await advance(300)
    repository.hold = null
    release()
    await advance(0)
    const afterTheSlowOne = [await lastLine(), ...toasts]
    git.text = disk
    await settle()

    // Assert
    expect(afterTheSlowOne).toEqual(['line 21'])
    expect(await lastLine()).toBe('line 40')
    expect(toasts).toEqual([])
  })
})
