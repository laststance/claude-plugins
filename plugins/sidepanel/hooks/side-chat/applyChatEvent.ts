import type { EngineInterface } from 'claude-code'

import type { Chat } from '../../types'
import { movePanel } from '../panel/movePanel'
import { changePanel } from '../panel/panelState'
import { EMPTY_CHAT, addSideTasks, changeChats, getChats, getLive, isAnswering, setLive, tabOf } from './chatState'
import { AGENT_DESCRIPTION } from './constants'
import { moveChat } from './moveChat'
import type { ChatCall, ChatEvent, Moved } from './moveChat'
import { nameChat } from './nameChat'
import { promptFor } from './promptFor'
import { scrollPanel } from './scrollPanel'
import { noteDelivery, stopSideAgent } from './stopSideAgent'

/**
 * Applies an event to a side chat and does what it asks for: start the side agent, send it a question, stop it, name the tab
 * and set its spinner. Every press in a chat and every hook on a side agent comes through here.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param tabId - Which chat.
 * @param event - What happened.
 * @example
 * await applyChatEvent($, 'tab-2', { kind: 'ask', text: 'Why Tauri?', at: await $.clock.now() })
 */
export async function applyChatEvent($: EngineInterface, tabId: string, event: ChatEvent): Promise<void> {
  let before: Chat = EMPTY_CHAT
  let moved: Moved = { chat: EMPTY_CHAT, call: null }
  await changeChats($, chats => {
    before = chats[tabId] ?? EMPTY_CHAT
    moved = moveChat(before, event)
    return moved.chat === before ? chats : { ...chats, [tabId]: moved.chat }
  })
  const { chat, call } = moved
  if (chat === before) return

  // A new turn starts without the text of the one before it
  if (chat.turns.length !== before.turns.length || isAnswering(chat) !== isAnswering(before)) await setLive($, tabId, null)
  if (isAnswering(chat) !== isAnswering(before)) await changePanel($, panel => movePanel(panel, { kind: 'busy', id: tabId, isBusy: isAnswering(chat) }))
  if (event.kind === 'ask' || event.kind === 'retry') await scrollPanel($, 'end')
  if (call !== null) void carryOut($, tabId, call)
  if (event.kind === 'ask' && chat.turns.length === 1 && call !== null) void nameChat($, tabId, event.text)
}

/** Asks Claude Code for what an event needs. What comes of it is an event again. */
async function carryOut($: EngineInterface, tabId: string, call: ChatCall): Promise<void> {
  switch (call.kind) {
    case 'spawn':
      return await spawnSideAgent($, tabId, call.question)
    case 'send': {
      const delivery = $.session
        .send({ to: { agentId: call.agentId }, text: call.text })
        .catch(error => ({ isDelivered: false as const, reason: String(error) }))
      noteDelivery(call.agentId, delivery)
      const sent = await delivery
      if (!sent.isDelivered) await applyChatEvent($, tabId, { kind: 'not started', reason: sent.reason, at: await $.clock.now() })
      return
    }
    case 'stop': {
      const stopped = await stopSideAgent($, call.agentId)
      if (stopped === 'stopped') return
      if (stopped === 'refused') return await applyChatEvent($, tabId, { kind: 'stop refused' })
      const answer = (await getLive($))[tabId]?.text ?? ''
      return await applyChatEvent($, tabId, { kind: 'nothing to stop', answer, at: await $.clock.now() })
    }
  }
}

/** Forks the main chat for the first question. */
async function spawnSideAgent($: EngineInterface, tabId: string, question: string): Promise<void> {
  const sessionId = await $.session.id()
  const spawned = await $.agent
    .spawn({ prompt: promptFor(question), description: AGENT_DESCRIPTION, subagentType: 'fork' })
    .catch(error => ({ deny: String(error), agentId: undefined }))
  // All reads of one dispatch give the state of one moment, so what happened meanwhile is seen from a new one
  void $.clock.after(0, () => adoptSideAgent($, tabId, sessionId, spawned))
}

/** Gives the side agent to its chat, unless its first turn has done so, and stops it when the chat is gone. */
async function adoptSideAgent($: EngineInterface, tabId: string, sessionId: string, { agentId, deny }: { agentId?: string; deny?: string }): Promise<void> {
  // The tabs of another session have the same ids
  const isSameSession = (await $.session.id()) === sessionId
  if (agentId === undefined) {
    if (!isSameSession || (await getChats($))[tabId]?.agentId !== null) return
    return await applyChatEvent($, tabId, { kind: 'not started', reason: deny ?? 'Claude Code started no agent.', at: await $.clock.now() })
  }
  await addSideTasks($, [agentId])
  if (isSameSession) await applyChatEvent($, tabId, { kind: 'started', agentId })
  // The tab was closed, or the session changed, before the agent was there
  if (tabOf(await getChats($), agentId) === undefined) await stopSideAgent($, agentId)
}
