import type { EngineInterface } from 'claude-code'

import { visibleText } from '../utils/visibleText'
import { DELIVERY_MS } from './constants'
import { isAtWork, readStartedTasks, workBelow } from './startedTasks'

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

/** The stops of each side agent that are under way, by the agent's id. */
const stops = new Map<string, Promise<unknown>>()

/**
 * Gives the stops of a side agent that are under way: a second one can begin on the next question before the first is done. Its next question waits for it, or the stop would take a subagent of that one for
 * one of the question before; and a notice that comes meanwhile wakes nobody.
 *
 * @param agentId - The side agent.
 * @returns Resolves when the side agent and all below it are stopped, or work on; `undefined` while no stop is under way.
 */
export const stopUnderWay = (agentId: string): Promise<unknown> | undefined => stops.get(agentId)

/** What became of a stop. */
type Stopped = {
  /** `nothing`: it was not at work. `refused`: it works on. */
  sideAgent: 'stopped' | 'nothing' | 'refused'
  /** Whether no agent below it works on either. */
  isAllStopped: boolean
}

/**
 * Stops a side agent and every agent below it; stop, `×`, another session and turning the plugin off run it, and a question that
 * arrives after its stop. The turn of the side agent then ends with `aborted`. A toast says what works on.
 *
 * @param $ - The engine interface.
 * @param agentId - The side agent.
 * @returns What became of the side agent, which its chat goes by, and whether all below it is stopped too.
 * @example
 * await stopSideAgent($, 'agent-1') // => { sideAgent: 'stopped', isAllStopped: true }
 */
export async function stopSideAgent($: EngineInterface, agentId: string): Promise<Stopped> {
  const stop = stopWithAllBelow($, agentId)
  const all = Promise.allSettled([stops.get(agentId), stop])
  stops.set(agentId, all)
  void all.then(() => {
    if (stops.get(agentId) === all) stops.delete(agentId)
  })
  return await stop
}

/** Does what {@link stopSideAgent} says. */
async function stopWithAllBelow($: EngineInterface, agentId: string): Promise<Stopped> {
  const delivery = deliveries.get(agentId)
  if (delivery !== undefined && !(await hasArrived($, delivery))) delivery.isStopped = true
  const error = await stopAgent($, agentId)
  // The answer is the same for an agent that has just ended and for a rule of the person that lets nobody stop it
  if (error !== null && isAtWork(await readStartedTasks($), agentId)) {
    // The chat goes on, and with it the question on its way
    if (delivery !== undefined) delivery.isStopped = false
    $.ui.toast(`Could not stop the answer: ${visibleText(error)}`)
    return { sideAgent: 'refused', isAllStopped: false }
  }
  const errorBelow = await stopBelow($, agentId)
  if (errorBelow !== null) $.ui.toast(`Could not stop a subagent: ${visibleText(errorBelow)}`)
  return { sideAgent: error === null ? 'stopped' : 'nothing', isAllStopped: errorBelow === null }
}

/** Stops one agent, and gives the error when Claude Code did not. What is below the agent can run on. */
async function stopAgent($: EngineInterface, agentId: string): Promise<string | null> {
  const stopped = await $.tool.call({ tool: 'TaskStop', task_id: agentId }).catch(error => ({ deny: String(error) }))
  return stopped.deny === undefined && stopped.isError !== true ? null : (stopped.deny ?? stopped.text ?? 'Claude Code refused')
}

/** Stops the agents below another one, and gives the error when one of them works on. */
async function stopBelow($: EngineInterface, agentId: string): Promise<string | null> {
  const errors = new Map<string, string | null>()
  for (;;) {
    const left = workBelow(await readStartedTasks($), agentId)
    // One can have been started just before the stop of whoever started it
    const untried = left.filter(id => !errors.has(id))
    if (untried.length === 0) return left.map(id => errors.get(id)).find(error => typeof error === 'string') ?? null
    await Promise.all(untried.map(async id => errors.set(id, await stopAgent($, id))))
  }
}

/** Waits a second at most until a question has arrived, or cannot. */
async function hasArrived($: EngineInterface, { arrived }: Delivery): Promise<boolean> {
  return await Promise.race([arrived.then(() => true), $.clock.sleep(DELIVERY_MS).then(() => false)])
}
