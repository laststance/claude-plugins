import type { EngineInterface } from 'claude-code'

import { getChats, tabOf } from './chatState'

/**
 * Gives a notice to the side agent above an agent, whose next turn answers it. Claude Code gives it to the main chat instead when
 * the agent that waits for it is not at work, for one after a failed request. The hooks on `agent.report` and `prompt.submit` run this.
 *
 * Nobody is woken when the chat was closed, or when the person has stopped its last answer.
 *
 * @param $ - The engine interface.
 * @param agentId - The agent that waited for the notice: the side agent, or one below it at any depth.
 * @param notice - A `<task-notification>`, which `readTurns` knows when the chat comes back.
 * @example
 * await passToSideAgent($, 'agent-child', '<task-notification>…</task-notification>')
 */
export async function passToSideAgent($: EngineInterface, agentId: string, notice: string): Promise<void> {
  const chats = await getChats($)
  const agents = await $.agent.list()
  for (let above: string | undefined = agentId; above !== undefined; above = agents.find(({ id }) => id === above)?.parentId) {
    const tabId = tabOf(chats, above)
    // An agent between, or the side agent of a closed chat
    if (tabId === undefined) continue
    const end = chats[tabId]?.turns.at(-1)?.end
    const isStopped = end?.kind === 'stopped' || (end?.kind === 'running' && end.isStopping)
    if (!isStopped) await $.session.send({ to: { agentId: above }, text: notice }).catch(() => undefined)
    return
  }
}
