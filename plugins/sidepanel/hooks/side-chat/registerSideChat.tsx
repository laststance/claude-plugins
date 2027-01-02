import type { AgentReportInput, EngineInterface, On } from 'claude-code'

import type { Chat } from '../../types'
import { PANE_ID } from '../panel/constants'
import { applyChatEvent } from './applyChatEvent'
import { EMPTY_CHAT, addSideTasks, getChats, getLive, getSideTasks, isAnswering, setRunsOn, tabOf } from './chatState'
import { AGENT_DESCRIPTION } from './constants'
import { duration } from './duration'
import { passToSideAgent } from './passToSideAgent'
import { promptFor } from './promptFor'
import { fieldsOf } from './readKeptChats'
import { noteScroll } from './readingPlace'
import { relayStep } from './relayStep'
import { hasEnded } from './startedTasks'
import { isForStoppedQuestion } from './stopSideAgent'
import { summarizeTool } from './summarizeTool'
import { callWithoutFileChanges, registerWithoutFileChanges } from './withoutFileChanges'

/** What `agent.report` logs for a report that stays in the panel. */
const CONSUMED = 'shown in the side panel'

/** How something ended that has nothing to say; nobody is woken for it. */
const STOPPED = ['stopped', 'killed']

/** The tools that name what they started by a `taskId`. In the results of `TaskUpdate` and others that is an entry of the task list. */
const NAMES_BY_TASK_ID = ['Agent', 'Monitor', 'Workflow']

/**
 * Adds the hooks Side chat needs beside its drawing; `register` calls it once at load.
 *
 * Three kinds: those that bring a side agent's answer into its chat, those that keep side chats out of the main chat, and the
 * one that keeps them from changing files. The matchers leave the main chat's own events out, so that nothing of it waits for a
 * side chat.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 */
export function registerSideChat(on: On): void {
  registerWithoutFileChanges(on)

  on('turn.start', { agentId: /./ }, async ($, e, next) => {
    const chats = await getChats($)
    const agentId = e.agentId ?? ''
    // The first turn starts before `$.agent.spawn` has told the id, so the prompt says whose it is
    const tabId = tabOf(chats, agentId) ?? Object.keys(chats).find(id => isStartOf(chats[id] ?? EMPTY_CHAT, e.text))
    if (tabId === undefined) {
      await noteSkillAgent($, agentId)
      return next(e)
    }
    await addSideTasks($, [agentId])
    // The chat has said `Stopped` under this question, and the turn ends as soon as it can be stopped
    if (isForStoppedQuestion(agentId, e.text)) return next(e)
    await applyChatEvent($, tabId, { kind: 'started', agentId })
    await applyChatEvent($, tabId, { kind: 'turn began', at: await $.clock.now() })
    return next(e)
  })

  // The model and effort under the field; the first request of a turn is enough, and no other chunk of the main chat comes here
  on('turn.step', { index: 0 }, async function* ($, e, next) {
    const isShown = e.agentId === undefined || tabOf(await getChats($), e.agentId) !== undefined
    if (isShown) void setRunsOn($, { model: e.model, effort: e.effort === undefined ? null : String(e.effort) })
    return yield* next(e)
  })

  on('turn.step', { agentId: /./ }, async function* ($, e, next) {
    const tabId = tabOf(await getChats($), e.agentId ?? '')
    return yield* tabId === undefined ? next(e) : relayStep($, tabId, next(e))
  })

  on('tool.call', { agentId: /./ }, async ($, e, next) => {
    const { tool, tool_use_id: id, agentId = '', ...input } = e
    if (!(await getSideTasks($)).includes(agentId)) return next(e)
    const tabId = tabOf(await getChats($), agentId)
    // A subagent's calls are no steps of the chat
    if (tabId !== undefined) await applyChatEvent($, tabId, { kind: 'step began', step: { id, tool, summary: summarizeTool(input) } })
    const called = await callWithoutFileChanges($, e, next)
    const started = startedBy(tool, called.result)
    if (started.length > 0) await addSideTasks($, started, agentId)
    if (tabId !== undefined) await applyChatEvent($, tabId, { kind: 'step ended', id })
    return called
  })

  on('classic.StopFailure', { agent_id: /./ }, async ($, e, next) => {
    const tabId = tabOf(await getChats($), e.agent_id ?? '')
    if (tabId !== undefined) {
      const answer = (await getLive($))[tabId]?.text ?? ''
      await applyChatEvent($, tabId, { kind: 'failed', reason: e.last_assistant_message ?? e.error, answer, at: await $.clock.now() })
    }
    return next(e)
  })

  on('turn.complete', { agentId: /./ }, async ($, e, next) => {
    const tabId = tabOf(await getChats($), e.agentId ?? '')
    if (tabId !== undefined) {
      const answer = (await getLive($))[tabId]?.text ?? ''
      const explanation = e.reason === 'refusal' ? e.refusal.explanation : null
      await applyChatEvent($, tabId, { kind: 'ended', reason: e.reason, explanation, answer, at: await $.clock.now() })
    }
    return next(e)
  })

  on('session.compact', { agentId: /./ }, async ($, e, next) => {
    const tabId = tabOf(await getChats($), e.agentId ?? '')
    const isAnswerBegun = tabId !== undefined && (await getLive($))[tabId] !== undefined
    const compacted = await next(e)
    // `precompute` prepares a later compaction and changes nothing yet
    if (tabId !== undefined && e.trigger !== 'precompute' && compacted.skip === undefined) await applyChatEvent($, tabId, { kind: 'compacted', isAnswerBegun })
    return compacted
  })

  on('ui.scroll', { component: 'Pane', requestId: PANE_ID }, async ($, e, next) => {
    const scrolled = await next(e)
    if (e.origin.kind === 'person' && scrolled.deny === undefined) await noteScroll($, e)
    return scrolled
  })

  on('agent.report', async ($, e, next) => {
    if (!(await getSideTasks($)).includes(e.agentId)) return next(e)
    if (e.parentAgentId === undefined) return { consumed: CONSUMED }
    // Consumed, it would not reach those that get a copy either. What the main chat gets then comes as a prompt, below
    if (!hasEnded(await $.agent.list(), e.parentAgentId) || e.copiedTo !== undefined) return next(e)
    // Claude Code would give it to the main chat. One that was stopped has nothing to say
    const reported = STOPPED.includes(e.status) ? { consumed: CONSUMED } : await next(e)
    if (reported.consumed === undefined) passToSideAgent($, e.agentId, noticeOf(e, reported))
    return { consumed: CONSUMED }
  })

  // What Claude Code held until a turn had ended, or whose agent is not there any more, comes as a prompt of the main chat
  on('prompt.submit', { text: /<task-id>/ }, async ($, e, next) => {
    const { ids, status } = readNotice(e.text)
    const [first] = ids
    const sideTasks = await getSideTasks($)
    // After a restart one notice names all that was cut off, and the main chat has to hear of its own
    if (e.origin.kind !== 'task-notification' || first === undefined || !ids.every(id => sideTasks.includes(id))) return next(e)
    if (!STOPPED.includes(status)) passToSideAgent($, first, e.text)
    return { drop: 'it belongs to a side chat' }
  })

  on('agent.spawn', { parentAgentId: /./ }, async ($, e, next) => {
    const spawned = await next(e)
    // The call that started it can wait for its end, and a workflow never names its agents; what it starts itself is noted from here on
    if (spawned.agentId !== undefined && (await getSideTasks($)).includes(e.parentAgentId ?? '')) await addSideTasks($, [spawned.agentId], e.parentAgentId)
    return spawned
  })

  on('agent.spawn', { fork: true }, async ($, e, next) => {
    // Something a closed chat left running has ended and would wake its side agent, with nobody to read the answer
    const wakes = e.resume?.agentId
    if (wakes === undefined || !(await getSideTasks($)).includes(wakes) || tabOf(await getChats($), wakes) !== undefined) return next(e)
    return { deny: 'This side chat was closed.' }
  })

  on('ui.render', { component: 'AgentRow' }, async ($, e, next) => {
    const { id, parentId = '', spawnedBy, description } = e.props
    const sideTasks = await getSideTasks($)
    // `spawnedBy` is not there yet at the first row, and no more after a restart of Claude Code
    const isSide = spawnedBy === 'sidepanel' || sideTasks.includes(id) || sideTasks.includes(parentId)
    const isStarting = !isSide && description === AGENT_DESCRIPTION && Object.values(await getChats($)).some(isWaitingForAgent)
    return next(isSide || isStarting ? { ...e, props: { ...e.props, isHidden: true } } : e)
  })

  on('ui.render', { component: 'TurnDuration', surface: 'terminal' }, async ($, e, next) => {
    const { word, durationMs, waitingFor } = e.props
    if (waitingFor === undefined || waitingFor.workflows > 0) return next(e)
    const sideTasks = await getSideTasks($)
    if (!waitingFor.agents.every(agent => sideTasks.includes(agent.id))) return next(e)
    // Claude Code would say `Waiting for 1 background agent to finish` under an answer that waits for nothing
    const { Text } = $.ui.resolve(e)
    return (
      <Text dimColor>
        ✻ {word} for {duration(durationMs)}
      </Text>
    )
  })

  on('classic.Stop', async ($, e, next) => {
    if (e.background_tasks === undefined || e.background_tasks.length === 0) return next(e)
    const sideTasks = await getSideTasks($)
    // Other mods and the person's own hooks would think the main chat waits for work
    return next({ ...e, background_tasks: e.background_tasks.filter(task => !sideTasks.includes(task.id)) })
  })

  on('prompt.attachment', { type: 'task_status' }, async ($, e, next) => {
    // After a compaction the main chat is told of everything that runs, and how to write to it; a side agent needs to know of its own
    return e.agentId === undefined && (await getSideTasks($)).some(id => e.text.includes(id)) ? { text: null } : next(e)
  })
}

/** Whether the agent of a chat is on its way. */
const isWaitingForAgent = (chat: Chat) => chat.agentId === null && isAnswering(chat)

/** Whether an agent that begins with this text is the one a chat waits for. */
const isStartOf = (chat: Chat, text: string) => isWaitingForAgent(chat) && text === promptFor(chat.turns.at(-1)?.question ?? '')

/** Writes the report of a subagent as Claude Code writes the notices it gives to an agent; a warning from auto mode stands above it. */
const noticeOf = ({ agentId, status }: AgentReportInput, { text, warning }: { text: string; warning?: string }) =>
  `<task-notification>\n<task-id>${agentId}</task-id>\n<status>${status}</status>\n<result>${warning === undefined ? '' : `${warning}\n\n`}${text}</result>\n</task-notification>`

/** Reads the head of a notice. What an agent reported stands below, and can look the same. */
function readNotice(notice: string): { ids: string[]; status: string } {
  const head = /(?:<task-id>[^<]+<\/task-id>\s*)+/.exec(notice)?.[0] ?? ''
  return { ids: Array.from(head.matchAll(/<task-id>([^<]+)/g), ([, id = '']) => id), status: /<status>([^<]+)/.exec(notice)?.[1] ?? '' }
}

/** Notes the agent a skill runs as, when a side agent or something below it uses the skill: no `agent.spawn` tells of it. */
async function noteSkillAgent($: EngineInterface, agentId: string): Promise<void> {
  const sideTasks = await getSideTasks($)
  if (sideTasks.length === 0 || sideTasks.includes(agentId)) return
  const parentId = (await $.agent.list()).find(({ id }) => id === agentId)?.parentId
  if (parentId !== undefined && sideTasks.includes(parentId)) await addSideTasks($, [agentId], parentId)
}

/** The ids of what a tool call left running: an agent, a command in the background, a monitor, a workflow, a subscription. */
function startedBy(tool: string, result: unknown): string[] {
  const { agentId, backgroundTaskId, taskId, subscription } = fieldsOf(result)
  return [agentId, backgroundTaskId, NAMES_BY_TASK_ID.includes(tool) ? taskId : undefined, fieldsOf(subscription).taskId].filter(id => typeof id === 'string')
}
