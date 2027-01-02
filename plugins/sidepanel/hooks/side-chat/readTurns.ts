import type { ApiContentBlock, ApiMessage } from 'claude-code'

import type { ChatTurn } from '../../types'
import { RETRY_TEXT } from './constants'
import { fieldsOf } from './readKeptChats'
import type { KeptTurn } from './readKeptChats'
import { summarizeTool } from './summarizeTool'

/** What stands in the message that tells a side agent that something it left running has ended. */
const NOTICE = '<task-notification>'

/** What the model wrote and called after one text of the user role. */
type Written = Pick<ChatTurn, 'answer' | 'steps'>

/**
 * Puts the questions that were kept together with the answers in the side agent's record.
 *
 * The record also holds what Claude Code says to the agent, such as its rules for forks, and wraps each question in words of
 * its own. So the questions are the kept ones, a text of the user role only tells where the answer to one begins, and one
 * that belongs to none is not shown.
 *
 * When the agent was compacted, its record begins with a summary and the end of what came before. A turn from before it has the
 * answer that was kept, and takes nothing from the record.
 *
 * Something the agent had left running can end between a failure and Retry. Retry then moves its question behind the turn that this
 * began, so in the record the text of that turn stands after the question.
 *
 * @param messages - The side agent's conversation, oldest first.
 * @param kept - The questions as they were kept, oldest first.
 * @returns A turn for each kept question, with its answer and steps as far as the record has them.
 * @example
 * readTurns([], [{ question: 'Why Tauri?', askedAt: 0, end: { kind: 'answered', at: 9 }, answer: 'It is small.' }])[0]?.answer
 * // => 'It is small.'
 */
export function readTurns(messages: readonly ApiMessage[], kept: readonly KeptTurn[]): ChatTurn[] {
  const turns = kept.map(({ answer, ...turn }): ChatTurn => ({ ...turn, steps: [], areStepsShown: false, answer: answer ?? '', isCompacted: answer !== undefined }))
  // Two questions stand in one message when the first got no answer
  const blocks = messages.flatMap(({ role, content }) => content.map(block => ({ role, block, text: typeof block.text === 'string' ? block.text : '' })))
  let index = turns.findLastIndex(turn => turn.isCompacted)
  // The turns that Retry can have moved this one behind, and what came after each notice that began no turn: before Retry, and since
  let moved: readonly ChatTurn[] = []
  let beforeRetry: Written[] = []
  let sinceRetry: Written[] = []
  for (const [at, { role, block, text }] of blocks.entries()) {
    const timesToCome = (question: string) => blocks.slice(at + 1).filter(later => later.role === 'user' && !later.text.includes(NOTICE) && hasLines(later.text, question)).length
    const isNotice = role === 'user' && text.includes(NOTICE)
    // One of a turn that Retry moved the question behind. Its text is sorted in when Retry comes
    const isMoved = isNotice && moved.length > sinceRetry.length + beforeRetry.length && isRetryNext(blocks.slice(at + 1))
    const begun = role === 'user' && !isMoved ? (findBegun(turns, index, text, timesToCome, blocks.slice(at + 1)) ?? findRetried(turns, index, text, timesToCome)) : undefined
    if (begun !== undefined) {
      index = begun
      moved = findMoved(turns, index)
      beforeRetry = []
      sinceRetry = []
    }
    const turn = turns[index]
    // The call that started the agent stands before the first question
    if (turn === undefined || turn.isCompacted) continue
    if (role === 'assistant') {
      // Claude Code can write a failure into the record as if it were an answer
      const answer = turn.end.kind === 'failed' && turn.end.reason === text ? '' : text
      for (const written of [turn, ...sinceRetry.slice(-1)]) addBlock(written, block, answer)
    } else if (begun === undefined && hasLines(text, RETRY_TEXT)) {
      beforeRetry.push(...sinceRetry)
      sinceRetry = []
      // A notice can also have come while the answer ran that failed, so the last text goes to the last turn
      for (const [back, turnBefore] of moved.toReversed().entries()) Object.assign(turnBefore, beforeRetry.at(-1 - back))
      // Retry asked for the same answer again, so what came before it is void
      Object.assign(turn, { answer: '', steps: [] })
    } else if (begun === undefined && isNotice) sinceRetry.push({ answer: '', steps: [] })
  }
  return turns
}

/** Adds what the model wrote or called. */
function addBlock(written: Written, { type, id, name, input }: ApiContentBlock, text: string): void {
  if (type === 'tool_use') written.steps.push({ id: String(id), tool: String(name), summary: summarizeTool(fieldsOf(input)), isRunning: false })
  if (text.trim() !== '') written.answer = written.answer === '' ? text : `${written.answer}\n\n${text}`
}

/** Finds the turns without a question directly before one that begins. What began before the question was asked has its text by then. */
function findMoved(turns: readonly ChatTurn[], index: number): ChatTurn[] {
  const questionBefore = turns.findLastIndex((turn, at) => at < index && turn.question !== null)
  return turns.slice(questionBefore + 1, index).filter(turn => !turn.isCompacted && turn.answer === '' && turn.steps.length === 0)
}

/**
 * Finds the turn that a text of the user role begins.
 *
 * @param turns - All turns.
 * @param index - The turn the texts before belong to; -1 before the first.
 * @param text - The text.
 * @param timesToCome - How often a question stands further on in the record.
 * @param later - What follows the text in the record.
 * @returns The turn's index, or `undefined` when the text begins none.
 */
function findBegun(
  turns: readonly ChatTurn[],
  index: number,
  text: string,
  timesToCome: (question: string) => number,
  later: readonly Said[],
): number | undefined {
  if (text.includes(NOTICE)) {
    // A notice can also come while an answer runs; only when a turn of its own follows did it begin one
    if (turns[index + 1]?.question !== null) return undefined
    const questionAt = turns.findIndex((turn, at) => at > index && turn.question !== null)
    const turnsToCome = (questionAt === -1 ? turns.length : questionAt) - index - 1
    // The record of a compacted agent still has the end of what came before. A notice is of that part when more of them follow than
    // turns are left for, and what the model wrote to it is a kept answer already
    const reply = replyIn(later)
    const isBefore = countNotices(later) >= turnsToCome && reply !== '' && turns.some(turn => turn.isCompacted && turn.answer.includes(reply))
    return isBefore ? undefined : index + 1
  }
  // The next one may stand further on, in the same words too, when this one never reached the agent
  const found = turns.findIndex((turn, at) => at > index && turn.question !== null && isInRecord(turn) && hasLines(text, turn.question))
  const question = turns[found]?.question
  if (question === undefined || question === null) return undefined
  // After a compaction the record still has the end of what came before. When the same words come more often than they were asked
  // since, this is one of those from before
  return turns.some(turn => turn.isCompacted) && timesToCome(question) >= timesAsked(turns.slice(found), question) ? undefined : found
}

/** Counts the turns whose question the record has in these words. */
const timesAsked = (turns: readonly ChatTurn[], question: string) =>
  turns.filter(turn => turn.question !== null && isInRecord(turn) && hasLines(turn.question, question)).length

/** A part of the record: who wrote it, and its text. */
type Said = { role: string; text: string }

/** Whether this is a word of the person, as far as the record tells one from a notice. */
const isAsked = ({ role, text }: Said) => role === 'user' && text.trim() !== '' && !text.includes(NOTICE)

/** Whether Retry comes before any other word of the person; the notices between them asked nothing. */
function isRetryNext(later: readonly Said[]): boolean {
  return hasLines(later.find(isAsked)?.text ?? '', RETRY_TEXT)
}

/** Counts the notices before the next word of the person. */
function countNotices(later: readonly Said[]): number {
  const end = later.findIndex(isAsked)
  return later.slice(0, end === -1 ? later.length : end).filter(({ role, text }) => role === 'user' && text.includes(NOTICE)).length
}

/** Gives the first text the model wrote before the next text of the user role. The result of a tool has none. */
function replyIn(later: readonly Said[]): string {
  const next = later.find(({ text }) => text.trim() !== '')
  return next?.role === 'assistant' ? next.text : ''
}

/** Whether the side agent's record can have the question of a turn: one that never reached the agent is not in it. */
const isInRecord = ({ end }: ChatTurn) => end.kind !== 'failed' || end.isAsked

/**
 * Finds the turn that Retry begins in a record whose compaction took the question out: nothing else tells where its answer begins.
 *
 * @param turns - All turns.
 * @param index - The turn the texts before belong to; -1 before the first.
 * @param text - A text of the user role.
 * @param timesToCome - How often a question stands further on in the record.
 * @returns The turn's index, or `undefined` for any other text, and for a Retry of the turn at `index`.
 */
function findRetried(turns: readonly ChatTurn[], index: number, text: string, timesToCome: (question: string) => number): number | undefined {
  // Before the first turn has begun, the record can only have lost its question
  const canHaveLost = index === -1 || turns.some(turn => turn.isCompacted)
  if (!hasLines(text, RETRY_TEXT) || !canHaveLost) return undefined
  const now = turns[index]
  // Its question stands in the record, so Retry asks for its answer
  if (now !== undefined && !now.isCompacted && now.question !== null) return undefined
  const nextAt = turns.findIndex((turn, at) => at > index && isInRecord(turn))
  const next = turns[nextAt]
  if (next === undefined) return undefined
  // A turn without a question can be tried again too: this one, or the next when this one is from before the compaction
  const isRetried = next.question === null ? now?.isCompacted === true : timesToCome(next.question) < timesAsked(turns.slice(nextAt), next.question)
  return isRetried ? nextAt : undefined
}

/** Whether a text holds some lines whole, as Claude Code puts a question between lines of its own. */
const hasLines = (text: string, lines: string) => `\n${text}\n`.includes(`\n${lines}\n`)
