import type { EngineInterface } from 'claude-code'

import { CONFIGURED_SERENA_SERVER, SERENA_TOOL_NAME } from '../constants'

/** A connected Serena MCP server, as its tool names tell it. */
export type SerenaServer = {
  /** The server as `$.mcp.call` takes it: `serena`, or `plugin_lsp-serena_serena` for one a plugin bundles. */
  name: string
  /** The tools it offers, by Serena's own names (`find_symbol`), those behind ToolSearch included. */
  toolNames: readonly string[]
}

/**
 * Finds the Serena server this session has, so the briefing is only added where Serena is connected and names that server's tools; called by {@link register}'s `prompt.compose` hook.
 *
 * @param $ - The engine interface, for `$.tool.list`.
 * @returns
 * - The server the person configured as `serena`, when it is connected
 * - Otherwise the plugin-bundled one whose tool comes first in the session's tool list
 * - `undefined` when no Serena server is connected
 * @example
 * await findSerenaServer($) // lsp-serena installed
 * // => { name: 'plugin_lsp-serena_serena', toolNames: ['find_symbol', 'rename_symbol'] }
 * await findSerenaServer($) // no Serena server
 * // => undefined
 */
export async function findSerenaServer($: EngineInterface): Promise<SerenaServer | undefined> {
  const toolNamesByServer = new Map<string, string[]>()
  // The session's list, not the request's: a tool behind ToolSearch may be missing from what a request offers
  for (const tool of await $.tool.list()) {
    const [, serverName, toolName] = SERENA_TOOL_NAME.exec(tool.name) ?? []
    // Not a Serena tool
    if (serverName === undefined || toolName === undefined) {
      continue
    }
    toolNamesByServer.set(serverName, [...(toolNamesByServer.get(serverName) ?? []), toolName])
  }

  const servers = [...toolNamesByServer].map(([name, toolNames]) => ({ name, toolNames }))
  return servers.find(server => server.name === CONFIGURED_SERENA_SERVER) ?? servers[0]
}
