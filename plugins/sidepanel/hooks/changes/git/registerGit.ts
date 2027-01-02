import type { EngineInterface, On } from 'claude-code'

import { getView } from '../viewState'
import { scheduleReading } from './reading'
import { endTurn, holdForStart, noteWritten, restartTurn, startTurn } from './turnRecord'

/** Tools that change no file. Any other one may, tools of MCP servers included. The panel itself calls `TaskStop`. */
const READ_ONLY_TOOLS = new Set(['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'TaskStop'])

/** The tools that take the session to other files in the middle of a turn. */
const WORKTREE_TOOLS = new Set(['EnterWorktree', 'ExitWorktree'])

/** The prompt that starts the next turn, when it came from Claude Code because a background task ended. */
let notice: string | null = null

/**
 * Adds the hooks that tell Changes to read Git again: a tool call that may have written, the end of a turn, and a move to
 * another folder. None of them waits for the reading.
 *
 * They also record the files at both ends of each turn of the main chat, for Last turn, and do so while Changes is closed too.
 * Only a tool call that may write waits for that.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 */
export function registerGit(on: On): void {
  on('prompt.submit', async ($, e, next) => {
    // A prompt with the id of a turn enters that one and starts none
    if (e.turnId === undefined) notice = e.origin.kind === 'task-notification' ? e.text : null
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      void readAfter($, startTurn($, e.turnId, notice))
      notice = null
    }
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    if (READ_ONLY_TOOLS.has(e.tool)) return next(e)
    await holdForStart($, e.tool_use_id)
    const findRoot = async () => await $.session.root().catch(() => null)
    const root = await findRoot()
    try {
      return await next(e)
    } finally {
      // A call that failed can have written before it did
      noteWritten()
      scheduleReading($)
      // Any other call can have run while one of these two moved the session
      if (WORKTREE_TOOLS.has(e.tool) && (await findRoot()) !== root) void readAfter($, restartTurn($))
    }
  })

  on('turn.complete', async ($, e, next) => {
    // The end of a subagent is not the end of the turn
    if (e.agentId === undefined) void readAfter($, endTurn($, e.turnId))
    const completed = await next(e)
    scheduleReading($)
    return completed
  })

  // A move by the worktree tools is a tool call. For `/cd` Claude Code raises no event of its own, `CwdChanged` neither
  on('command.run', { command: 'cd' }, async ($, e, next) => {
    const moved = await next(e)
    scheduleReading($)
    return moved
  })
}

/** Reads Last turn again once a record is there, or could not be had: a new turn empties it, and the end of one can come late. */
async function readAfter($: EngineInterface, recorded: Promise<void>): Promise<void> {
  // Without a record there is a reason to show, and a failure of anything else shows there too
  await recorded.catch(() => undefined)
  // All reads of one dispatch give the state of one moment, and another entry can have been picked since
  void $.clock.after(0, async () => {
    if ((await getView($)).scope === 'last-turn') scheduleReading($)
  })
}
