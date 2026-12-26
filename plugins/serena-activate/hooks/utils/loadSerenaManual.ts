import type { EngineInterface } from 'claude-code'

import { INITIAL_INSTRUCTIONS_TOOL, READ_MANUAL_TIMEOUT_MS } from '../constants'
import type { SerenaServer } from './findSerenaServer'

/** What loading the manual came to: the manual's text, or why there is none. */
export type SerenaManualResult = { isLoaded: true; manual: string } | { isLoaded: false; failure: string }

/**
 * Reads the Serena Instructions Manual from the running server, so it names the tools and the project that server really has; called by {@link register}'s `prompt.compose` hook, once per server and session.
 *
 * @param $ - The engine interface, for `$.mcp.call` and `$.clock.sleep`.
 * @param server - The connected Serena server to ask.
 * @returns
 * - `{ isLoaded: true, manual }` when the server's `initial_instructions` tool answered the manual
 * - `{ isLoaded: false, failure }` when the server does not offer that tool, or the call failed, took too long or answered nothing
 * @example
 * await loadSerenaManual($, { name: 'serena', toolNames: ['initial_instructions', 'find_symbol'] })
 * // => { isLoaded: true, manual: '<serena>\nYou have semantic coding functions/tools...' }
 * await loadSerenaManual($, { name: 'serena', toolNames: ['find_symbol'] })
 * // => { isLoaded: false, failure: 'the Serena server does not offer initial_instructions' }
 */
export async function loadSerenaManual($: EngineInterface, server: SerenaServer): Promise<SerenaManualResult> {
  if (!server.toolNames.includes(INITIAL_INSTRUCTIONS_TOOL)) {
    return { isLoaded: false, failure: 'the Serena server does not offer initial_instructions' }
  }

  try {
    // Whichever settles first: a server that hangs must not hold the person's prompt
    const answer = await Promise.race([
      $.mcp.call(server.name, INITIAL_INSTRUCTIONS_TOOL),
      $.clock.sleep(READ_MANUAL_TIMEOUT_MS).then(() => undefined),
    ])
    if (answer === undefined) {
      return { isLoaded: false, failure: `the Serena server did not answer within ${READ_MANUAL_TIMEOUT_MS / 1_000} seconds` }
    }

    const answeredText = answer.content
      .map(block => block.text ?? '')
      .join('\n')
      .trim()
    if (answer.isError) {
      // The first line names the error; the rest can be a traceback, too long for a toast
      return { isLoaded: false, failure: answeredText.split('\n')[0] || 'the Serena server answered with an error' }
    }
    if (answeredText === '') {
      return { isLoaded: false, failure: 'the Serena server answered an empty manual' }
    }
    return { isLoaded: true, manual: answeredText }
  } catch (error) {
    // The server went away, or a hook or policy refused the call
    return { isLoaded: false, failure: error instanceof Error ? error.message : String(error) }
  }
}
