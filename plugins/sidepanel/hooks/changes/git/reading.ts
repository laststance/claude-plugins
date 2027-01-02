import type { EngineInterface, Timer } from 'claude-code'

import type { ChangesView } from '../../../types'
import { isPaneShown } from '../../panel/isPaneShown'
import { adoptDiff } from '../adoptDiff'
import { getReading } from '../diffState'
import type { DiffStatus } from '../types'
import { changeView, getView } from '../viewState'
import { findTop } from './findTop'
import { forgetPullRequest, readPullRequest } from './pullRequest'
import { readDiff } from './readDiff'
import { reasonOf } from './reasonOf'
import { getTurn } from './turnState'

/** How long after the last trigger a reading starts, so that several edits in a row are read once. */
const WAIT_MS = 300

/** What a reading answers. When the person or the session has moved on to another one, its result is thrown away. */
type Question = Pick<ChangesView, 'scope' | 'base' | 'commit'> & { root: string; record: string | null }

let isShown = false
/** Starts the next reading; `null` when none is due. */
let timer: Timer | null = null
/** What the reading that runs now answers; `null` when none runs. */
let running: Question | null = null
/** Whether something happened during a reading, which the reading may have missed. */
let isAskedAgain = false
/** Whether a reading was due while the pane of another plugin covered the panel. The drawing that comes with the panel starts it. */
let isOwed = false
/** What the status in memory answers; `null` before the first answer. */
let answered: Question | null = null

/**
 * Notes whether Changes is on the screen; nothing is read while it is not.
 *
 * @param isNowShown - Whether it is.
 * @returns True when it was not before and is now.
 */
export function noteShown(isNowShown: boolean): boolean {
  const isOpened = isNowShown && !isShown
  isShown = isNowShown
  if (!isShown) {
    timer?.cancel()
    timer = null
    // It is read anyway when it shows again
    isOwed = false
  }
  return isOpened
}

/**
 * Tells whether the status in memory, or the reading that runs or is due, answers what the person wants to see now.
 *
 * @param $ - The engine interface.
 * @returns False before the first reading, when the entry, the base or the session's folder is another one by now, and for a
 * view that was restored, which shows no reading.
 */
export async function isAnswered($: EngineInterface): Promise<boolean> {
  if (timer !== null) return true
  const question = await askNow($)
  if (running !== null) return isSame(running, question)
  return isSame(answered, question) && (await getShown($)).kind !== 'loading'
}

/**
 * Tells whether Git is read again after the reading that runs now, or soon. Until then the diff can be older than the files.
 *
 * @returns False once nothing is asked for that the newest reading did not see.
 */
export function isReadingDue(): boolean {
  return timer !== null || isAskedAgain || isOwed
}

/**
 * Starts the reading that was left out because nobody saw the panel, if there is one; each drawing of Changes calls it.
 *
 * @param $ - The engine interface of the drawing.
 */
export async function readOwed($: EngineInterface): Promise<void> {
  // A drawing under the other pane starts nothing, or the two would follow each other for ever
  if (!isOwed || !(await isPaneShown($))) return
  // When the panel is covered again before the reading begins, it is owed anew, and the panel changes again
  isOwed = false
  scheduleReading($)
}

/**
 * Reads Git 300 ms after the last call, while Changes shows. Every trigger ends here.
 *
 * @param $ - The engine interface.
 */
export function scheduleReading($: EngineInterface): void {
  if (!isShown) return
  timer?.cancel()
  timer = $.clock.after(WAIT_MS, () => {
    timer = null
    void startReading($)
  })
}

/** Runs one reading at a time. Another question does not wait for the answer to the old one, which ends at its next step. */
async function startReading($: EngineInterface): Promise<void> {
  if (!(await isPaneShown($))) return await oweReading($)
  isOwed = false
  const question = await askNow($)
  if (isSame(running, question)) {
    isAskedAgain = true
    return
  }
  running = question
  isAskedAgain = false
  try {
    await answer($, question)
  } finally {
    // Another question may have taken over meanwhile
    if (running === question) {
      running = null
      if (isAskedAgain) scheduleReading($)
    }
  }
}

/** Leaves a reading to the next drawing. Claude Code does not draw a pane that is covered, and one that comes back only when something in it changed. */
async function oweReading($: EngineInterface): Promise<void> {
  // One change is enough until the panel has shown
  if (isOwed) return
  isOwed = true
  await changeView($, view => ({ ...view, revision: view.revision + 1 }))
}

/** Reads and shows what Git tells. */
async function answer($: EngineInterface, question: Question): Promise<void> {
  // Not the one in memory: after `/resume` that is of the session before, and the kept row would be counted in it
  const before = await getShown($)
  // Rows of the same question stay until all the new ones are there. Any other reading shows what it has so far
  const isRefresh = before.kind === 'ready' && isSame(answered, question)
  try {
    if (answered !== null && answered.root !== question.root) await adoptDiff($, { kind: 'loading' })
    else if (before.kind === 'ready') await adoptDiff($, { ...before, isRefreshing: true })

    const top = await findTop($)
    if (top === null) {
      if (!(await isStillAsked($, question))) return
      answered = question
      void forgetPullRequest($)
      await adoptDiff($, { kind: 'no-repository' })
      return
    }
    for await (const diff of readDiff($, top, await getView($))) {
      if (!(await isStillAsked($, question))) return
      void readPullRequest($, top, diff.branch)
      const isWhole = diff.files.every(file => file.body.kind !== 'waiting')
      if (isRefresh && !isWhole) continue
      answered = question
      await adoptDiff($, { kind: 'ready', diff, isRefreshing: !isWhole, error: null })
    }
  } catch (error) {
    if (!(await isStillAsked($, question))) return
    const now = await getShown($)
    const hasRows = now.kind === 'ready' && isSame(answered, question)
    answered = question
    await adoptDiff($, hasRows ? { ...now, isRefreshing: false, error: reasonOf(error) } : { kind: 'failed', error: reasonOf(error) })
  }
}

/** What Git told last of what the view shows. */
async function getShown($: EngineInterface): Promise<DiffStatus> {
  return getReading(await getView($)).status
}

/** What the person wants to see now. */
async function askNow($: EngineInterface): Promise<Question> {
  const { scope, base, commit } = await getView($)
  // A new turn is another question only for the entry that shows it
  const turn = scope === 'last-turn' ? await getTurn($) : null
  const record = turn?.kind === 'recorded' ? turn.folder : (turn?.id ?? null)
  return { root: await $.session.root(), scope, base, commit, record }
}

/** Tells whether a reading's result is still wanted. */
async function isStillAsked($: EngineInterface, question: Question): Promise<boolean> {
  const now = await askNow($)
  return isShown && running === question && isSame(question, now)
}

/** Compares two questions. */
function isSame(left: Question | null, right: Question): boolean {
  return left !== null && (['root', 'scope', 'base', 'commit', 'record'] as const).every(part => left[part] === right[part])
}
