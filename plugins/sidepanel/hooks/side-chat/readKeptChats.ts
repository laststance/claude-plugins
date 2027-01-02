import type { ChatTurn, TurnEnd } from '../../types'

/**
 * What the store keeps of a question: everything but the answer and the steps, which the side agent's record has. `answer` is there
 * when the agent was compacted since, and empty when there was none or no room for it.
 */
export type KeptTurn = Pick<ChatTurn, 'question' | 'askedAt' | 'end'> & { answer?: string }

/** What the store keeps of a side chat. `draft` begins with the questions that waited. */
export type KeptChat = { agentId: string | null; turns: KeptTurn[]; draft: string }

/**
 * Gives an object to look fields up in, whatever the value is; for data that Claude Code or the store hands over unchecked.
 *
 * @param value - Anything.
 * @returns The value when it is an object, else one without fields.
 */
export const fieldsOf = (value: unknown) => (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>

/**
 * Checks side chats that come from the store, which a person can edit and another version can have written.
 *
 * @param value - What was kept, unchecked.
 * @returns The chats by tab id; a chat or a question of the wrong shape is left out.
 * @example
 * readKeptChats({ 'tab-1': { agentId: 7, turns: [] } }) // => {}
 */
export function readKeptChats(value: unknown): Record<string, KeptChat> {
  const chats: Record<string, KeptChat> = {}
  for (const [tabId, kept] of Object.entries(fieldsOf(value))) {
    const { agentId, turns, draft } = fieldsOf(kept)
    if ((typeof agentId !== 'string' && agentId !== null) || !Array.isArray(turns)) continue
    chats[tabId] = { agentId, turns: turns.flatMap(readTurn), draft: typeof draft === 'string' ? draft : '' }
  }
  return chats
}

/** Reads one question; an unusable one is left out. */
function readTurn(value: unknown): KeptTurn[] {
  const { question, askedAt, end, answer } = fieldsOf(value)
  if ((typeof question !== 'string' && question !== null) || typeof askedAt !== 'number') return []
  return [{ question, askedAt, end: readEnd(end), ...(typeof answer === 'string' ? { answer } : {}) }]
}

/** Reads how a question ended. Without an end Claude Code was left during the answer, and nothing runs any more. */
function readEnd(value: unknown): TurnEnd {
  const { kind, at, reason, isAsked } = fieldsOf(value)
  if (kind === 'answered' && typeof at === 'number') return { kind, at }
  if (kind === 'failed' && typeof at === 'number' && typeof reason === 'string') return { kind, at, reason, isAsked: isAsked === true }
  return { kind: 'stopped', at: kind === 'stopped' && typeof at === 'number' ? at : null }
}
