import { METHOD_NOT_FOUND_CODE, SESSION_NOT_FOUND_CODE } from './constants'
import type { McpServer, PermissionCall } from './types'
import { messageOf } from './utils/messageOf'
import { readMessage, type Message } from './utils/readMessage'
import { reasonOf } from './utils/reasonOf'

/** What a finished `session/prompt` says, or why it did not finish. */
export type TurnAnswer = { tokens: number; error?: undefined } | { error: string }

/** What the client needs from its owner, and what it tells it. */
export type AcpOwner = {
  /** Writes one line to the child's stdin. */
  write: (line: string) => Promise<void>
  /** Decides one permission request; true allows it once. */
  isAllowed: (sessionId: string, call: PermissionCall) => boolean
  /** A piece of the worker's answer. */
  onText: (sessionId: string, text: string) => void
  /** The worker began to use a tool. */
  onStep: (sessionId: string, title: string) => void
}

export type AcpClient = ReturnType<typeof createAcpClient>

/**
 * Speaks the Agent Client Protocol to one `agy acp` child, so that nothing else in the mod knows a JSON-RPC id.
 *
 * It holds no process: the owner passes what the child printed to `receive` and writes what `write` gets. {@link register}
 * makes one client for each child it opens.
 *
 * @param owner - Writes to the child, and hears what its workers do.
 * @returns The calls on the child's workers.
 * @example
 * const client = createAcpClient(owner)
 * const { sessionId } = await client.startWorker('/work/app', { model: 'gemini-4-neon', level: 'low' }, [])
 * await client.prompt(sessionId, 'List the routes.')
 * // => { tokens: 35132 }
 */
export function createAcpClient(owner: AcpOwner) {
  let lastId = 0
  let unreadText = ''
  let failure: string | undefined
  let greeting: Promise<Message> | undefined
  const openRequests = new Map<number | string, (answer: Message) => void>()

  const send = (message: Message) => owner.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)

  /** Sends a request; its promise always settles, with an error answer when the child cannot be reached. */
  const request = (method: string, params: Record<string, unknown>): Promise<Message> => {
    // The child is gone: nothing would ever answer
    if (failure !== undefined) return Promise.resolve({ error: { message: failure } })
    lastId += 1
    const id = lastId

    return new Promise(resolve => {
      openRequests.set(id, resolve)
      send({ id, method, params }).catch(error => {
        openRequests.delete(id)
        resolve({ error: { message: messageOf(error) } })
      })
    })
  }

  /** Answers a request of the child. A lost answer needs no care: the child is gone then, and `fail` tells everybody. */
  const reply = (answer: Message) => {
    send(answer).catch(() => undefined)
  }

  const handle = (message: Message) => {
    const { id, method, params } = message
    // An answer to a request of ours
    if (method === undefined) {
      if (id === undefined) return
      openRequests.get(id)?.(message)
      openRequests.delete(id)
      return
    }

    const sessionId = params?.sessionId
    // What a worker does and says while it works
    if (method === 'session/update' && typeof sessionId === 'string') {
      const update = params?.update ?? {}
      if (update.sessionUpdate === 'agent_message_chunk') owner.onText(sessionId, String(update.content?.text ?? ''))
      if (update.sessionUpdate === 'tool_call') owner.onStep(sessionId, String(update.title ?? update.kind ?? ''))
      return
    }

    // The worker stands still until this is answered
    if (method === 'session/request_permission' && typeof sessionId === 'string' && Array.isArray(params?.options)) {
      // Never `allow_always`: the next request of the same kind may be another one
      const wantedKind = owner.isAllowed(sessionId, params.toolCall ?? {}) ? 'allow_once' : 'reject_once'
      const option = params.options.find((each: { kind?: string } | null) => each?.kind === wantedKind)
      reply({ id, result: { outcome: option === undefined ? { outcome: 'cancelled' } : { outcome: 'selected', optionId: option.optionId } } })
      return
    }

    // A request this client does not serve still needs an answer, or the worker waits for ever
    if (id !== undefined) reply({ id, error: { code: METHOD_NOT_FOUND_CODE, message: 'Method not found' } })
  }

  return {
    /**
     * Takes what the child printed, in pieces of any size; the read loop of {@link register} calls it.
     *
     * @param text - A piece of stdout: part of a line, or several lines.
     * @returns Nothing; the owner hears what the lines say.
     * @example
     * client.receive('{"jsonrpc":"2.0","id":1,') // half a line: kept
     * client.receive('"result":{}}\n') // now request 1 is answered
     */
    receive(text: string) {
      const lines = (unreadText + text).split('\n')
      unreadText = lines.pop() ?? ''
      // Each line is a message of its own
      for (const line of lines) {
        const message = readMessage(line)
        if (message !== undefined) handle(message)
      }
    },

    /**
     * Starts one worker in a folder; {@link register} calls it for each worker of a `spawn` call.
     *
     * @param folder - The worker's folder, absolute.
     * @param choice - The model and its thinking level, by the names `agy` uses.
     * @param mcpServers - Programs that give this worker more tools.
     * @returns Its session id, or the reason in `agy`'s own words.
     * @example
     * await client.startWorker('/work/app', { model: 'gemini-9', level: 'low' }, [])
     * // => { error: 'Unknown model ID: gemini-9' }
     */
    async startWorker(
      folder: string,
      choice: { model: string; level: string },
      mcpServers: readonly McpServer[],
    ): Promise<{ sessionId: string; error?: undefined } | { error: string }> {
      // Once for each child, also when several workers start together
      greeting ??= request('initialize', { protocolVersion: 1, clientCapabilities: {} })
      const greeted = await greeting
      if (greeted.error) return { error: reasonOf(greeted) }

      const made = await request('session/new', { cwd: folder, mcpServers })
      if (made.error) return { error: reasonOf(made) }
      const sessionId = String(made.result?.sessionId)

      const settings = [
        ['model', choice.model],
        ['thought_level', choice.level],
        // The mode that asks before every risky action
        ['mode', 'default'],
      ]
      // One after the other: the model decides which levels there are
      for (const [configId, value] of settings) {
        const set = await request('session/set_config_option', { sessionId, configId, value })
        if (set.error) {
          await request('session/close', { sessionId })
          return { error: reasonOf(set) }
        }
      }

      return { sessionId }
    },

    /**
     * Gives a worker one message and waits for the end of its turn; {@link register} calls it for every message.
     *
     * @param sessionId - The worker.
     * @param text - The message.
     * @returns The tokens the turn used, without cached input, or why it failed.
     * @example
     * await client.prompt(sessionId, 'List the routes.') // => { tokens: 35132 }
     */
    async prompt(sessionId: string, text: string): Promise<TurnAnswer> {
      const answer = await request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] })
      if (answer.error) return { error: reasonOf(answer) }
      const usage = answer.result?.usage ?? {}
      return { tokens: (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0) }
    },

    /**
     * Ends a worker, in the middle of a turn too; {@link register} calls it for a worker that is stopped or has failed.
     *
     * @param sessionId - The worker.
     * @returns `true` when `agy` has confirmed that it is gone, `false` when it has not.
     * @example
     * await client.closeWorker(sessionId) // => true
     */
    async closeWorker(sessionId: string): Promise<boolean> {
      await send({ method: 'session/cancel', params: { sessionId } }).catch(() => undefined)
      const closed = await request('session/close', { sessionId })
      // Unknown to agy: it has ended already
      return closed.error === undefined || closed.error.code === SESSION_NOT_FOUND_CODE
    },

    /**
     * Answers everything still open with a reason; the read loop of {@link register} calls it when the child has ended.
     *
     * @param reason - Why no answer will come.
     * @returns Nothing; every open call returns the reason, and every later one at once.
     * @example
     * client.fail('agy ended (exit code 1)')
     */
    fail(reason: string) {
      failure = reason
      // Every worker waits for its own answer
      for (const resolve of openRequests.values()) resolve({ error: { message: reason } })
      openRequests.clear()
    },
  }
}
