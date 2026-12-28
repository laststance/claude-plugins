import type { EngineInterface } from 'claude-code'

import { toOneLine } from './toOneLine'

/**
 * Answers `/swarm-agy` with transcript lines that Claude never reads; the command's hook in `register.tsx` calls it for all
 * that is news to the person only.
 *
 * Any `text` in a command's answer makes the engine record the command, and the next request then carries it, even with
 * `isTextDisplayOnly`.
 *
 * @param $ - The engine interface of the command's hook.
 * @param lines - What to say, one transcript row each.
 * @returns The command's answer: nothing for the engine to record.
 * @example
 * tellPerson($, ['Handed to Claude.'])
 * // => {}, and the transcript shows "swarm-agy: Handed to Claude."
 */
export function tellPerson($: EngineInterface, lines: readonly string[]): Record<string, never> {
  // One row per line: the engine draws a line break inside a row as `\uFFFD`
  for (const line of lines) $.ui.log(toOneLine(line))
  return {}
}
