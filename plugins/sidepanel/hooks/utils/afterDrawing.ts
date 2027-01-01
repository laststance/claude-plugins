import type { EngineInterface } from 'claude-code'

/** How long to wait before a refused write is tried again; about one frame. */
const RETRY_MS = 16

/** How often a refused write is tried again. A drawing that takes longer than this, about 5 seconds, is not coming back. */
const MAX_RETRIES = 300

/** What Claude Code says when it refuses a write because of a drawing. */
const REFUSED = 'while ui.render is being dispatched'

/**
 * Runs something that writes to `$.state` after the drawing that asks for it. A drawing may not write, and Claude Code also
 * refuses a timer's write while the drawing that set the timer is still on its way, which on a busy machine takes longer
 * than the timer. So a refused write is tried again.
 *
 * @param $ - The engine interface of the drawing.
 * @param write - What to run. It can run more than once, so it changes nothing outside `$.state` before its write is through.
 * @param retries - How often it was refused already.
 * @example
 * afterDrawing($, () => changeWhole($, toOpen))
 */
export function afterDrawing($: EngineInterface, write: () => Promise<unknown>, retries = 0): void {
  void $.clock.after(retries === 0 ? 0 : RETRY_MS, async () => {
    try {
      await write()
    } catch (error) {
      if (retries === MAX_RETRIES || !String(error).includes(REFUSED)) throw error
      afterDrawing($, write, retries + 1)
    }
  })
}
