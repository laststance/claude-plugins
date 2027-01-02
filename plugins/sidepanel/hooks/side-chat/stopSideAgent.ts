import type { AgentInfo, AgentStatus, EngineInterface } from 'claude-code'

import { visibleText } from '../utils/visibleText'
import { DELIVERY_MS } from './constants'

/** A question on its way to a side agent. Until it has arrived, Claude Code finds nothing to stop. */
type Delivery = {
  question: string
  /** Settles when the question has arrived, or cannot. */
  arrived: Promise<{ isDelivered: boolean }>
  /** Whether stop was pressed and did not wait for the question any longer, so that its answer has to be stopped later. */
  isStopped: boolean
}

/** The last question to each side agent, by the agent's id. */
const deliveries = new Map<string, Delivery>()

/**
 * Notes a question that is on its way to a side agent, so that a stop waits for it; `applyChatEvent` calls it for each one it sends.
 *
 * @param agentId - The side agent.
 * @param question - The text that was sent.
 * @param arrived - Settles when the question has arrived, or cannot.
 * @returns What tells, once it has arrived, whether to go on with it.
 * @example
 * const delivery = noteDelivery('agent-1', 'Since when?', $.session.send({ to: { agentId: 'agent-1' }, text: 'Since when?' }))
 */
export function noteDelivery(agentId: string, question: string, arrived: Delivery['arrived']): Delivery {
  const delivery = { question, arrived, isStopped: false }
  deliveries.set(agentId, delivery)
  return delivery
}

/**
 * Tells whether a question is the last one that was sent to its side agent. What becomes of an earlier one is not what the chat
 * waits for, and a stop would end the answer to the later one with it.
 *
 * @param agentId - The side agent.
 * @param delivery - From {@link noteDelivery}.
 */
export const isLastDelivery = (agentId: string, delivery: Delivery) => deliveries.get(agentId) === delivery

/**
 * Tells whether a turn of a side agent answers a question that was stopped on its way; `turn.start` asks. The chat has said
 * `Stopped` by then, and the turn is stopped as soon as the question has arrived.
 *
 * @param agentId - The side agent.
 * @param text - What the turn begins with. Claude Code puts words of its own around the question.
 */
export function isForStoppedQuestion(agentId: string, text: string): boolean {
  const delivery = deliveries.get(agentId)
  return delivery?.isStopped === true && text.includes(delivery.question)
}

/** How an agent stands that spends tokens now, or will once something it waits for has ended. */
const AT_WORK: readonly AgentStatus[] = ['pending', 'running', 'waiting']

/**
 * Tells whether an agent below another one is at work, at any depth: one that has ended can have left another running.
 *
 * @param agents - From `$.agent.list()`.
 * @param agentId - The other one.
 */
export const hasWorkBelow = (agents: readonly AgentInfo[], agentId: string): boolean =>
  agents.some(({ id, parentId, status }) => parentId === agentId && (AT_WORK.includes(status) || hasWorkBelow(agents, id)))

/**
 * Stops a side agent; stop, `×`, another session and turning the plugin off run it, and a question that arrives after its stop. The
 * turn of the agent then ends with `aborted`.
 *
 * @param $ - The engine interface.
 * @param agentId - The side agent.
 * @returns `nothing` when it was not at work, and `refused` when it works on, which a toast says.
 */
export async function stopSideAgent($: EngineInterface, agentId: string): Promise<'stopped' | 'nothing' | 'refused'> {
  const delivery = deliveries.get(agentId)
  if (delivery !== undefined && !(await hasArrived($, delivery))) delivery.isStopped = true
  const stopped = await $.tool.call({ tool: 'TaskStop', task_id: agentId }).catch(error => ({ deny: String(error) }))
  if (stopped.deny === undefined && stopped.isError !== true) return 'stopped'
  // The answer is the same for an agent that has just ended and for a rule of the person that lets nobody stop it
  const agents = await $.agent.list()
  if (!agents.some(({ id, status }) => id === agentId && AT_WORK.includes(status)) && !hasWorkBelow(agents, agentId)) return 'nothing'
  // The chat goes on, and with it the question on its way
  if (delivery !== undefined) delivery.isStopped = false
  $.ui.toast(`Could not stop the answer: ${visibleText(stopped.deny ?? stopped.text ?? 'Claude Code refused')}`)
  return 'refused'
}

/** Waits a second at most until a question has arrived, or cannot. */
async function hasArrived($: EngineInterface, { arrived }: Delivery): Promise<boolean> {
  return await Promise.race([arrived.then(() => true), $.clock.sleep(DELIVERY_MS).then(() => false)])
}
