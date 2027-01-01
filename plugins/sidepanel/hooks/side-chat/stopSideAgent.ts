import type { AgentStatus, EngineInterface } from 'claude-code'

import { visibleText } from '../utils/visibleText'
import { DELIVERY_MS } from './constants'

/** The last question to each side agent, by the agent's id. Until it has arrived, Claude Code finds nothing to stop. */
const deliveries = new Map<string, Promise<unknown>>()

/**
 * Notes a question that is on its way to a side agent, so that a stop waits for it.
 *
 * @param agentId - The side agent.
 * @param delivery - Settles when the question has arrived, or cannot.
 */
export function noteDelivery(agentId: string, delivery: Promise<unknown>): void {
  deliveries.set(agentId, delivery)
}

/** How an agent stands that spends tokens now, or will once something it waits for has ended. */
export const AT_WORK: readonly AgentStatus[] = ['pending', 'running', 'waiting']

/**
 * Stops a side agent; stop, `×`, another session and turning the plugin off run it. Its turn then ends with `aborted`.
 *
 * @param $ - The engine interface.
 * @param agentId - The side agent.
 * @returns `nothing` when it was not at work, and `refused` when it works on, which a toast says.
 */
export async function stopSideAgent($: EngineInterface, agentId: string): Promise<'stopped' | 'nothing' | 'refused'> {
  const delivery = deliveries.get(agentId)
  if (delivery !== undefined) await Promise.race([delivery, $.clock.sleep(DELIVERY_MS)])
  const stopped = await $.tool.call({ tool: 'TaskStop', task_id: agentId }).catch(error => ({ deny: String(error) }))
  if (stopped.deny === undefined && stopped.isError !== true) return 'stopped'
  // The answer is the same for an agent that has just ended and for a rule of the person that lets nobody stop it
  const agents = await $.agent.list()
  if (!agents.some(({ id, status }) => id === agentId && AT_WORK.includes(status))) return 'nothing'
  $.ui.toast(`Could not stop the answer: ${visibleText(stopped.deny ?? stopped.text ?? 'Claude Code refused')}`)
  return 'refused'
}
