import { MCP_TRANSFER_VERBS } from '../constants'
import { mcpToolWords } from './mcpToolWords'

/**
 * Tells by its name whether an MCP tool moves, renames or copies a file.
 *
 * Why it exists: `rename_file { path, new_path }` has a protected name in `path` when the cleanup the refusal asks for
 * is done (`TODO.md` renamed away), so that field is the source, not a file written. Called by {@link findMcpWrite}.
 *
 * @param toolName - The full name of an MCP tool: `mcp__<server>__<tool>`.
 * @returns `true` when a word of the tool's own name starts with `move`, `rename`, `copy`, `mv` or `cp`.
 * @example
 * isMcpTransferTool('mcp__files__rename_file') // => true
 * isMcpTransferTool('mcp__files__moveFile') // => true
 * isMcpTransferTool('mcp__files__write_file') // => false
 */
export function isMcpTransferTool(toolName: string): boolean {
  return mcpToolWords(toolName).some(word => MCP_TRANSFER_VERBS.some(verb => word.startsWith(verb)))
}
