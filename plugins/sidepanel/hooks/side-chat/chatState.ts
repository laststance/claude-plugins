import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Chat, LiveAnswer, RunsOn } from '../../types'
import { markChanged } from '../utils/changeMark'

/** A side chat before its first question. */
export const EMPTY_CHAT: Chat = {
  agentId: null,
  turns: [],
  queue: [],
  draft: '',
  field: '',
  isReadable: true,
  lastBlock: null,
  isFollowing: true,
  top: 0,
}

/** The side chats by tab id. `claude plugin validate` wants an atom in the file that reads it. */
const chatsAtom = atom({ plugin: 'sidepanel', key: 'chats' } as const, {} as Record<string, Chat>)

/** The answers that arrive now, by tab id; apart from the chats, since they change ten times a second. */
const liveAtom = atom({ plugin: 'sidepanel', key: 'live' } as const, {} as Record<string, LiveAnswer>)

/** The ids of everything side chats started. */
const sideTasksAtom = atom({ plugin: 'sidepanel', key: 'sideTasks' } as const, [] as string[])

/** Who started each of them, by its id; a side agent has nobody here. */
const startersAtom = atom({ plugin: 'sidepanel', key: 'starters' } as const, {} as Record<string, string>)

/** What the last request ran on. */
const runsOnAtom = atom({ plugin: 'sidepanel', key: 'runsOn' } as const, null as RunsOn | null)

/**
 * Reads the side chats; a drawing that calls it is drawn again when one changes.
 *
 * @param $ - The engine interface.
 */
export async function getChats($: EngineInterface): Promise<Record<string, Chat>> {
  return await read($, chatsAtom)
}

/**
 * Changes the side chats.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param change - Gives the new chats; it runs again when another change came first.
 */
export async function changeChats($: EngineInterface, change: (chats: Record<string, Chat>) => Record<string, Chat>): Promise<void> {
  await update($, chatsAtom, change)
  markChanged()
}

/**
 * Changes one side chat in place; for what the person sees of it, such as the draft. What happens to its questions and
 * answers goes through `applyChatEvent`.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param tabId - Which chat; one that is not there starts empty.
 * @param change - Gives the fields that change.
 * @example
 * await changeChat($, 'tab-2', () => ({ draft: 'Why Tauri?' }))
 */
export async function changeChat($: EngineInterface, tabId: string, change: (chat: Chat) => Partial<Chat>): Promise<void> {
  await changeChats($, chats => {
    const chat = chats[tabId] ?? EMPTY_CHAT
    return { ...chats, [tabId]: { ...chat, ...change(chat) } }
  })
}

/**
 * Finds the chat of a side agent.
 *
 * @param chats - The side chats by tab id.
 * @param agentId - Any agent's id.
 * @returns The tab id, or `undefined` for an agent that is no side agent or whose chat was closed.
 */
export function tabOf(chats: Record<string, Chat>, agentId: string): string | undefined {
  return Object.keys(chats).find(tabId => chats[tabId]?.agentId === agentId)
}

/**
 * Tells whether an answer of a chat runs, which is where its spinner, its stop button and its queue come from.
 *
 * @param chat - The chat.
 * @returns True from the question until the side agent's turn has ended, also while the agent is still on its way.
 */
export const isAnswering = (chat: Chat) => chat.turns.at(-1)?.end.kind === 'running'

/**
 * Reads the answers that arrive now.
 *
 * @param $ - The engine interface.
 */
export async function getLive($: EngineInterface): Promise<Record<string, LiveAnswer>> {
  return await read($, liveAtom)
}

/**
 * Changes the answer that arrives in one chat.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param tabId - Which chat.
 * @param answer - What has arrived until now; `null` once the turn holds the answer.
 */
export async function setLive($: EngineInterface, tabId: string, answer: LiveAnswer | null): Promise<void> {
  await update($, liveAtom, live => {
    const { [tabId]: _, ...others } = live
    return answer === null ? others : { ...others, [tabId]: answer }
  })
}

/**
 * Puts the text that has arrived until now into the answer of a chat; the response of a side agent does so while it streams. Once
 * the turn has ended its answer is taken out, and then nothing happens: a write that comes late must not begin the next answer.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param tabId - Which chat.
 * @param text - Gives the text. It runs again when another change came first, so that an earlier part never lands over a later one.
 */
export async function setLiveText($: EngineInterface, tabId: string, text: () => string): Promise<void> {
  await update($, liveAtom, live => (live[tabId] === undefined ? live : { ...live, [tabId]: { text: text(), isThinking: false } }))
}

/** The ids on their way into the next conversation. */
let heldSideTasks: readonly string[] = []

/**
 * Reads the ids of everything side chats started: side agents, their subagents and the commands they left running. The held ones
 * count too, since a report can come while `$.state` is empty between two conversations.
 *
 * @param $ - The engine interface.
 */
export async function getSideTasks($: EngineInterface): Promise<readonly string[]> {
  return [...heldSideTasks, ...(await read($, sideTasksAtom))]
}

/**
 * Notes ids the main chat must not hear of. None is ever taken out, since a report can come long after a chat was closed.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param ids - The ids; known ones are left out.
 * @param starter - The agent that started them; none for a side agent.
 */
export async function addSideTasks($: EngineInterface, ids: readonly string[], starter?: string): Promise<void> {
  await update($, sideTasksAtom, tasks => [...new Set([...tasks, ...ids])])
  if (starter !== undefined) await update($, startersAtom, starters => ({ ...starters, ...Object.fromEntries(ids.map(id => [id, starter])) }))
}

/**
 * Reads who started what in the side chats, by the ids of {@link getSideTasks}.
 *
 * @param $ - The engine interface.
 */
export async function getStarters($: EngineInterface): Promise<Readonly<Record<string, string>>> {
  return await read($, startersAtom)
}

/**
 * Holds the noted ids while another conversation takes the place of this one: Claude Code empties `$.state` in between, and a
 * command that a side chat of the old conversation left running can still end in the new one.
 *
 * @param $ - The engine interface.
 */
export async function holdSideTasks($: EngineInterface): Promise<void> {
  heldSideTasks = await getSideTasks($)
}

/**
 * Notes the held ids again, and those of the chats that come back with the conversation.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param ids - The side agents of the conversation that runs now.
 */
export async function takeSideTasksAlong($: EngineInterface, ids: readonly string[]): Promise<void> {
  await addSideTasks($, [...heldSideTasks, ...ids])
}

/**
 * Reads what the last request ran on.
 *
 * @param $ - The engine interface.
 */
export async function getRunsOn($: EngineInterface): Promise<RunsOn | null> {
  return await read($, runsOnAtom)
}

/**
 * Notes what a request runs on; each first request of a turn does, so a `/model` shows with the next one.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param now - The model and the effort the request names.
 */
export async function setRunsOn($: EngineInterface, now: RunsOn): Promise<void> {
  const before = await getRunsOn($)
  // Writing draws the panel again, and almost every request runs on what the last one did
  if (before?.model !== now.model || before.effort !== now.effort) await update($, runsOnAtom, () => now)
}
