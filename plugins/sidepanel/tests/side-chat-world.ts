import type { AgentInfo, RenderElement } from 'claude-code'

import type { Chat } from '../types'
import { mountPanel, start, typeCommand, world } from './panelWorld'
import type { Engine, On, World } from './panelWorld'

/** What the tests set up and read of Claude Code's agents beneath the mod. */
export type ChatWorld = World & {
  platform: 'macos' | 'linux'
  /** The project's folder. */
  root: string
  /** The prompt of each agent the mod started; the first is `agent-1`. */
  spawned: string[]
  /** Why no agent starts; `null` when one does. */
  spawnRefusal: string | null
  /** How long an agent takes to start, in milliseconds of the test's clock. */
  spawnMs: number
  /** Each later question the mod sent, as `agent-1: text`. */
  sent: string[]
  /** Why a later question does not reach the agent; `null` when it does. */
  sendRefusal: string | null
  /** How long a later question is on its way to the agent, in milliseconds of the test's clock. */
  sendMs: number
  /** The agents as Claude Code lists them; one that was stopped is taken out. */
  agents: Pick<AgentInfo, 'id' | 'name' | 'parentId' | 'status'>[]
  /** The agents that have ended: `TaskStop` finds nothing to stop then, and says so. */
  ended: string[]
  /** The agents whose `TaskStop` ends with an error, while the others stop. */
  unstoppable: string[]
  /** Why `TaskStop` leaves a running agent alone; `null` when it does not. */
  stopRefusal: string | null
  /** The agents the mod stopped. Claude Code can let what is below one run on. */
  stopped: string[]
  /** What auto mode has to say about the next reports; `null` when it has nothing. */
  reportWarning: string | null
  /** How long a stop takes, in milliseconds of the test's clock. */
  stopMs: number
  /** Whether a stop finds an agent that runs. */
  isStoppable: boolean
  /** What Haiku answers; `null` for a request that fails. */
  title: string | null
  /** How long Haiku takes, in milliseconds of the test's clock. */
  titleMs: number
  /** The records of the side agents, in the form of the Messages API. */
  records: Map<string, RecordedMessage[]>
  /** How long Claude Code takes to read one, in milliseconds of the test's clock. */
  readMs: number
  /** The key in `$.state` whose next write takes 10 milliseconds of the test's clock, so that a later one overtakes it. */
  slowWrite: 'chats' | 'live' | null
  copied: string[]
  /** What the toasts said. */
  toasts: string[]
  chats: () => Record<string, Chat>
  /**
   * The person types `/clear` or `/resume`, and another conversation takes the place of this one: the old session ends, and
   * Claude Code empties `$.state`.
   */
  swap: (reason: 'clear' | 'resume', next: string) => Promise<void>
}

/** One message of an agent's record. */
export type RecordedMessage = { role: 'user' | 'assistant'; content: Record<string, unknown>[] }

/** What the next response of the model holds, and what runs after each piece of it; {@link stream} sets both. */
let response: { pieces: string[]; afterPiece: () => Promise<void> } = { pieces: [], afterPiece: async () => {} }

/**
 * Stands for the engine beneath the mod, its agents included. Each test of the side chat calls it first.
 *
 * @param $ - The engine, for the events an agent raises.
 * @param on - The test's own hooks, which sit beneath the mod.
 * @param kept - What the store holds from earlier sessions.
 */
export function chatWorld($: Engine, on: On, kept: Record<string, unknown> = {}): ChatWorld {
  /** The keys that were emptied and not written since. */
  const emptied = new Set<string>()
  // Ahead of the one in `world`, which passes nothing on
  on('session.load', { id: /./ }, (_, e, next) => {
    for (const key of made.state.keys()) emptied.add(key)
    made.state.clear()
    return next(e)
  })
  const made: ChatWorld = Object.assign(world(on, kept), {
    platform: 'macos' as const,
    root: '/work/app',
    spawned: [],
    spawnRefusal: null,
    spawnMs: 0,
    sent: [],
    sendRefusal: null,
    ended: [],
    unstoppable: [],
    stopRefusal: null,
    sendMs: 0,
    agents: [],
    stopped: [],
    reportWarning: null,
    stopMs: 0,
    isStoppable: true,
    title: 'Short title',
    titleMs: 0,
    records: new Map(),
    readMs: 0,
    slowWrite: null,
    copied: [],
    toasts: [],
    chats: () => (made.state.get('chats') ?? {}) as Record<string, Chat>,
    swap: async (reason: 'clear' | 'resume', next: string) => {
      await $.session.end({ reason, sessionId: made.session.id, resume: {} } as never)
      made.session.next = next
      // Claude Code names no session at `/clear`; the mod goes by the id afterwards, so the test names it always
      await $.session.load({ id: next })
    },
  })
  on('state.get', { plugin: 'sidepanel' }, async (_, e, next) => {
    const held = await next(e)
    // The version stays the kit's, which goes by it at the next write
    return emptied.has(e.key) ? ({ value: { ...held.value, value: undefined } } as never) : held
  })
  on('state.set', { plugin: 'sidepanel' }, async (_, e, next) => {
    emptied.delete(e.key)
    if (e.key === made.slowWrite) {
      made.slowWrite = null
      await made.clock.sleep(10)
    }
    return next(e)
  })
  on('state.get', { plugin: 'engine' } as never, (() => ({ value: { value: 'bypassPermissions', version: 1 } })) as never)
  on('session.info' as never, (() => ({ value: { platform: made.platform } })) as never)
  on('session.root' as never, (() => ({ value: made.root })) as never)
  on('session.model' as never, (() => ({ value: 'claude-opus-5-6' })) as never)
  on('agent.spawn', (async (_: unknown, e: { prompt: string; resume?: { agentId: string }; parentAgentId?: string }) => {
    // Something an agent left running has ended and wakes it
    if (e.resume !== undefined) return { model: 'claude-opus-5-6' }
    if (e.parentAgentId !== undefined) return { model: 'claude-opus-5-6', agentId: `child-of-${e.parentAgentId}` }
    made.spawned.push(e.prompt)
    const agentId = `agent-${made.spawned.length}`
    if (made.spawnMs > 0) await made.clock.sleep(made.spawnMs)
    if (made.spawnRefusal !== null) return { deny: made.spawnRefusal }
    // As in Claude Code the first turn begins before the call is answered. The kit keeps the id to itself, so only the turn tells it
    await beginTurn($, { agentId, text: e.prompt })
    return { model: 'claude-opus-5-6' }
  }) as never)
  on('session.send', async (_, e) => {
    if (made.sendMs > 0) await made.clock.sleep(made.sendMs)
    if (made.sendRefusal !== null) return { isDelivered: false, reason: made.sendRefusal }
    made.sent.push(`${e.to}: ${e.text}`)
    return { isDelivered: true }
  })
  on('agent.list' as never, (() => ({ value: made.agents })) as never)
  on('tool.call', { tool: 'TaskStop' } as never, (async (_: unknown, e: { task_id: string }) => {
    if (made.ended.includes(e.task_id)) return { result: '', text: `Task ${e.task_id} is not running (status: failed)`, isError: true }
    if (made.unstoppable.includes(e.task_id)) return { result: '', text: `Task ${e.task_id} cannot be stopped`, isError: true }
    if (made.stopRefusal !== null) return { deny: made.stopRefusal }
    made.stopped.push(e.task_id)
    made.agents = made.agents.filter(({ id }) => id !== e.task_id)
    if (made.stopMs > 0) await made.clock.sleep(made.stopMs)
    return made.isStoppable ? { result: {}, text: 'stopped' } : { result: '', text: `Task ${e.task_id} is not running (status: completed)`, isError: true }
  }) as never)
  on('model.complete', (async () => {
    if (made.titleMs > 0) await made.clock.sleep(made.titleMs)
    const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
    return { value: made.title === null ? { isAnswered: false, reason: 'api-error', usage } : { isAnswered: true, text: made.title, usage } }
  }) as never)
  on('session.messages', (async (_: unknown, e: { agentId: string }) => {
    if (made.readMs > 0) await made.clock.sleep(made.readMs)
    return { value: made.records.get(e.agentId) ?? { deny: `no agent ${e.agentId}` } }
  }) as never)
  // `$.ui.scroll` has no answer here: the kit lays nothing out, and refuses it whatever a test says
  on('ui.copy', (_, e) => {
    made.copied.push(e.text)
    return { value: { isCopied: true } }
  })
  on('ui.toast', ((_: unknown, e: { text: string }) => {
    made.toasts.push(e.text)
    return { value: undefined }
  }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    for (const [ref, text] of response.pieces.entries()) {
      yield { kind: 'text', index: 0, text, ref } as never
      await response.afterPiece()
    }
    return { turnId: e.turnId, index: e.index, answer: response.pieces.join(''), toolUses: [], stopReason: 'end_turn', usage: null }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('agent.report', (_, e) => (made.reportWarning === null ? { text: e.text } : { text: e.text, review: 'flagged', warning: made.reportWarning }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('classic.StopFailure', () => ({}))
  on('session.compact', (_, e) => (e.instructions === 'refuse' ? { skip: 'a hook refused it' } : { messages: [{ role: 'user', text: 'the summary', toolUses: [] }] }))
  on('prompt.attachment', (_, e) => ({ text: e.text }))
  return made
}

/** The panel as it is mounted on a terminal. */
export type Mounted = Awaited<ReturnType<typeof mountPanel>>

/**
 * Starts a session, opens the panel and picks `Side chat` on its page.
 *
 * @returns The mounted panel, with the chat in `tab-1`.
 */
export async function openChat($: Engine, size?: Parameters<typeof mountPanel>[1]): Promise<Mounted> {
  await start($)
  await typeCommand($)
  const panel = await mountPanel($, size)
  await panel.press({ key: 'open-side-chat' })
  return panel
}

/** The field of the chat that shows. */
export async function fieldOf(panel: Mounted) {
  const field = await panel.find({ type: 'Input' })
  return { key: field?.key ?? '', text: field?.props.value }
}

/** Types into the field without sending; `text` is all that stands there then. */
export const typeText = async (panel: Mounted, text: string) => panel.input({ key: (await fieldOf(panel)).key, text, kind: 'change' })

/** Types a question into the field and presses Enter. */
export async function ask(panel: Mounted, text: string) {
  await typeText(panel, text)
  await panel.input({ key: (await fieldOf(panel)).key, text })
}

/** An element, or a string among the children of one. */
type Node = RenderElement | string

const childrenOf = (node: Node) => (typeof node === 'string' ? [] : ((node as { children?: Node[] }).children ?? []))
const propsOf = (node: Node) => (typeof node === 'string' ? {} : ((node as { props?: Record<string, unknown> }).props ?? {}))
const typeOf = (node: Node) => (typeof node === 'string' ? 'string' : (node as { type?: string }).type)

/** The texts a part of the drawing shows, one for each Text, Button and Markdown. */
function textsIn(node: Node): string[] {
  if (typeof node === 'string') return [node]
  if (typeOf(node) === 'Markdown') return [String(propsOf(node).text)]
  const inner = childrenOf(node).flatMap(textsIn)
  return typeOf(node) === 'Text' || typeOf(node) === 'Button' ? [inner.join('') || String(propsOf(node).label ?? '')] : inner
}

/** The part of a drawing that scrolls. */
const scrollingIn = (node: Node): Node | undefined =>
  propsOf(node).overflowY === 'scroll' ? node : childrenOf(node).reduce<Node | undefined>((found, child) => found ?? scrollingIn(child), undefined)

/**
 * Reads what the chat shows, in order, without the field under it. The time of day is left out, as it depends on the computer.
 *
 * @example
 * await chatOf(panel) // => ['Why Tauri?', 'Worked for 8s', 'It is small.', 'Copy']
 */
export async function chatOf(panel: Mounted): Promise<string[]> {
  const chat = scrollingIn(await panel.drawn())
  return (chat === undefined ? [] : textsIn(chat)).filter(text => text.trim() !== '' && !/^\d+:\d\d [AP]M$/.test(text))
}

/** What a turn of a side agent is made of. */
type Turn = { agentId?: string; text?: string; turnId?: string }

/** A side agent begins a turn, for a later question unless `text` says something else. */
export const beginTurn = ($: Engine, { agentId = 'agent-1', text = 'The coordinator sent a message while you were working:', turnId = 't1' }: Turn = {}) => $.turn.start({ agentId, text, turnId })

/**
 * The model answers one request of a side agent.
 *
 * @param pieces - The text as it arrives.
 * @param afterPiece - Runs after each piece, while the response is still open.
 */
export async function stream($: Engine, pieces: string[], { agentId = 'agent-1', turnId = 't1' }: Turn = {}, afterPiece = async () => {}) {
  response = { pieces, afterPiece }
  for await (const _ of $.turn.step({ turnId, index: 0, model: 'claude-opus-5-6', effort: 'high', messageCount: 3, agentId })) {
    // Read to its end, as Claude Code does
  }
}

/** Claude Code compacts a side agent's conversation: between two turns, or between two requests of one. */
export const compact = ($: Engine, { trigger = 'auto', isRefused = false }: { trigger?: 'auto' | 'precompute'; isRefused?: boolean } = {}) =>
  $.session.compact({ trigger, agentId: 'agent-1', messages: [{ role: 'user', text: 'what came before', toolUses: [] }], ...(isRefused ? { instructions: 'refuse' } : {}) } as never)

/** A turn of a side agent ends. */
export async function endTurn($: Engine, reason: 'answer' | 'aborted' | 'error' | 'refusal' = 'answer', { agentId = 'agent-1', turnId = 't1' }: Turn = {}) {
  const refusal = reason === 'refusal' ? { refusal: { category: 'x', explanation: 'I cannot help with that.' } } : {}
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: reason === 'aborted', turnId, agentId, reason, ...refusal } as never)
}

/** A side agent writes an answer to the question it has, and its turn ends. */
export async function answer($: Engine, text: string, turn: Turn = {}) {
  await stream($, [text], turn)
  await endTurn($, 'answer', turn)
}

/** Claude Code names the reason of a failed request. */
export const nameFailure = ($: Engine, reason: string, agentId = 'agent-1') =>
  $.classic.StopFailure({ agent_id: agentId, agent_type: 'fork', error: 'unknown', last_assistant_message: reason } as never)

/** Claude Code is about to give the main chat the notice that something has ended; after a restart one notice can name several. */
export const submitNotice = ($: Engine, taskIds: string[], status = 'completed') =>
  $.prompt.submit({
    text: `<task-notification>\n${taskIds.map(id => `<task-id>${id}</task-id>\n`).join('')}<status>${status}</status>\n</task-notification>`,
    wait: false,
    origin: { kind: 'task-notification' },
  } as never)

/** Claude Code is about to give the report of an agent to whoever started it. */
export const report = ($: Engine, agentId: string, more: { status?: 'completed' | 'failed' | 'stopped'; parentAgentId?: string; copiedTo?: string[]; subagentType?: string; text?: string } = {}) =>
  $.agent.report({ agentId, subagentType: 'fork', provider: { plugin: 'engine', tier: 'core' }, status: 'completed', text: 'the report', ...more } as never)
