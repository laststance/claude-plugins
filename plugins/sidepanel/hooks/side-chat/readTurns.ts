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
    const isToCome = (question: string) => blocks.slice(at + 1).some(later => later.role === 'user' && hasLines(later.text, question))
    const begun = role === 'user' ? (findBegun(turns, index, text) ?? findRetried(turns, index, text, isToCome)) : undefined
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
    } else if (begun === undefined && text.includes(NOTICE)) sinceRetry.push({ answer: '', steps: [] })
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
 * @returns The turn's index, or `undefined` when the text begins none.
 */
function findBegun(turns: readonly ChatTurn[], index: number, text: string): number | undefined {
  // A notice can also come while an answer runs; only when a turn of its own follows did it begin one
  if (text.includes(NOTICE)) return turns[index + 1]?.question === null ? index + 1 : undefined
  // A question that never reached the agent is not in the record, so the next one may stand further on, in the same words too
  const isInRecord = ({ end }: ChatTurn) => end.kind !== 'failed' || end.isAsked
  const found = turns.findIndex((turn, at) => at > index && turn.question !== null && isInRecord(turn) && hasLines(text, turn.question))
  return found === -1 ? undefined : found
}

/**
 * Finds the turn that Retry begins in a record whose compaction took the question out: nothing else tells where its answer begins.
 *
 * @param turns - All turns.
 * @param index - The turn the texts before belong to; -1 before the first.
 * @param text - A text of the user role.
 * @param isToCome - Whether a question stands further on in the record.
 * @returns The turn's index, or `undefined` for any other text, and for a Retry of the turn at `index`.
 */
function findRetried(turns: readonly ChatTurn[], index: number, text: string, isToCome: (question: string) => boolean): number | undefined {
  if (!hasLines(text, RETRY_TEXT) || !turns.some(turn => turn.isCompacted)) return undefined
  const now = turns[index]
  // Its question stands in the record, so Retry asks for its answer
  if (now !== undefined && !now.isCompacted && now.question !== null) return undefined
  const next = turns[index + 1]
  if (next === undefined) return undefined
  // A turn without a question can be tried again too: this one, or the next when this one is from before the compaction
  const isRetried = next.question === null ? now?.isCompacted === true : !isToCome(next.question)
  return isRetried ? index + 1 : undefined
}

/** Whether a text holds some lines whole, as Claude Code puts a question between lines of its own. */
const hasLines = (text: string, lines: string) => `\n${text}\n`.includes(`\n${lines}\n`)
