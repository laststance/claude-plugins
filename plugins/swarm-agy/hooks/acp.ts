/** The part of an ACP permission request that the policy reads. */
export type PermissionCall = {
  name?: string
  kind?: string
  title?: string
  rawInput?: Record<string, unknown>
  /** The files it touches. */
  locations?: { path?: string }[]
}

/** A program that gives a worker more tools, as ACP takes it. */
export type McpServer = { name: string; command: string; args: string[]; env: { name: string; value: string }[] }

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

type Message = {
  id?: number | string
  method?: string
  params?: any
  result?: any
  error?: { code?: number; message?: string }
}

/**
 * Speaks the Agent Client Protocol to one `agy acp` child, so that nothing else in the mod knows a JSON-RPC id.
 *
 * It holds no process: the owner passes what the child printed to `receive` and writes what `write` gets. The mod makes
 * one client for each child it opens.
 *
 * @param owner - Writes to the child, and hears what its workers do.
 * @returns The calls on the child's workers.
 * @example
 * const client = createAcpClient(owner)
 * const { sessionId } = await client.startWorker('/work/app', { model: 'gemini-4-neon', level: 'low' })
 * await client.prompt(sessionId, 'List the routes.')
 * // => { tokens: 35132 }
 */
export function createAcpClient(owner: AcpOwner) {
  let nextId = 0
  let unread = ''
  let failure: string | undefined
  let greeting: Promise<Message> | undefined
  const waiting = new Map<number | string, (answer: Message) => void>()

  const send = (message: Message) => owner.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)

  const request = (method: string, params: object): Promise<Message> => {
    // The child is gone: nothing would ever answer
    if (failure !== undefined) return Promise.resolve({ error: { message: failure } })
    nextId += 1
    const id = nextId

    return new Promise(resolve => {
      waiting.set(id, resolve)
      send({ id, method, params }).catch(error => {
        waiting.delete(id)
        resolve({ error: { message: String(error?.message ?? error) } })
      })
    })
  }

  const handle = (message: Message) => {
    // An answer to a request of ours
    if (message.method === undefined) {
      if (message.id === undefined) return
      waiting.get(message.id)?.(message)
      waiting.delete(message.id)
      return
    }

    if (message.method === 'session/update') {
      const { sessionId, update } = message.params
      if (update.sessionUpdate === 'agent_message_chunk') owner.onText(sessionId, update.content?.text ?? '')
      if (update.sessionUpdate === 'tool_call') owner.onStep(sessionId, String(update.title ?? update.kind ?? ''))
      return
    }

    if (message.method === 'session/request_permission') {
      const { sessionId, toolCall, options } = message.params
      // Never `allow_always`: the next request of the same kind may be another one
      const kind = owner.isAllowed(sessionId, toolCall ?? {}) ? 'allow_once' : 'reject_once'
      const option = options?.find((each: { kind: string }) => each.kind === kind)
      const outcome = option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' }
      void send({ id: message.id, result: { outcome } }).catch(() => undefined)
      return
    }

    // A request this client does not serve still needs an answer, or the worker waits for ever
    if (message.id !== undefined) {
      void send({ id: message.id, error: { code: -32601, message: 'Method not found' } }).catch(() => undefined)
    }
  }

  return {
    /**
     * Takes what the child printed, in pieces of any size; the read loop calls it.
     *
     * @param text - A piece of stdout: part of a line, or several lines.
     */
    receive(text: string) {
      const lines = (unread + text).split('\n')
      unread = lines.pop() ?? ''
      for (const line of lines) {
        let message: Message
        try {
          message = JSON.parse(line)
        } catch {
          // Not a protocol message (a blank line, a notice)
          continue
        }
        handle(message)
      }
    },

    /**
     * Starts one worker in a folder.
     *
     * @param cwd - The worker's folder, absolute.
     * @param choice - The model and its thinking level, by the names `agy` uses.
     * @param mcpServers - Programs that give this worker more tools.
     * @returns Its session id, or the reason in `agy`'s own words.
     */
    async startWorker(
      cwd: string,
      choice: { model: string; level: string },
      mcpServers: McpServer[] = [],
    ): Promise<{ sessionId: string; error?: undefined } | { error: string }> {
      greeting ??= request('initialize', { protocolVersion: 1, clientCapabilities: {} })
      const greeted = await greeting
      if (greeted.error) return { error: reasonOf(greeted) }

      const made = await request('session/new', { cwd, mcpServers })
      if (made.error) return { error: reasonOf(made) }
      const sessionId: string = made.result.sessionId

      // The model first: it decides which levels there are. `default` is the mode that asks before every risky action
      for (const [configId, value] of [
        ['model', choice.model],
        ['thought_level', choice.level],
        ['mode', 'default'],
      ]) {
        const set = await request('session/set_config_option', { sessionId, configId, value })
        if (set.error) {
          void request('session/close', { sessionId })
          return { error: reasonOf(set) }
        }
      }

      return { sessionId }
    },

    /**
     * Gives a worker one message and waits for the end of its turn.
     *
     * @param sessionId - The worker.
     * @param text - The message.
     * @returns The tokens the turn used, without cached input, or why it failed.
     */
    async prompt(sessionId: string, text: string): Promise<TurnAnswer> {
      const answer = await request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] })
      if (answer.error) return { error: reasonOf(answer) }
      const usage = answer.result?.usage ?? {}
      return { tokens: (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0) }
    },

    /**
     * Ends a worker, in the middle of a turn too.
     *
     * @param sessionId - The worker.
     */
    async closeWorker(sessionId: string) {
      if (failure !== undefined) return
      await send({ method: 'session/cancel', params: { sessionId } }).catch(() => undefined)
      await request('session/close', { sessionId })
    },

    /**
     * Answers everything still open with a reason; the read loop calls it when the child has exited.
     *
     * @param reason - Why no answer will come.
     */
    fail(reason: string) {
      failure = reason
      for (const resolve of waiting.values()) resolve({ error: { message: reason } })
      waiting.clear()
    },
  }
}

/** The reason in an error answer, in `agy`'s own words. */
const reasonOf = (answer: Message) => answer.error?.message ?? 'agy gave no reason'
