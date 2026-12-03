import {
  MCP_NAME_SEPARATOR,
  MCP_NON_WRITING_VERBS,
  MCP_TOOL_PREFIX,
  MCP_WRITING_VERBS,
} from '../constants'

/**
 * Tells by its name whether an MCP tool only reads or deletes, so that a protected path in its input is no write.
 *
 * Why it exists: `get_file_contents` and `create_or_update_file` both take a `path`, and only the second
 * writes it. The server's own name is left out (`mcp__search__write_file` writes), the rest is split into
 * words at `_`, `-` and a change of case, and the tool counts as non-writing when a word starts with `read`, `get`,
 * `list`, `search`, `find`, `view`, `show`, `describe`, `query`, `delete` or `remove` and no word starts with a
 * writing verb (`write`, `create`, `update`, `put`, `append`, `patch`, `replace`, `edit`, `insert`, `save`, `push`,
 * `upload`, `modify`, `overwrite`, `rename`, `move`, `copy`): `search_and_replace` and `get_or_create_file` write.
 * Called by {@link findMcpWrite}.
 *
 * @param toolName - The full name of an MCP tool: `mcp__<server>__<tool>`.
 * @returns
 * - `true` when a word of the tool's own name starts with a reading or deleting verb and none starts with a writing one
 * - `false` otherwise, which includes every name that says nothing (it is read as a tool that writes)
 * @example
 * isNonWritingMcpTool('mcp__github__get_file_contents') // => true
 * isNonWritingMcpTool('mcp__obsidian__obsidian_list_files_in_dir') // => true
 * isNonWritingMcpTool('mcp__serena__create_text_file') // => false
 * isNonWritingMcpTool('mcp__x__search_and_replace') // => false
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

  const startsWithAny = (word: string, verbs: readonly string[]) => verbs.some(verb => word.startsWith(verb))
  const hasWritingWord = words.some(word => startsWithAny(word, MCP_WRITING_VERBS))
  return !hasWritingWord && words.some(word => startsWithAny(word, MCP_NON_WRITING_VERBS))
}
