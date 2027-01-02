import { describe, expect, test } from 'claude-code/testing'

import type { Ran } from './fixtures/standIn'
import { mountPanel, start, world } from './panelWorld'
import type { FilesRecord, Turn } from '../types'
import type { Engine, On } from './panelWorld'

/** What the store holds of a session that was left with Changes on Last turn. */
const KEPT = {
  version: 1,
  savedAt: 1,
  tabs: { isOpen: true, tabs: [{ id: 'tab-1', tool: 'changes', title: 'Changes', isBusy: false }], activeId: 'tab-1', nextNumber: 2 },
  changes: { scope: 'last-turn' },
  chats: {},
}

/** What a person sees of Last turn: words, or the names of files. */
const SEEN = /No turn yet|No changes in the last turn|Not a Git repository|Could not read the changes: .*|[\w-]+\.ts\b/g

/**
 * Starts a session in a made-up repository, with the mod's own hooks at work. A tool call writes the file that its command names.
 *
 * @param options - `isPanelOpen`: whether Changes shows, with Last turn picked. `keptTurn`: what `$.state` holds of the newest turn
 * when the mod is loaded.
 */
async function session(
  $: Engine,
  on: On,
  { isPanelOpen = true, surfaces = ['terminal'], keptTurn }: { isPanelOpen?: boolean; surfaces?: string[]; keptTurn?: Turn } = {},
) {
  const engine = world(on, { 'session:session-a': KEPT })
  engine.isPaneOpen = isPanelOpen
  engine.session.surfaces = surfaces
  const repository = {
    top: '/work/app',
    /** The files on disk that are not in a commit. */
    files: [] as string[],
    /** What the list of changed files names; the files on disk when left out. */
    listed: null as string[] | null,
    /** What a folder holds; the changed files when left out. */
    onDisk: null as string[] | null,
    /** The folders that are repositories of their own, and those that are none any more. */
    repositories: new Set<string>(),
    plainFolders: new Set<string>(),
    /** How large each file is. */
    bytes: 1,
    /** How long a command runs before it writes its file. */
    commandMs: 0,
    /** When set, `git add` waits for it. */
    hold: null as Promise<void> | null,
    /** The folders of records that are there. */
    records: new Set<string>(),
    /** What ran, in order. */
    log: [] as string[],
    /** The id of the newest command. */
    call: '',
    /** What each `git add` was told to leave out. */
    leftOut: [] as string[][],
  }
  let made = 0
  const answer = async (argv: readonly string[]): Promise<Ran> => {
    const command = argv.join(' ')
    if (command === 'mktemp -d') {
      made += 1
      repository.records.add(`/records/${made}`)
      return { stdout: `/records/${made}\n` }
    }
    if (argv[0] === 'rm') repository.records.delete(argv.at(-1) ?? '')
    if (argv.includes('--show-toplevel')) return { stdout: `${repository.top}\n` }
    if (argv.includes('--git-path')) return { stdout: `${repository.top}/.git/index\n${repository.top}/.git/objects\n` }
    if (argv.includes('symbolic-ref')) return { stdout: 'main\n' }
    if (argv.includes('--modified')) return { stdout: (repository.listed ?? repository.files).map(path => `${path}\0`).join('') }
    if (argv.includes('add')) {
      repository.leftOut.push(argv.filter(argument => argument.startsWith(':(exclude')))
      await repository.hold
    }
    // A tree is named after what is in it
    if (argv.includes('write-tree')) {
      repository.log.push('recorded')
      return { stdout: `tree:${repository.files.join(',')}\n` }
    }
    if (argv.includes('--raw')) {
      const [before = [], after = []] = argv.slice(-3, -1).map(tree => tree.replace(/^tree:/, '').split(','))
      const added = after.filter(path => !before.includes(path))
      return { stdout: added.map(path => `:000000 100644 0 1 A\0${path}\0`).join('') + added.map(path => `0\t0\t${path}\0`).join('') }
    }
    return {}
  }
  on('session.root', () => ({ value: repository.top }))
  on('process.run', async (_, { argv }) => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...(await answer(argv)) } }))
  on('fs.stat' as never, ((_: unknown, { path }: { path: string }) => {
    const name = path.replace(`${repository.top}/`, '').replace(/\/(\.git)?$/, '')
    const isThere = repository.repositories.has(name) || (repository.plainFolders.has(name) && !path.endsWith('.git'))
    if (!isThere) throw new Error(`nothing at ${path}`)
    return { value: { kind: 'dir', size: 64, mtimeMs: 0, isLink: false } }
  }) as never)
  on('fs.list' as never, (() => ({ value: (repository.onDisk ?? repository.listed ?? repository.files).map(name => ({ name, kind: 'file', size: repository.bytes, mtimeMs: 0, isLink: false })) })) as never)
  // With the version of a key nobody has written, or the kit would refuse the mod's first write over it
  on('state.get' as never, (async (_: unknown, e: { key: string }, next: (e: unknown) => unknown) =>
    e.key === 'turn' && keptTurn !== undefined && !engine.state.has('turn') ? { value: { value: keptTurn, version: 0 } } : next(e)) as never)
  on('command.run', () => ({ text: 'moved' }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => {
    repository.log.push('turn started')
    return { turnId: e.turnId }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('tool.call', async (_, e) => {
    repository.log.push(`${e.tool} ran`)
    const input = e as { command?: string; name?: string; tool_use_id?: string }
    if (e.tool === 'Bash') repository.call = input.tool_use_id ?? ''
    if (e.tool === 'Bash' && repository.commandMs > 0) await engine.clock.sleep(repository.commandMs)
    if (e.tool === 'Bash' && input.command !== undefined) repository.files = [...repository.files, input.command]
    if (e.tool === 'EnterWorktree') Object.assign(repository, { top: `/work/${input.name}`, files: ['there-before.ts'] })
    return { result: 'done' } as never
  })
  await start($)
  await engine.clock.advance(300)
  return {
    ...engine,
    repository,
    /** Sends a prompt, and its turn starts. `endedTask`: Claude Code sends it, because the background task of this command has ended. */
    ask: async (turnId: string, endedTask?: string) => {
      const text = endedTask === undefined ? turnId : `<task-notification>\n<task-id>b1</task-id>\n<tool-use-id>${endedTask}</tool-use-id>\n<status>completed</status>\n</task-notification>`
      await $.prompt.submit({ text, wait: false, origin: { kind: endedTask === undefined ? 'composer' : 'task-notification' } } as never)
      await $.turn.start({ text: turnId, turnId })
    },
    /** Claude runs a command, which writes this file. */
    bash: (file: string, agentId?: string) => $.tool.call({ tool: 'Bash', command: file, ...(agentId === undefined ? {} : { agentId }) } as never),
    /** A turn ends, and its record is taken before anything else happens. */
    end: async (turnId: string, agentId?: string) => {
      await $.turn.complete({ turnId, answer: '', durationMs: 1, isAborted: false, reason: 'answer', ...(agentId === undefined ? {} : { agentId }) })
      await engine.clock.settle()
    },
    /** Gives what Last turn shows once everything that is due has run. */
    seen: async () => {
      // Wide enough for a whole reason
      const panel = await mountPanel($, { columns: 120 })
      await engine.clock.advance(300)
      await panel.redraw()
      const texts = (await panel.findAll({ type: 'Text' })).map(({ text }) => text).join('\n')
      await panel.unmount()
      return [...new Set(texts.match(SEEN))]
    },
  }
}

describe('the record of a turn', () => {
  test('the start of a turn and a tool that only reads do not wait for it, and the first tool that may write does', async ($, on) => {
    // Arrange: a large repository, where `git add` takes a while
    const { repository, clock, ask, bash } = await session($, on, { isPanelOpen: false })
    repository.files = ['before.ts']
    let release = () => {}
    repository.hold = new Promise(resolve => (release = resolve))

    // Act
    await ask('turn-1')
    await $.tool.call({ tool: 'Read', file_path: '/work/app/before.ts' } as never)
    const writing = bash('new.ts')
    await clock.settle()
    const untilTheRecord = [...repository.log]
    release()
    await writing

    // Assert
    expect(untilTheRecord).toEqual(['turn started', 'Read ran'])
    expect(repository.log).toEqual(['turn started', 'Read ran', 'recorded', 'Bash ran'])
  })

  test('a tool waits 5 seconds at most; then it goes on, the turn has no record, and Last turn says so', async ($, on) => {
    // Arrange
    const { repository, clock, ask, bash, end, seen } = await session($, on)
    repository.files = ['before.ts']
    let release = () => {}
    repository.hold = new Promise(resolve => (release = resolve))
    await ask('turn-1')

    // Act
    const writing = bash('new.ts')
    await clock.advance(4_999)
    const justBefore = repository.log.includes('Bash ran')
    await clock.advance(1)
    await writing
    const second = bash('second.ts')
    await second
    repository.hold = null
    release()
    await end('turn-1')

    // Assert: the second one did not wait again
    expect(justBefore).toBe(false)
    expect(repository.log.filter(entry => entry === 'Bash ran')).toEqual(['Bash ran', 'Bash ran'])
    expect(await seen()).toEqual(['Could not read the changes: Took too long to record the files'])
    expect([...repository.records]).toEqual([])
  })

  test('after a record that came too late no tool waits, or each turn in a large repository would lose 5 seconds, until one is in time', async ($, on) => {
    // Arrange
    const { repository, clock, ask, bash, end, seen } = await session($, on)
    repository.files = ['before.ts']
    /** Runs a turn whose record takes this long, and gives the files of Last turn after it. */
    const turn = async (id: string, recordMs: number, waitMs: number) => {
      repository.hold = recordMs === 0 ? null : clock.sleep(recordMs)
      await ask(id)
      if (recordMs === 0) await clock.settle()
      const writing = bash(`${id}.ts`)
      await clock.advance(waitMs)
      const isDone = repository.log.filter(entry => entry === 'Bash ran').length
      await clock.advance(recordMs)
      await writing
      await end(id)
      return [isDone, ...(await seen())]
    }

    // Act
    const turns = [await turn('first', 20_000, 5_000), await turn('second', 20_000, 0), await turn('third', 0, 0), await turn('fourth', 3_000, 2_999)]

    // Assert: the number is how many commands had run by then
    expect(turns).toEqual([
      [1, 'Could not read the changes: Took too long to record the files'],
      [2, 'Could not read the changes: Took too long to record the files'],
      [3, 'third.ts'],
      [3, 'fourth.ts'],
    ])
  })

  test('a turn in which no tool waited does not bring the 5 seconds back while the records take that long', async ($, on) => {
    // Arrange: a turn whose tool waited in vain
    const { repository, clock, ask, bash, end } = await session($, on)
    repository.files = ['before.ts']
    repository.hold = clock.sleep(9_000)
    await ask('turn-1')
    const first = bash('first.ts')
    await clock.advance(9_000)
    await first
    await end('turn-1')
    // One whose tool came after the record, and one that the background task of that tool started
    repository.hold = clock.sleep(9_000)
    await ask('turn-2')
    await clock.advance(9_000)
    await bash('second.ts')
    await end('turn-2')
    await ask('turn-3', repository.call)
    await end('turn-3')
    repository.hold = clock.sleep(9_000)
    repository.log = []

    // Act
    await ask('turn-4')
    const writing = bash('fourth.ts')
    await clock.advance(0)
    await writing

    // Assert: it ran without a wait
    expect(repository.log).toEqual(['turn started', 'Bash ran'])
  })

  test('a record that took too long costs the record of the next turn at most, when that one is quick again', async ($, on) => {
    // Arrange: nobody waited for the slow one
    const { repository, clock, ask, bash, end, seen } = await session($, on)
    repository.files = ['before.ts']
    repository.hold = clock.sleep(6_000)
    await ask('turn-1')
    await clock.advance(6_000)
    await end('turn-1')
    const turn = async (id: string) => {
      repository.hold = clock.sleep(100)
      await ask(id)
      const writing = bash(`${id}.ts`)
      await clock.advance(200)
      await writing
      await end(id)
    }

    // Act
    await turn('second')
    await turn('third')

    // Assert
    expect(await seen()).toEqual(['third.ts'])
  })

  test('what a command changed while Changes was closed shows when it is opened, and what the person changed since does not', async ($, on) => {
    // Arrange
    const { repository, ask, bash, end, seen } = await session($, on, { isPanelOpen: false })
    repository.files = ['before.ts']
    await ask('turn-1')
    await bash('by-claude.ts')
    await end('turn-1')
    repository.files = [...repository.files, 'by-the-person.ts']

    // Act
    await $.command.run({ command: 'sidepanel', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 132 } } as never)

    // Assert
    expect(await seen()).toEqual(['by-claude.ts'])
  })

  test('the record of the end can take longer than the wait of a reading, and then Last turn shows what the turn changed', async ($, on) => {
    // Arrange
    const { repository, clock, ask, bash, end, seen } = await session($, on)
    await ask('turn-1')
    await bash('by-claude.ts')
    await clock.advance(300)
    repository.hold = clock.sleep(4_000)

    // Act
    await end('turn-1')
    await clock.advance(4_000)

    // Assert
    expect(await seen()).toEqual(['by-claude.ts'])
  })

  test('when the record of the end fails late, Last turn that shows says why and does not stay on the rows before', async ($, on) => {
    // Arrange
    const { repository, clock, ask, bash, end } = await session($, on)
    await ask('turn-1')
    await bash('by-claude.ts')
    const panel = await mountPanel($, { columns: 120 })
    await clock.advance(300)
    repository.hold = clock.sleep(10_001).then(() => Promise.reject(new Error('killed')))

    // Act: everything that is due runs, and nothing else asks for a reading
    await end('turn-1')
    await clock.advance(10_001)
    await clock.advance(600)
    await panel.redraw()
    const texts = (await panel.findAll({ type: 'Text' })).map(({ text }) => text).join('\n')

    // Assert
    expect(texts).toContain('Took too long to record the files')
    expect(texts).not.toContain('Refreshing…')
  })

  test('a command of a subagent that still runs when the next turn begins counts as written by that turn', async ($, on) => {
    // Arrange: a long command, which writes at its end
    const { repository, clock, ask, bash, end, seen } = await session($, on)
    await ask('turn-1')
    repository.commandMs = 60_000
    const writing = bash('by-the-agent.ts', 'agent-1')
    await clock.settle()
    await end('turn-1')

    // Act
    await ask('turn-2')
    await clock.advance(60_000)
    await writing
    await end('turn-2')

    // Assert
    expect(await seen()).toEqual(['by-the-agent.ts'])
  })

  test('while the turn runs Last turn shows what it has changed so far, also by a subagent, whose end does not end the turn', async ($, on) => {
    // Arrange
    const { ask, bash, end, seen } = await session($, on)

    // Act
    await ask('turn-1')
    const atTheStart = await seen()
    await bash('first.ts')
    const afterOne = await seen()
    await bash('by-the-agent.ts', 'agent-1')
    await end('agent-turn', 'agent-1')
    await bash('last.ts')

    // Assert
    expect([atTheStart, afterOne]).toEqual([['No changes in the last turn'], ['first.ts']])
    expect(await seen()).toEqual(['by-the-agent.ts', 'first.ts', 'last.ts'])
  })

  test('a turn in which only reading tools ran is not recorded again at its end, and says that nothing changed', async ($, on) => {
    // Arrange
    const { repository, ask, end, seen } = await session($, on)
    repository.files = ['before.ts']

    // Act
    await ask('turn-1')
    await $.tool.call({ tool: 'Grep', pattern: 'x' } as never)
    await end('turn-1')
    const seenThen = await seen()

    // Assert
    expect(seenThen).toEqual(['No changes in the last turn'])
    expect(repository.log.filter(entry => entry === 'recorded')).toEqual(['recorded'])
  })

  test('the next turn empties Last turn, and the folder of the record before is deleted', async ($, on) => {
    // Arrange
    const { repository, ask, bash, end, seen } = await session($, on)
    await ask('turn-1')
    await bash('first.ts')
    await end('turn-1')
    const first = [await seen(), [...repository.records]]

    // Act
    await ask('turn-2')
    const second = [await seen(), [...repository.records]]

    // Assert
    expect(first).toEqual([['first.ts'], ['/records/1']])
    expect(second).toEqual([['No changes in the last turn'], ['/records/2']])
  })

  test('a turn that begins because a background task ended goes on with the turn before, and the next question does not', async ($, on) => {
    // Arrange
    const { repository, ask, bash, end, seen } = await session($, on)
    await ask('turn-1')
    await bash('asked-for.ts')
    await end('turn-1')
    repository.files = [...repository.files, 'by-the-task.ts']

    // Act
    await ask('turn-2', repository.call)
    await end('turn-2')
    const afterTheTask = await seen()
    await ask('turn-3')
    await bash('next.ts')
    await end('turn-3')

    // Assert
    expect(afterTheTask).toEqual(['asked-for.ts', 'by-the-task.ts'])
    expect(await seen()).toEqual(['next.ts'])
  })

  test('a turn that begins because a task of an earlier turn ended shows its own changes, not those of the turn between', async ($, on) => {
    // Arrange: the task of the first turn still runs when the second one is over
    const { repository, ask, bash, end, seen } = await session($, on)
    await ask('turn-1')
    await bash('asked-first.ts')
    const task = repository.call
    await end('turn-1')
    await ask('turn-2')
    await bash('asked-second.ts')
    await end('turn-2')

    // Act
    await ask('turn-3', task)
    await bash('after-the-task.ts')
    await end('turn-3')

    // Assert
    expect(await seen()).toEqual(['after-the-task.ts'])
  })

  test('when a tool takes the session to another worktree in the turn, the record begins anew there', async ($, on) => {
    // Arrange
    const { repository, ask, bash, end, seen } = await session($, on)
    await ask('turn-1')
    await bash('in-the-first.ts')

    // Act
    await $.tool.call({ tool: 'EnterWorktree', name: 'other' } as never)
    await bash('in-the-other.ts')
    await end('turn-1')

    // Assert
    expect(await seen()).toEqual(['in-the-other.ts'])
    expect([...repository.records]).toEqual(['/records/2'])
  })

  test('a command that ran while a tool took the session to another worktree does not begin the record anew at its end', async ($, on) => {
    // Arrange: a subagent runs a long command in the first worktree
    const { repository, clock, ask, bash, end, seen } = await session($, on)
    await ask('turn-1')
    await clock.settle()
    repository.commandMs = 60_000
    const long = bash('by-the-agent.ts', 'agent-1')
    await clock.settle()
    repository.commandMs = 0
    await $.tool.call({ tool: 'EnterWorktree', name: 'other' } as never)
    await bash('in-the-other.ts')

    // Act
    await clock.advance(60_000)
    await long
    await end('turn-1')

    // Assert
    expect(await seen()).toEqual(['by-the-agent.ts', 'in-the-other.ts'])
  })

  test('stopping a side chat does not wait for the record, and the turn keeps it', async ($, on) => {
    // Arrange
    const { repository, clock, ask, bash, end, seen } = await session($, on)
    repository.files = ['before.ts']
    repository.hold = clock.sleep(6_000)
    await ask('turn-1')

    // Act
    await $.tool.call({ tool: 'TaskStop', task_id: 'agent-1' } as never)
    const ranAtOnce = [...repository.log]
    await clock.advance(6_000)
    await bash('by-claude.ts')
    await end('turn-1')

    // Assert
    expect(ranAtOnce).toEqual(['turn started', 'TaskStop ran'])
    expect(await seen()).toEqual(['by-claude.ts'])
  })

  test('before the first turn, and after a move to another repository between two turns, there is none', async ($, on) => {
    // Arrange
    const { repository, ask, bash, end, seen } = await session($, on)
    const before = await seen()
    await ask('turn-1')
    await bash('first.ts')
    await end('turn-1')

    // Act
    repository.top = '/work/elsewhere'
    await $.command.run({ command: 'cd', args: '/work/elsewhere' } as never)

    // Assert
    expect([before, await seen()]).toEqual([['No turn yet'], ['No turn yet']])
  })

  test('/clear forgets the turn and deletes its record', async ($, on) => {
    // Arrange
    const { repository, ask, bash, end, state } = await session($, on)
    await ask('turn-1')
    await bash('first.ts')
    await end('turn-1')
    const before = [...repository.records]

    // Act
    await $.session.end({ reason: 'clear', sessionId: 'session-a', resume: {} } as never)

    // Assert
    expect([before, [...repository.records], state.get('turn')]).toEqual([['/records/1'], [], null])
  })

  test('a record that is on its way at /clear is deleted once it is there, and the new conversation does not show it', async ($, on) => {
    // Arrange
    const { repository, clock, ask, state } = await session($, on)
    repository.files = ['before.ts']
    let release = () => {}
    repository.hold = new Promise(resolve => (release = resolve))
    await ask('turn-1')
    await clock.settle()

    // Act
    await $.session.end({ reason: 'clear', sessionId: 'session-a', resume: {} } as never)
    release()
    await clock.settle()

    // Assert
    expect([[...repository.records], state.get('turn')]).toEqual([[], null])
  })

  test('records that are on their way at the end of the session leave no folder and do not come into the next conversation', async ($, on) => {
    // Arrange: a turn that was interrupted during its record, and the next one
    const { repository, clock, ask, end, state } = await session($, on)
    repository.files = ['before.ts']
    let release = () => {}
    repository.hold = new Promise(resolve => (release = resolve))
    await ask('turn-1')
    await clock.settle()
    void end('turn-1')
    await ask('turn-2')
    await clock.settle()

    // Act
    await $.session.end({ reason: 'clear', sessionId: 'session-a', resume: {} } as never)
    const atTheEnd = [...repository.records]
    release()
    await clock.settle()

    // Assert
    expect([atTheEnd, [...repository.records], state.get('turn')]).toEqual([[], [], null])
  })

  test('claude -p, the desktop app and VS Code run no command', async ($, on) => {
    // Arrange
    const { repository, ask, bash, end } = await session($, on, { isPanelOpen: false, surfaces: ['desktop'] })

    // Act
    await ask('turn-1')
    await bash('first.ts')
    await end('turn-1')

    // Assert
    expect([repository.log, [...repository.records]]).toEqual([['turn started', 'Bash ran'], []])
  })
})

describe('a record after a reload of the mod, which knows only what `$.state` holds', () => {
  /** A turn that began with `a.ts`. */
  const recordedUntil = (end: FilesRecord | null): Turn => ({
    kind: 'recorded',
    id: 'turn-1',
    top: '/work/app',
    folder: '/records/old',
    objects: '/work/app/.git/objects',
    start: { tree: 'tree:a.ts', leftOut: {} },
    end,
  })

  test('the turn that has ended still shows', async ($, on) => {
    // Act
    const { seen } = await session($, on, { keptTurn: recordedUntil({ tree: 'tree:a.ts,b.ts', leftOut: {} }) })

    // Assert
    expect(await seen()).toEqual(['b.ts'])
  })

  test('the turn that runs goes on with its record', async ($, on) => {
    // Arrange
    const { repository, end, seen } = await session($, on, { keptTurn: recordedUntil(null) })
    repository.files = ['a.ts', 'since.ts']

    // Act
    await end('turn-1')

    // Assert
    expect(await seen()).toEqual(['since.ts'])
  })

  test('a turn whose start got lost is not shown as what the turn before changed', async ($, on) => {
    // Arrange
    const { repository, end, seen } = await session($, on, { keptTurn: recordedUntil({ tree: 'tree:a.ts,b.ts', leftOut: {} }) })
    repository.files = ['a.ts', 'b.ts', 'c.ts']

    // Act
    await end('turn-2')

    // Assert
    expect(await seen()).toEqual(['Could not read the changes: The start of the turn was not recorded'])
  })
})

describe('too much to record', () => {
  const names = (count: number) => Array.from({ length: count }, (_, index) => `file-${index}.ts`)

  for (const [what, listed, bytes, reason] of [
    ['10,001 changed files', names(10_001), 1, 'Over 10,000 changed files'],
    ['201 files over 4 MiB', names(201), 5 * 1024 * 1024, 'Over 200 changed files of more than 4 MiB'],
    ['300 files of 1 MiB', names(300), 1024 * 1024, 'Over 256 MiB of changed files'],
  ] as const) {
    test(`${what} are not copied at each turn, and Last turn says why there is no record`, async ($, on) => {
      // Arrange
      const { repository, ask, end, seen } = await session($, on)
      Object.assign(repository, { listed, bytes })

      // Act
      await ask('turn-1')
      await end('turn-1')

      // Assert
      expect(await seen()).toEqual([`Could not read the changes: ${reason}`])
      expect([repository.log, [...repository.records]]).toEqual([['turn started'], []])
    })
  }

  test('a file over 4 MiB that Git ignores stays in the list when the files are recorded a second time in the turn', async ($, on) => {
    // Arrange: a committed file that `.gitignore` names too. Git lists it until a record has taken it out of its index
    const { repository, clock, ask, bash, end, seen } = await session($, on)
    await ask('turn-1')
    await clock.settle()
    Object.assign(repository, { listed: ['bundle.ts'], onDisk: ['bundle.ts'], bytes: 5 * 1024 * 1024 })
    await bash('by-claude.ts')
    const first = await seen()

    // Act
    repository.listed = []
    await bash('second.ts')
    await end('turn-1')

    // Assert
    expect(first).toContain('bundle.ts')
    expect(await seen()).toContain('bundle.ts')
  })

  test('a folder that is no repository any more is not left out any more', async ($, on) => {
    // Arrange
    const { repository, clock, ask, bash, end } = await session($, on)
    Object.assign(repository, { listed: ['nested/'], repositories: new Set(['nested']) })
    await ask('turn-1')
    await clock.settle()

    // Act: the turn deletes its `.git`
    Object.assign(repository, { listed: ['nested/a.ts'], repositories: new Set(), plainFolders: new Set(['nested']) })
    await bash('nested/a.ts')
    await end('turn-1')

    // Assert
    expect(repository.leftOut.at(-1)).toEqual([])
  })

  test('200 files over 4 MiB are left out, and the others are recorded', async ($, on) => {
    // Arrange
    const { repository, ask, bash, end, seen } = await session($, on)
    Object.assign(repository, { listed: names(200), bytes: 5 * 1024 * 1024 })

    // Act
    await ask('turn-1')
    await bash('small.ts')
    await end('turn-1')

    // Assert
    expect(await seen()).toEqual(['small.ts'])
  })
})
