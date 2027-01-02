import type { EngineInterface } from 'claude-code'

import type { Chat, ChatTurn, LiveAnswer } from '../../types'
import { bytesOf } from '../utils/bytesOf'
import { EMPTY_CHAT, changeChats, getChats, setLive, takeSideTasksAlong } from './chatState'
import { KEPT_ANSWER_BYTES } from './constants'
import { readKeptChats } from './readKeptChats'
import type { KeptChat, KeptTurn } from './readKeptChats'
import { readTurns } from './readTurns'
import { takeBack } from './takeBack'

/**
 * Takes out of the chats what has to outlive the session: the questions, how each ended, and the text in the field. The answers
 * stay with the side agent, which Claude Code keeps, but for those from before a compaction.
 *
 * @param running - The side chats by tab id.
 * @param live - The answers that arrive now, by tab id. One that began before a compaction is kept as far as it has come.
 * @returns JSON data for the store; {@link restoreChats} reads it.
 */
export function chatsToKeep(running: Record<string, Chat>, live: Record<string, LiveAnswer>): Record<string, KeptChat> {
  const withLive = (tabId: string, turn: ChatTurn) => (turn.isCompacted && turn.end.kind === 'running' ? { ...turn, answer: live[tabId]?.text ?? '' } : turn)
  const chats = Object.fromEntries(Object.entries(running).map(([tabId, chat]) => [tabId, { ...chat, turns: chat.turns.map(turn => withLive(tabId, turn)) }]))
  const fitting = findFitting(Object.values(chats).flatMap(({ turns }) => turns))
  const kept = ({ agentId, turns, queue, draft }: Chat): KeptChat => ({
    agentId,
    turns: turns.map(turn => turnToKeep(fitting.has(turn) ? turn : { ...turn, answer: '' })),
    draft: takeBack(queue, draft),
  })
  const all = Object.entries(chats).map(([tabId, chat]) => [tabId, kept(chat)] as const)
  return Object.fromEntries(all.filter(([, { turns, draft }]) => turns.length > 0 || draft !== ''))
}

/** Finds the turns whose answers the store has room for, the newest first. */
function findFitting(turns: readonly ChatTurn[]): Set<ChatTurn> {
  const fitting = new Set<ChatTurn>()
  let bytes = 0
  for (const turn of turns.filter(({ isCompacted }) => isCompacted).sort((left, right) => right.askedAt - left.askedAt)) {
    bytes += bytesOf(turn.answer)
    if (bytes > KEPT_ANSWER_BYTES) break
    fitting.add(turn)
  }
  return fitting
}

/** Takes out of a turn what the side agent's record does not have. */
const turnToKeep = ({ question, askedAt, end, isCompacted, answer }: ChatTurn): KeptTurn => ({ question, askedAt, end, ...(isCompacted ? { answer } : {}) })

/**
 * Brings the chats of a session back; runs when a session starts or another one is opened.
 *
 * @param $ - The engine interface.
 * @param value - What {@link chatsToKeep} gave, unchecked; `undefined` for a session without side chats.
 * @param tabIds - The tabs that are side chats. A chat without a tab is left out, a tab without a chat starts empty.
 */
export async function restoreChats($: EngineInterface, value: unknown, tabIds: readonly string[]): Promise<void> {
  const kept = Object.entries(readKeptChats(value)).filter(([tabId]) => tabIds.includes(tabId))
  // First of all, since a report can come while the answers are read, and must not reach the main chat
  await takeSideTasksAlong(
    $,
    kept.flatMap(([, { agentId }]) => agentId ?? []),
  )
  for (const tabId of Object.keys(await getChats($))) await setLive($, tabId, null)
  // The questions are there before the answers are read, so that what is typed or asked meanwhile goes on from them
  const withoutAnswers = ({ agentId, turns, draft }: KeptChat): Chat => ({ ...EMPTY_CHAT, agentId, turns: readTurns([], turns), draft, field: draft })
  await changeChats($, () => Object.fromEntries(kept.map(([tabId, chat]) => [tabId, withoutAnswers(chat)])))
  await Promise.all(kept.map(([tabId, { agentId }]) => (agentId === null ? undefined : readAnswers($, tabId, agentId))))
}

/** Reads the answers of one chat from its side agent's record, and leaves what happened in the chat meanwhile. */
async function readAnswers($: EngineInterface, tabId: string, agentId: string): Promise<void> {
  // The other form of the record leaves out the texts that begin each later answer
  const messages = await $.session.messages({ agentId, as: 'api' }).catch(() => undefined)
  await changeChats($, chats => {
    const chat = chats[tabId]
    // Its tab was closed meanwhile
    if (chat?.agentId !== agentId) return chats
    if (!Array.isArray(messages)) return { ...chats, [tabId]: { ...chat, isReadable: false } }
    const read = readTurns(messages, chat.turns.map(turnToKeep))
    return { ...chats, [tabId]: { ...chat, turns: chat.turns.map((turn, index) => (hasNoAnswer(turn) ? (read[index] ?? turn) : turn)) } }
  })
}

/** Whether a turn has ended and nothing of its answer is there. */
const hasNoAnswer = ({ end, answer, steps }: ChatTurn) => end.kind !== 'running' && answer === '' && steps.length === 0
