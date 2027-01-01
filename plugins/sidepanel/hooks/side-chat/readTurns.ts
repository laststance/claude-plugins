import type { ApiContentBlock, ApiMessage } from 'claude-code'

import type { ChatTurn } from '../../types'
import { RETRY_TEXT } from './constants'
import { fieldsOf } from './readKeptChats'
import type { KeptTurn } from './readKeptChats'
import { summarizeTool } from './summarizeTool'

/** What stands in the message that tells a side agent that something it left running has ended. */
const NOTICE = '<task-notification>'

/**
 * Puts the questions that were kept together with the answers in the side agent's record.
 *
 * The record also holds what Claude Code says to the agent, such as its rules for forks, and wraps each question in words of
 * its own. So the questions are the kept ones, a text of the user role only tells where the answer to one begins, and one
 * that belongs to none is not shown.
 *
 * @param messages - The side agent's conversation, oldest first.
 * @param kept - The questions as they were kept, oldest first.
 * @returns A turn for each kept question, with its answer and steps as far as the record has them.
 */
export function readTurns(messages: readonly ApiMessage[], kept: readonly KeptTurn[]): ChatTurn[] {
  const turns = kept.map((turn): ChatTurn => ({ ...turn, steps: [], areStepsShown: false, answer: '' }))
  let index = -1
  for (const { role, content } of messages) {
    // Two questions stand in one message when the first got no answer
    for (const block of content) {
      const text = typeof block.text === 'string' ? block.text : ''
      const begun = role === 'user' ? findBegun(turns, index, text) : undefined
      index = begun ?? index
      const turn = turns[index]
      // The call that started the agent stands before the first question
      if (turn === undefined) continue
      if (role === 'assistant') addBlock(turn, block, text)
      // Retry asked for the same answer again, so what came before it is void
      else if (begun === undefined && hasLines(text, RETRY_TEXT)) Object.assign(turn, { answer: '', steps: [] })
    }
  }
  return turns
}

/** Adds what the model wrote or called to the answer it belongs to. */
function addBlock(turn: ChatTurn, { type, id, name, input }: ApiContentBlock, text: string): void {
  if (type === 'tool_use') turn.steps.push({ id: String(id), tool: String(name), summary: summarizeTool(fieldsOf(input)), isRunning: false })
  // Claude Code can write a failure into the record as if it were an answer
  const isFailure = turn.end.kind === 'failed' && turn.end.reason === text
  if (text.trim() !== '' && !isFailure) turn.answer = turn.answer === '' ? text : `${turn.answer}\n\n${text}`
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

/** Whether a text holds some lines whole, as Claude Code puts a question between lines of its own. */
const hasLines = (text: string, lines: string) => `\n${text}\n`.includes(`\n${lines}\n`)
