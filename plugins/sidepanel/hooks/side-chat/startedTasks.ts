import type { AgentInfo, AgentStatus, EngineInterface } from 'claude-code'

import { getStarters } from './chatState'

/** How an agent stands that spends tokens now, or will once something it waits for has ended. */
const AT_WORK: readonly AgentStatus[] = ['pending', 'running', 'waiting']

/** How one stands that waits for nothing any more. A teammate that is `idle` is neither at work nor ended. */
const ENDED: readonly AgentStatus[] = ['completed', 'failed', 'killed']

/**
 * The agents that Claude Code lists, and who started what. A minute after its end an agent is not listed any more, and a workflow
 * and its agents never are. So the mod notes itself who started them.
 */
export type StartedTasks = { agents: readonly AgentInfo[]; starters: Readonly<Record<string, string>> }

/**
 * Reads the agents and who started what; whoever stops a side agent or passes a notice on goes by it.
 *
 * @param $ - The engine interface.
 */
export async function readStartedTasks($: EngineInterface): Promise<StartedTasks> {
  return { agents: await $.agent.list(), starters: await getStarters($) }
}

/**
 * Gives the agent that started another one, or a workflow.
 *
 * @param tasks - From {@link readStartedTasks}.
 * @param id - The agent or the workflow.
 * @returns Its id; `undefined` for a side agent, and for what no side chat started.
 */
export const starterOf = ({ agents, starters }: StartedTasks, id: string): string | undefined =>
  agents.find(agent => agent.id === id)?.parentId ?? starters[id]

/**
 * Tells whether an agent has ended, so that Claude Code gives the report of an agent it started to the main chat.
 *
 * @param agents - From `$.agent.list()`.
 * @param agentId - The agent.
 * @returns False also for one that is not listed: the agent of a workflow, or one that ended a while ago.
 */
export const hasEnded = (agents: readonly AgentInfo[], agentId: string): boolean => agents.some(({ id, status }) => id === agentId && ENDED.includes(status))

/**
 * Tells whether an agent is at work. Only then can it be stopped.
 *
 * @param tasks - From {@link readStartedTasks}.
 * @param agentId - The agent.
 * @returns False also for one that is not listed.
 */
export const isAtWork = ({ agents }: StartedTasks, agentId: string): boolean =>
  agents.some(({ id, status }) => id === agentId && AT_WORK.includes(status))

/**
 * Finds the agents at work below another one, at any depth: one that has ended can have left another running.
 *
 * @param tasks - From {@link readStartedTasks}.
 * @param agentId - The other one.
 * @returns Their ids.
 * @example
 * workBelow({ agents: [{ id: 'agent-child', parentId: 'agent-1', status: 'running' }], starters: {} }, 'agent-1')
 * // => ['agent-child']
 */
export function workBelow(tasks: StartedTasks, agentId: string): string[] {
  const isBelow = (id: string): boolean => {
    const starter = starterOf(tasks, id)
    return starter !== undefined && (starter === agentId || isBelow(starter))
  }
  return tasks.agents.map(({ id }) => id).filter(id => isAtWork(tasks, id) && isBelow(id))
}
