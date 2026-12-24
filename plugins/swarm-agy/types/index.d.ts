/** Where a worker stands. `failed` is the only state it does not leave. */
export type WorkerState = 'starting' | 'running' | 'idle' | 'waiting' | 'failed'

/** What a worker row shows of one worker. */
export type WorkerView = {
  name: string
  model: string
  state: WorkerState
  /** What it does now, its question, or why it failed. */
  detail: string
  /** When its current turn began, in `$.clock.now()` milliseconds. */
  startedAt: number
  /** How long its last finished turn took. */
  seconds: number
  /** Input and output tokens of all its turns, without cached input. */
  tokens: number
}

/** Everything the rows under the prompt draw. */
export type SwarmView = {
  /** Whether `/swarm-agy` ran in this conversation, so its tools are registered. */
  isOn: boolean
  workers: WorkerView[]
  /** Reports that wait for `/swarm-agy`, because the person stopped Claude. */
  heldCount: number
  /** The Gemini limit with the least left, once `agy usage` has answered. */
  quota?: { window: string; left: number }
  /** The clock the running times are counted against. */
  now: number
}

/** One worker as Claude asks for it in a `spawn` call. */
export type WorkerRequest = {
  name: string
  prompt: string
  model?: string
  level?: string
  access?: 'read' | 'write'
  /** `HEAD`: a `write` worker may miss the session's uncommitted changes. */
  base?: string
  browser?: boolean
}

declare module 'claude-code' {
  interface McpToolInputs {
    'mcp__swarm-agy__spawn': { workers: WorkerRequest[] }
    'mcp__swarm-agy__send': { to: string; text: string }
    'mcp__swarm-agy__stop': { to: string }
  }

  interface PluginState {
    'swarm-agy': {
      /** The workers as the rows draw them. It survives a reload of the mod, the workers do not. */
      view: SwarmView
    }
  }
}
