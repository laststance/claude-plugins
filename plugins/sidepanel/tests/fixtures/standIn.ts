import type { EngineInterface, ProcessRunInit, ProcessRunResult } from 'claude-code'

import { RECORDINGS } from './gitRecordings'
import type { Recording } from './gitRecordings'

/** What a program answers; what is left out is a good end without output. */
export type Ran = Partial<ProcessRunResult>

/** What stands for Git, the disk and every other program. Whatever it throws, the call rejects with. */
export type World = {
  run: (argv: readonly string[], cwd: string) => Ran | Promise<Ran>
  /** A folder's entries; an empty folder when left out. */
  list?: (folder: string) => { name: string; kind: string; size: number; isLink: boolean }[]
  read?: (path: string) => string
}

/**
 * Stands for `$`, which a test cannot have: the kit's own `$` has no programs, files or clock. It answers the calls that reading
 * makes, and no others.
 *
 * @param world - What Git, the disk and other programs answer.
 * @param root - The session's folder.
 * @returns `$`, and what a test needs of the world around it:
 * `commands` in the order they ran, `toasts`, `moveTo` another folder, and `advance`, which moves the clock and lets everything run.
 */
export function standIn(world: World, root = '/repo') {
  const state = new Map<string, unknown>()
  const commands: string[] = []
  const toasts: string[] = []
  let folder = root
  let now = 0
  let timers: { due: number; run: () => void }[] = []

  const $ = {
    session: { root: async () => folder, info: async () => ({ platform: 'macos' }) },
    state: {
      get: async ({ key }: { key: string }) => ({ value: state.get(key), version: state.has(key) ? 1 : 0 }),
      set: async ({ key }: { key: string }, value: unknown) => {
        state.set(key, value)
        return { isSet: true, version: 1 }
      },
    },
    clock: {
      after: (ms: number, run: () => void) => {
        const timer = { due: now + ms, run }
        timers.push(timer)
        return { cancel: () => (timers = timers.filter(other => other !== timer)) }
      },
    },
    ui: {
      toast: (text: string) => toasts.push(text),
      panes: async () => [{ id: 'sidepanel', title: 'Side panel', isShown: true, isFocused: false, isPlaced: true }],
    },
    process: {
      run: async (argv: readonly string[], init: ProcessRunInit = {}): Promise<ProcessRunResult> => {
        commands.push(argv.join(' '))
        // Without it Git takes a lock that a command of the person or of Claude then trips over
        if (argv[0] === 'git' && init.env?.GIT_OPTIONAL_LOCKS !== '0') throw new Error(`may take a lock: ${argv.join(' ')}`)
        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...(await world.run(argv, init.cwd ?? folder)) }
      },
    },
    fs: {
      list: async (path: string) => world.list?.(path) ?? [],
      read: async (path: string, { length }: { length?: number } = {}) => {
        if (world.read === undefined) throw new Error(`nothing to read at ${path}`)
        return world.read(path).slice(0, length)
      },
    },
  }

  return {
    $: $ as unknown as EngineInterface,
    commands,
    toasts,
    moveTo: (next: string) => {
      folder = next
    },
    advance: async (ms: number) => {
      now += ms
      const due = timers.filter(timer => timer.due <= now)
      timers = timers.filter(timer => timer.due > now)
      for (const timer of due) timer.run()
      // A reading is a chain of awaits and has no end to wait for
      for (let turn = 0; turn < 500; turn += 1) await Promise.resolve()
    },
  }
}

/**
 * Answers as the real Git and the real disk did when `recordGit.mjs` ran.
 *
 * @param name - The recording.
 * @returns The world. A command that was not recorded fails the test: run `recordGit.mjs` again.
 */
export function recorded(name: keyof typeof RECORDINGS): World {
  const { runs, folders, files } = RECORDINGS[name] as unknown as Recording
  const found = <Value>(answers: Record<string, Value>, key: string): Value => {
    const answer = answers[key]
    if (answer === undefined) throw new Error(`not recorded: ${key}`)
    return answer
  }
  return {
    run: (argv, cwd) => {
      const [exitCode, stdout, stderr] = found(runs, `${cwd}> ${argv.join(' ')}`)
      return { exitCode, stdout, stderr }
    },
    list: folder => found(folders, folder),
    read: path => found(files, path),
  }
}
