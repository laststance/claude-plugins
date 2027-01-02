import type { TurnCompleteReason } from 'claude-code'

import type { Chat, ChatStep, ChatTurn, TurnEnd } from '../../types'
import { EMPTY_CHAT } from './chatState'
import { RETRY_TEXT } from './constants'
import { takeBack } from './takeBack'

/** Everything that can happen to the questions and answers of a side chat; `at` is when, in milliseconds since the epoch. */
export type ChatEvent =
  /** The person sent a question. */
  | { kind: 'ask'; text: string; at: number }
  /** The forked agent is there. */
  | { kind: 'started'; agentId: string }
  /** No agent started, or the message did not reach it. */
  | { kind: 'not started'; reason: string; at: number }
  /** The side agent begins a turn: for the question, or because something it left running has ended. */
  | { kind: 'turn began'; at: number }
  | { kind: 'step began'; step: Omit<ChatStep, 'isRunning'> }
  | { kind: 'step ended'; id: string }
  /** Claude Code says why a request failed, a moment before or after the `ended` with `error`. */
  | { kind: 'failed'; reason: string; answer: string; at: number }
  | { kind: 'ended'; reason: TurnCompleteReason; explanation: string | null; answer: string; at: number }
  /** Claude Code put a summary in the place of the side agent's conversation. `isAnswerBegun`: a request of the turn that runs had gone out. */
  | { kind: 'compacted'; isAnswerBegun: boolean }
  | { kind: 'stop' }
  /** Claude Code did not stop the side agent, which works on. */
  | { kind: 'stop refused' }
  /** Claude Code found no side agent to stop, so no `ended` will come. */
  | { kind: 'nothing to stop'; answer: string; at: number }
  /** `×` on a queued question; `index` is where it stood when it was drawn. */
  | { kind: 'unqueue'; index: number; question: string }
  | { kind: 'retry'; at: number }
  /** `×` on the tab: what runs is about to be stopped, and its end must send no question that waits. */
  | { kind: 'closing' }
  /** Another conversation takes the place of this one, or the plugin is turned off: nobody hears the end of an answer. */
  | { kind: 'session ended'; answer: string; at: number }

/** What has to be asked of Claude Code after an event. */
export type ChatCall = { kind: 'spawn'; question: string } | { kind: 'send'; agentId: string; text: string } | { kind: 'stop'; agentId: string }

/** A chat after an event, and what it needs now. */
export type Moved = { chat: Chat; call: ChatCall | null }

/** What a failure says until, or unless, Claude Code names its reason. */
const UNKNOWN_FAILURE = 'The request failed.'

/** What a refusal without an explanation says. */
const UNKNOWN_REFUSAL = 'The model refused to answer.'

/**
 * Applies one event to a side chat; the only place that decides what is queued, what goes out next, and what Retry sends.
 * `applyChatEvent` runs it and carries out the call.
 *
 * @param chat - The chat as it is.
 * @param event - What happened.
 * @returns The chat after it, the same object when nothing changed, and the one call it needs, if any.
 * @example
 * moveChat(EMPTY_CHAT, { kind: 'ask', text: 'Why Tauri?', at: 0 }).call
 * // => { kind: 'spawn', question: 'Why Tauri?' }
 */
export function moveChat(chat: Chat, event: ChatEvent): Moved {
  const last = chat.turns.at(-1)
  const stay: Moved = { chat, call: null }
  switch (event.kind) {
    case 'ask':
      return ask(chat, event)
    case 'started': {
      if (last?.end.kind !== 'running' || chat.agentId !== null) return stay
      const started = { ...chat, agentId: event.agentId }
      // Stop was pressed before there was anything to stop
      return { chat: started, call: last.end.isStopping ? { kind: 'stop', agentId: event.agentId } : null }
    }
    case 'not started':
      return last?.end.kind === 'running' ? endTurn(chat, last, { kind: 'failed', at: event.at, reason: event.reason, isAsked: last.end.isAsked }) : stay
    case 'turn began':
      // A running turn is the one that was asked for
      return last?.end.kind === 'running' ? stay : { chat: { ...chat, turns: [...chat.turns, newTurn(null, event.at)] }, call: null }
    case 'step began':
      return changeSteps(chat, steps => [...steps, { ...event.step, isRunning: true }])
    case 'step ended':
      return changeSteps(chat, steps => steps.map(step => (step.id === event.id ? { ...step, isRunning: false } : step)))
    case 'failed': {
      const failed: TurnEnd = { kind: 'failed', at: event.at, reason: event.reason, isAsked: true }
      if (last?.end.kind === 'running') return endTurn(chat, { ...last, answer: event.answer }, failed)
      // `ended` was faster and has closed the turn without a reason
      return last?.end.kind === 'failed' && last.end.reason === UNKNOWN_FAILURE ? changeLast(chat, { end: failed }) : stay
    }
    case 'ended':
      return end(chat, event)
    case 'compacted': {
      // The question of a turn that is about to send its first request stands after the summary, and so will its answer
      const isAfter = (turn: ChatTurn) => turn === last && turn.end.kind === 'running' && !event.isAnswerBegun
      return { chat: { ...chat, turns: chat.turns.map(turn => (isAfter(turn) ? turn : { ...turn, isCompacted: true })) }, call: null }
    }
    case 'stop':
      if (last?.end.kind !== 'running' || last.end.isStopping) return stay
      return {
        chat: changeLast(chat, { end: { ...last.end, isStopping: true } }).chat,
        call: chat.agentId === null ? null : { kind: 'stop', agentId: chat.agentId },
      }
    case 'stop refused':
      return last?.end.kind === 'running' ? changeLast(chat, { end: { ...last.end, isStopping: false } }) : stay
    case 'nothing to stop':
      // The answer can have ended by itself meanwhile, and the turn that runs now is the next question's
      if (last?.end.kind !== 'running' || !last.end.isStopping) return stay
      return endTurn(chat, { ...last, answer: event.answer }, { kind: 'stopped', at: event.at })
    case 'unqueue': {
      // Questions leave at the front, so it can only have moved there, or be gone
      const at = chat.queue.lastIndexOf(event.question, event.index)
      if (at === -1) return stay
      return { chat: { ...chat, queue: chat.queue.filter((_, index) => index !== at), draft: takeBack([event.question], chat.draft) }, call: null }
    }
    case 'retry': {
      const failed = chat.turns[turnToRetry(chat)]
      if (failed?.end.kind !== 'failed') return stay
      const { question } = failed
      // At the end, since its answer comes after everything that stands there
      const turns = [...chat.turns.filter(turn => turn !== failed), newTurn(question, event.at, failed.end.isAsked)]
      return send({ ...chat, turns }, failed.end.isAsked ? RETRY_TEXT : (question ?? RETRY_TEXT))
    }
    case 'closing':
      return chat.queue.length === 0 ? stay : { chat: emptyQueue(chat), call: null }
    case 'session ended': {
      const emptied = emptyQueue(chat)
      if (last?.end.kind !== 'running') return { chat: emptied, call: null }
      return endTurn(emptied, { ...last, answer: event.answer }, { kind: 'stopped', at: event.at })
    }
  }
}

/**
 * Finds the turn that Retry asks for again; the drawing puts the button there, and the queue waits for it.
 *
 * @param chat - The chat.
 * @returns Where it stands: the last turn when it failed, else the last question when that failed, which a turn nobody asked for
 * can follow. -1 without one, and while an answer runs.
 */
export function turnToRetry({ turns }: Pick<Chat, 'turns'>): number {
  const last = turns.at(-1)
  if (last === undefined || last.end.kind === 'running') return -1
  const at = last.end.kind === 'failed' ? turns.length - 1 : turns.findLastIndex(turn => turn.question !== null)
  return turns[at]?.end.kind === 'failed' ? at : -1
}

/** Puts the questions that wait back into the field, over what was typed since. */
function emptyQueue(chat: Chat): Chat {
  const draft = takeBack(chat.queue, chat.draft)
  return { ...chat, queue: [], draft, field: draft }
}

/** A turn that has just begun. */
const newTurn = (question: string | null, askedAt: number, isAsked = false): ChatTurn => ({
  question,
  askedAt,
  steps: [],
  areStepsShown: false,
  answer: '',
  isCompacted: false,
  end: { kind: 'running', isStopping: false, isAsked },
})

/** Sends a question, or puts it behind those that wait. */
function ask(chat: Chat, { text, at }: Extract<ChatEvent, { kind: 'ask' }>): Moved {
  // An agent that cannot be read cannot be asked either
  const base = chat.isReadable ? { ...chat, draft: '' } : EMPTY_CHAT
  const view = { lastBlock: null, isFollowing: true }
  if (base.turns.at(-1)?.end.kind === 'running' || base.queue.length > 0) return { chat: { ...base, ...view, queue: [...base.queue, text] }, call: null }
  return begin({ ...base, ...view }, text, at)
}

/** Adds a turn for the question and hands it over. */
const begin = (chat: Chat, question: string, at: number): Moved => send({ ...chat, turns: [...chat.turns, newTurn(question, at)] }, question)

/** Hands a text to the side agent, which the first one starts. */
const send = (chat: Chat, text: string): Moved => ({
  chat,
  call: chat.agentId === null ? { kind: 'spawn', question: text } : { kind: 'send', agentId: chat.agentId, text },
})

/** Ends the turn that runs, by the way Claude Code says it ended. */
function end(chat: Chat, { reason, explanation, answer, at }: Extract<ChatEvent, { kind: 'ended' }>): Moved {
  const last = chat.turns.at(-1)
  // The reason of a failure came first and has closed the turn
  if (last?.end.kind !== 'running') return { chat, call: null }

  const answered: ChatTurn = { ...last, answer }
  switch (reason) {
    case 'answer':
      return endTurn(chat, answered, { kind: 'answered', at })
    case 'aborted':
      return endTurn(chat, answered, { kind: 'stopped', at })
    case 'error':
      return endTurn(chat, answered, { kind: 'failed', at, reason: UNKNOWN_FAILURE, isAsked: true })
    case 'refusal':
      return endTurn(chat, answered, { kind: 'failed', at, reason: explanation ?? UNKNOWN_REFUSAL, isAsked: true })
  }
}

/** Closes the last turn; the next queued question goes out, unless one that failed waits for Retry. */
function endTurn(chat: Chat, turn: ChatTurn, turnEnd: Exclude<TurnEnd, { kind: 'running' }>): Moved {
  const steps = turn.steps.map(step => (step.isRunning ? { ...step, isRunning: false } : step))
  const ended = changeLast(chat, { ...turn, steps, end: turnEnd }).chat
  const [next, ...rest] = chat.queue
  if (next === undefined || turnToRetry(ended) !== -1) return { chat: ended, call: null }
  return begin({ ...ended, queue: rest }, next, turnEnd.at ?? turn.askedAt)
}

/** Changes the steps of the turn that runs. */
function changeSteps(chat: Chat, change: (steps: ChatStep[]) => ChatStep[]): Moved {
  const last = chat.turns.at(-1)
  return last?.end.kind === 'running' ? changeLast(chat, { steps: change(last.steps) }) : { chat, call: null }
}

/** Changes fields of the newest turn. */
const changeLast = (chat: Chat, change: Partial<ChatTurn>): Moved => ({
  chat: { ...chat, turns: chat.turns.map((turn, index) => (index === chat.turns.length - 1 ? { ...turn, ...change } : turn)) },
  call: null,
})
