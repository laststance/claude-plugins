export type StepStatus = 'pending' | 'in_progress' | 'completed'

/** One line of the task list. */
export type Step = { content: string; status: StepStatus }

/** The task list of one request, as the band above the prompt draws it. */
export type Plan = {
  /** What Claude is about to do, in one sentence; empty when it sent none. */
  intro: string
  steps: Step[]
}

/** What Claude sends to `update_plan`: a whole list, or a move on the one that stands. */
export type PlanUpdate = {
  intro?: string
  items?: Step[]
  advance?: boolean
  /** 1-based step numbers. */
  done?: number[]
  /** A 1-based step number. */
  start?: number
}

declare module 'claude-code' {
  interface McpToolInputs {
    'mcp__task-list__update_plan': PlanUpdate
  }

  interface PluginState {
    'task-list': {
      /** The list on the screen; null when there is none. A resume brings it back, /clear drops it. */
      plan: Plan | null
    }
  }
}
