import type { EngineInterface, Timer } from 'claude-code'

import type { FilesRecord, Turn } from '../../../types'
import { findTop } from './findTop'
import { PLACES_ARGUMENTS } from './gitArguments'
import { reasonOf } from './reasonOf'
import { recordFiles, TOOK_TOO_LONG } from './recordFiles'
import type { RecordPlace } from './recordFiles'
import { runGit } from './runGit'
import { changeTurn, getTurn } from './turnState'

/** How long a tool call waits for the record of the turn's start. A hook may take 10 seconds of its own. */
const MAX_WAIT_MS = 5_000

/** The record of a turn's start that is on its way. */
type Start = {
  /** Settles when the turn has its record, or has none for good. */
  done: Promise<void>
  /** Whether a tool call went on without it, so that the files can have changed meanwhile. */
  isLate: boolean
  /** Whether the session ended, and nobody wants it any more. */
  isDropped: boolean
}

let starting: Start | null = null

/** Whether the last record came too late. No tool waits then until one is in time, so a large repository costs 5 seconds once. */
let wasLate = false

/** The last piece of work on a record. They run one after the other, since each goes on with the index of the one before. */
let last: Promise<unknown> = Promise.resolve()

/** Whether a tool that may write has run since the last record. After a reload of the mod nobody knows. */
let mayHaveWritten = true

/** The turn that runs; `null` between two turns, and after a reload of the mod until the next one. */
let running: string | null = null

/** Runs a piece of work on a record after all those before it. */
function inOrder<Result>(work: () => Promise<Result>): Promise<Result> {
  const done = last.then(work)
  last = done.catch(() => undefined)
  return done
}

/**
 * Records the files as a turn finds them. The turn does not wait for it; {@link holdForStart} has its tools wait.
 *
 * @param $ - The engine interface.
 * @param id - The turn.
 * @param isContinued - Whether Claude Code started it because a background task ended. What that task did belongs to the turn that
 * started it, so the record of that turn goes on.
 */
export async function startTurn($: EngineInterface, id: string, isContinued: boolean): Promise<void> {
  running = id
  // A task can have written at any time until its end
  mayHaveWritten = isContinued
  const start: Start = { done: Promise.resolve(), isLate: false, isDropped: false }
  starting = start
  start.done = inOrder(() => recordStart($, id, isContinued, start)).catch(() => undefined)
  await start.done
  if (!start.isLate) wasLate = false
  if (starting === start) starting = null
}

/** Puts a new turn in the place of the one before. */
async function recordStart($: EngineInterface, id: string, isContinued: boolean, start: Start): Promise<void> {
  // `claude -p`, the SDK, the desktop app and VS Code have no panel that could show it
  if (!(await $.session.surfaces()).includes('terminal')) return
  // Without Git the reading itself says why there is nothing to see
  const top = await findTop($).catch(() => null)
  const before = await getTurn($)
  if (isContinued && before !== null && before.top === top) {
    await changeTurn($, turn => (turn?.kind === 'recorded' ? { ...turn, id, end: null } : turn && { ...turn, id }))
    return
  }
  const turn = top === null ? null : await recordFirst($, id, top, start)
  if (start.isDropped) return await removeRecord($, turn)
  await changeTurn($, () => turn)
  // A tool call can be waiting for the record, and need not wait for this
  void removeRecord($, before)
}

/** Takes the first record of a turn, or says why there is none. */
async function recordFirst($: EngineInterface, id: string, top: string, start: Start): Promise<Turn> {
  let place: RecordPlace | null = null
  try {
    place = await makePlace($, top)
    const files = await recordFiles($, place)
    if (start.isLate) throw new Error(TOOK_TOO_LONG)
    return { kind: 'recorded', id, ...place, start: files, end: null }
  } catch (error) {
    if (place !== null) await removeFolder($, place.folder)
    return { kind: 'unrecorded', id, top, reason: reasonOf(error) }
  }
}

/** Makes the folder of a record, with a copy of the repository's index to begin with. */
async function makePlace($: EngineInterface, top: string): Promise<RecordPlace> {
  const { stdout } = await runGit($, top, PLACES_ARGUMENTS)
  const [index = '', objects = ''] = stdout.split('\n')
  // Only this user can read it
  const made = await $.process.run(['mktemp', '-d'])
  if (made.exitCode !== 0) throw new Error(made.stderr.trim() || 'mktemp failed')
  const folder = made.stdout.replace(/\n$/, '')
  // With its time, by which Git knows the files it has to look into. Before the first `git add` there is no index, and Git makes one
  await $.process.run(['cp', '-p', index, `${folder}/index`])
  return { top, folder, objects }
}

/**
 * Has a tool call that may write wait until the turn's first record is there, 5 seconds at most, and not at all when the record
 * before came too late. A call that goes on without it leaves the turn without a record.
 *
 * @param $ - The engine interface.
 */
export async function holdForStart($: EngineInterface): Promise<void> {
  mayHaveWritten = true
  const start = starting
  if (start === null || start.isLate) return
  let timer: Timer | undefined
  const isInTime = await Promise.race([start.done.then(() => true), new Promise<boolean>(resolve => (timer = $.clock.after(wasLate ? 0 : MAX_WAIT_MS, () => resolve(false))))])
  timer?.cancel()
  if (!isInTime) start.isLate = wasLate = true
}

/**
 * Begins the record of the running turn anew; a tool call that has moved the session to another worktree runs it.
 *
 * @param $ - The engine interface.
 */
export async function restartTurn($: EngineInterface): Promise<void> {
  if (running !== null) await startTurn($, running, false)
}

/**
 * Records the files as the turn leaves them. What changes from here on is not of this turn.
 *
 * @param $ - The engine interface.
 * @param id - The turn.
 */
export async function endTurn($: EngineInterface, id: string): Promise<void> {
  // The next turn can begin before its turn comes
  const isChanged = mayHaveWritten
  mayHaveWritten = false
  running = null
  await inOrder(async () => {
    const turn = await getTurn($)
    if (turn === null || (turn.kind === 'unrecorded' && turn.id === id)) return
    try {
      // What is kept is of the turn before
      if (turn.kind === 'unrecorded' || turn.id !== id) throw new Error('The start of the turn was not recorded')
      const end = isChanged ? await recordFiles($, turn, turn.start.leftOut) : (turn.end ?? turn.start)
      await changeTurn($, now => (now?.kind === 'recorded' && now.folder === turn.folder ? { ...now, end } : now))
    } catch (error) {
      await changeTurn($, now => (now?.id === turn.id ? { kind: 'unrecorded', id, top: turn.top, reason: reasonOf(error) } : now))
      await removeRecord($, turn)
    }
  })
}

/**
 * Gives the two records Last turn compares; each reading of it asks.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository the session is in.
 * @returns The turn with its end, which is now while it runs; `null` when no turn began in this repository.
 * @throws With the reason why there is no record.
 */
export async function readTurn($: EngineInterface, top: string): Promise<(Extract<Turn, { kind: 'recorded' }> & { end: FilesRecord }) | null> {
  // The turn can end before this comes, and the record of its end comes after it
  const isChanged = mayHaveWritten
  return await inOrder(async () => {
    const turn = await getTurn($)
    if (turn === null || turn.top !== top) return null
    if (turn.kind === 'unrecorded') throw new Error(turn.reason)
    return { ...turn, end: turn.end ?? (isChanged ? await recordFiles($, turn, turn.start.leftOut) : turn.start) }
  })
}

/**
 * Forgets the newest turn and deletes its record; the end of the session runs it, and so does turning the plugin off.
 *
 * @param $ - The engine interface.
 */
export async function forgetTurn($: EngineInterface): Promise<void> {
  if (starting !== null) starting.isDropped = true
  starting = null
  running = null
  const turn = await getTurn($)
  await changeTurn($, () => null)
  await removeRecord($, turn)
}

/** Deletes the folder of a turn, if it has one. */
async function removeRecord($: EngineInterface, turn: Turn | null): Promise<void> {
  if (turn?.kind === 'recorded') await removeFolder($, turn.folder)
}

/** Deletes the folder of a record. One that stays is taken by the system, as anything in the temporary folder. */
async function removeFolder($: EngineInterface, folder: string): Promise<void> {
  await $.process.run(['rm', '-rf', folder]).catch(() => undefined)
}
