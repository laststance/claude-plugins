import type { EngineInterface } from 'claude-code'

import { visibleText } from '../utils/visibleText'
import { getChats, tabOf } from './chatState'
import { readStartedTasks, starterOf } from './startedTasks'
import { stopUnderWay } from './stopSideAgent'

/**
 * Gives a notice to the side agent above an agent or a workflow, whose next turn answers it. Claude Code gives it to the main chat
 * when the agent that waits for it has ended, for one after a failed request. The hooks on `agent.report` and `prompt.submit` run this.
 *
 * Nobody is woken when the chat was closed, or when the person has stopped its last answer. A notice that does not arrive is named
 * in a toast, since it stands in no chat then.
 *
 * @param $ - The engine interface.
 * @param taskId - What the notice is about.
 * @param notice - A `<task-notification>`, which {@link readTurns} knows when the chat comes back.
 * @example
 * passToSideAgent($, 'agent-child', '<task-notification>…</task-notification>')
 */
export function passToSideAgent($: EngineInterface, taskId: string, notice: string): void {
  // All reads of one dispatch give the state of one moment, so a stop that was pressed meanwhile is seen from a new one
  $.clock.after(0, () => void pass($, taskId, notice))
}

async function pass($: EngineInterface, taskId: string, notice: string): Promise<void> {
  const tasks = await readStartedTasks($)
  const chats = await getChats($)
  for (let above: string | undefined = taskId; above !== undefined; above = starterOf(tasks, above)) {
    const tabId = tabOf(chats, above)
    // What the notice is about, an agent between, or the side agent of a closed chat
    if (tabId === undefined) continue
    const end = chats[tabId]?.turns.at(-1)?.end
    const isStopped = stopUnderWay(above) !== undefined || end?.kind === 'stopped' || (end?.kind === 'running' && end.isStopping)
    if (isStopped) return
    const sent = await $.session.send({ to: { agentId: above }, text: notice }).catch(error => ({ isDelivered: false as const, reason: String(error) }))
    if (!sent.isDelivered) $.ui.toast(`A report did not reach its side chat: ${visibleText(sent.reason)}`)
    return
  }
}
