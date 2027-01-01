import type { On } from 'claude-code'

import { scheduleReading } from './reading'

/** Tools that change no file. Any other one may, tools of MCP servers included. */
const READ_ONLY_TOOLS = new Set(['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch'])

/**
 * Adds the hooks that tell Changes to read Git again: a tool call that may have written, the end of a turn, and a move to
 * another folder. None of them waits for the reading.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 */
export function registerGit(on: On): void {
  on('tool.call', async ($, e, next) => {
    try {
      return await next(e)
    } finally {
      // A call that failed can have written before it did
      if (!READ_ONLY_TOOLS.has(e.tool)) scheduleReading($)
    }
  })

  on('turn.complete', async ($, e, next) => {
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
