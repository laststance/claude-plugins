import type { WorkerState } from '../types'

/** The part of an ACP permission request that the policy reads. */
export type PermissionCall = {
  name?: string
  kind?: string
  title?: string
  rawInput?: Record<string, unknown>
  /** The files it touches. */
  locations?: readonly { path?: string }[]
}

/** A program that gives a worker more tools, as ACP takes it. */
export type McpServer = { name: string; command: string; args: string[]; env: { name: string; value: string }[] }

/** The worktree one `write` worker works in. */
export type Worktree = {
  path: string
  branch: string
  /** Paths in it that are symbolic links; a change through one could land outside. */
  links: string[]
}

/** What one worker may do beyond reading. */
export type Rights = {
  /** The worktree it may change; absent for a worker that only reads. */
  worktree?: Worktree
  /** Everything Claude wrote to a `browser` worker: it may open the addresses in it. Absent without a browser. */
  browserBrief?: string
}

/** One finished turn of a worker, or its failure, on the way to Claude. */
export type Report = {
  worker: string
  model: string
  state: WorkerState
  turn: number
  seconds: number
  tokens: number
  text: string
  /** The actions the policy refused in this turn. */
  refused: string[]
  /** What a `write` worker has changed so far. */
  worktree?: { path: string; branch: string; changed: string[] }
  error?: string
  /** When it was put on hold, in `$.clock.now()` milliseconds. */
  heldSince: number
}

/** One Gemini limit, as `agy usage` prints it. */
export type Limit = {
  window: string
  /** Whole percent left; 0 only when nothing is left. */
  left: number
  resetsAt: string
}
