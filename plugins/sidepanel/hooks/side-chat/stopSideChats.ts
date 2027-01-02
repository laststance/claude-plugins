import type { AgentInfo, EngineInterface, SessionEndReason } from 'claude-code'

import type { Chat } from '../../types'
import { applyChatEvent } from './applyChatEvent'
import { changeChats, getChats, getLive, getSideTasks, holdSideTasks, isAnswering, setLive } from './chatState'
import { AT_WORK, stopSideAgent } from './stopSideAgent'

/**
 * Closes one side chat for good: what runs in it stops, and then the chat is forgotten. The `×` of its tab runs it.
 *
 * @param $ - The engine interface.
 * @param tabId - The tab it is in.
 * @returns False when Claude Code refused the stop, which a toast says. The chat stays then, or its agent would run on unseen.
 * @example
 * if (await closeSideChat($, 'tab-2')) await applyMove($, { kind: 'close', id: 'tab-2' })
 */
export async function closeSideChat($: EngineInterface, tabId: string): Promise<boolean> {
  const chat = (await getChats($))[tabId]
  await applyChatEvent($, tabId, { kind: 'closing' })
  if (chat !== undefined && !(await stopAgents($, [chat]))) return false
  await changeChats($, ({ [tabId]: _, ...others }) => others)
  await setLive($, tabId, null)
  return true
}

/**
 * Stops every running answer and every subagent at work. Runs before another conversation takes the place of this one, since a
 * side agent goes on by itself after `/clear`, and when the plugin is turned off.
 *
 * The chats say `Stopped` at once: nobody waits for the end, and a queued question must not go out at it.
 *
 * @param $ - The engine interface.
 * @param reason - Why the session ends; `unload` when the plugin is turned off.
 */
export async function stopSideChats($: EngineInterface, reason: SessionEndReason): Promise<void> {
  await holdSideTasks($)
  const chats = await getChats($)
  const live = await getLive($)
  const at = await $.clock.now()
  for (const tabId of Object.keys(chats)) await applyChatEvent($, tabId, { kind: 'session ended', answer: live[tabId]?.text ?? '', at })
  await stopAgents($, Object.values(chats))
  if (reason === 'unload') await stopWaitingAgents($)
}

/**
 * Stops the side agents that answer, and those with a subagent at work: its row is hidden, so nobody would see it run on. A
 * command alone runs on, as the row under the prompt names it.
 *
 * A side agent that has not started yet is stopped when it has, as no chat knows it then.
 *
 * @returns False when Claude Code refused to stop one of them.
 */
async function stopAgents($: EngineInterface, chats: readonly Chat[]): Promise<boolean> {
  if (chats.length === 0) return true
  const agents = await $.agent.list()
  const atWork = chats.flatMap(chat => (chat.agentId !== null && (isAnswering(chat) || hasWorkBelow(agents, chat.agentId)) ? chat.agentId : []))
  // Claude Code stops everything below an agent with it
  const stops = await Promise.all(atWork.map(agentId => stopSideAgent($, agentId)))
  return !stops.includes('refused')
}

/** Whether an agent below this one is at work, at any depth: one that has ended can have left another running. */
const hasWorkBelow = (agents: readonly AgentInfo[], agentId: string): boolean =>
  agents.some(({ id, parentId, status }) => parentId === agentId && (AT_WORK.includes(status) || hasWorkBelow(agents, id)))

/**
 * Stops the side agents that wait for a command they left running, also those of closed chats, and the command with them. Its
 * end wakes the agent, and with the plugin off nothing would hold that back or keep the report out of the main chat.
 */
async function stopWaitingAgents($: EngineInterface): Promise<void> {
  const sideTasks = await getSideTasks($)
  if (sideTasks.length === 0) return
  const waiting = (await $.agent.list()).filter(({ id, status }) => status === 'waiting' && sideTasks.includes(id))
  await Promise.all(waiting.map(({ id }) => stopSideAgent($, id)))
}
