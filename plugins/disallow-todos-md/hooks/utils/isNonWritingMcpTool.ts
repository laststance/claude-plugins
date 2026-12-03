import {
  MCP_FILE_OBJECT_WORDS,
  MCP_NON_FILE_OBJECT_WORDS,
  MCP_NON_WRITING_VERBS,
  MCP_WRITING_VERBS,
} from '../constants'
import { mcpToolWords } from './mcpToolWords'

/** Tells whether a word starts with any of the given words. */
function startsWithAny(word: string, prefixes: readonly string[]): boolean {
  return prefixes.some(prefix => word.startsWith(prefix))
}

/**
 * Tells by its name whether an MCP tool leaves a protected path in its input unwritten: it only reads or deletes,
 * or it works on something that is not a file.
 *
 * Why it exists: `get_file_contents` and `create_or_update_file` both take a `path`, and only the second
 * writes it. The server's own name is left out (`mcp__search__write_file` writes), the rest is split into
 * words at `_`, `-` and a change of case, and the tool counts as non-writing when a word starts with `read`, `get`,
 * `list`, `search`, `find`, `view`, `show`, `describe`, `query`, `inspect`, `parse`, `check`, `fetch`, `delete`
 * or `remove` (and the other reading verbs of {@link MCP_NON_WRITING_VERBS}) and no word starts with a writing verb
 * (`write`, `create`, `update`, `put`, `append`, `patch`, `replace`, `edit`, `insert`, `save`, `push`, `upload`,
 * `modify`, `overwrite`, `rename`, `move`, `copy`): `search_and_replace` and `get_or_create_file` write. A tool
 * that writes but names a thing that is not a file (`add_comment_to_pending_review`, `create_pull_request_review`: its
 * `path` is the line a comment is left on) is non-writing as well, unless its name also names a file. Called by {@link findMcpWrite}.
 *
 * @param toolName - The full name of an MCP tool: `mcp__<server>__<tool>`.
 * @returns
 * - `true` when a word of the tool's own name starts with a reading or deleting verb and none starts with a writing one, or when its name has a word for a thing that is not a file and none for a file
 * - `false` otherwise, which includes every name that says nothing (it is read as a tool that writes)
 * @example
 * isNonWritingMcpTool('mcp__github__get_file_contents') // => true
 * isNonWritingMcpTool('mcp__obsidian__obsidian_list_files_in_dir') // => true
 * isNonWritingMcpTool('mcp__github__create_pull_request_review') // => true
 * isNonWritingMcpTool('mcp__serena__create_text_file') // => false
 * isNonWritingMcpTool('mcp__x__search_and_replace') // => false
 */
export function isNonWritingMcpTool(toolName: string): boolean {
  const words = mcpToolWords(toolName)

  const hasWritingWord = words.some(word => startsWithAny(word, MCP_WRITING_VERBS))
  if (!hasWritingWord && words.some(word => startsWithAny(word, MCP_NON_WRITING_VERBS))) return true

  const hasNonFileObject = words.some(word => startsWithAny(word, MCP_NON_FILE_OBJECT_WORDS))
  const hasFileObject = words.some(word => startsWithAny(word, MCP_FILE_OBJECT_WORDS))
  return hasNonFileObject && !hasFileObject
}
