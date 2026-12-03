import { MCP_NAME_SEPARATOR, MCP_NON_WRITING_VERBS, MCP_TOOL_PREFIX } from '../constants'

/**
 * Tells by its name whether an MCP tool only reads or deletes, so that a protected path in its input is no write.
 *
 * Why it exists: `get_file_contents` and `create_or_update_file` both take a `path`, and only the second
 * writes it. The server's own name is left out (`mcp__search__write_file` writes), the rest is split into
 * words at `_`, `-` and a change of case, and the tool counts as non-writing when a word starts with
 * `read`, `get`, `list`, `search`, `find`, `view`, `show`, `describe`, `query`, `delete` or `remove`. Called by {@link findMcpWrite}.
 *
 * @param toolName - The full name of an MCP tool: `mcp__<server>__<tool>`.
 * @returns
 * - `true` when a word of the tool's own name starts with one of those verbs
 * - `false` otherwise, which includes every name that says nothing (it is read as a tool that writes)
 * @example
 * isNonWritingMcpTool('mcp__github__get_file_contents') // => true
 * isNonWritingMcpTool('mcp__obsidian__obsidian_list_files_in_dir') // => true
 * isNonWritingMcpTool('mcp__serena__create_text_file') // => false
 * isNonWritingMcpTool('mcp__search__write_file') // => false
 */
export function isNonWritingMcpTool(toolName: string): boolean {
  const separatorIndex = toolName.indexOf(MCP_NAME_SEPARATOR, MCP_TOOL_PREFIX.length)
  const ownName =
    separatorIndex === -1
      ? toolName.slice(MCP_TOOL_PREFIX.length)
      : toolName.slice(separatorIndex + MCP_NAME_SEPARATOR.length)

  // `getFile` and `get_file` are the same words
  const words = ownName
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)

  return words.some(word => MCP_NON_WRITING_VERBS.some(verb => word.startsWith(verb)))
}
