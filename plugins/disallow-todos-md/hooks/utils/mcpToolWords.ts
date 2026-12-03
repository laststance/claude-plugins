import { MCP_NAME_SEPARATOR, MCP_TOOL_PREFIX } from '../constants'

/**
 * Splits the tool's own name of an MCP tool into its words, in lower case.
 *
 * Why it exists: the rules that read an MCP tool by its name ({@link isNonWritingMcpTool}, {@link isMcpTransferTool})
 * need the words of `mcp__<server>__<tool>` after the server: `getFile` and `get_file` are the same words, and a
 * word of the server's name (`search` in `mcp__search__write_file`) is no word of the tool's.
 *
 * @param toolName - The full name of an MCP tool: `mcp__<server>__<tool>`.
 * @returns The words of the tool's own name, split at `_`, `-` and a change of case.
 * @example
 * mcpToolWords('mcp__github__get_file_contents') // => ["get", "file", "contents"]
 * mcpToolWords('mcp__files__readFile') // => ["read", "file"]
 * mcpToolWords('mcp__search__write_file') // => ["write", "file"]
 */
export function mcpToolWords(toolName: string): string[] {
  const separatorIndex = toolName.indexOf(MCP_NAME_SEPARATOR, MCP_TOOL_PREFIX.length)
  const ownName =
    separatorIndex === -1
      ? toolName.slice(MCP_TOOL_PREFIX.length)
      : toolName.slice(separatorIndex + MCP_NAME_SEPARATOR.length)

  return ownName
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(word => word !== '')
}
