import { SHOW_CODE } from '../constants'

/**
 * Whether a tool is an MCP tool whose row this mod may draw: any tool of an MCP server except `show_code`, the one this
 * mod registers and draws itself.
 *
 * Called by the `ToolGroup` hook to record a group's MCP calls beside its Bash calls, by the `ToolResult` hook to let a
 * call that gets a result block of its own go, and by the `ToolUse` hook to draw the row.
 *
 * @param tool - The tool's name as Claude Code gives it.
 * @returns true for `mcp__<server>__<tool>` other than {@link SHOW_CODE}
 * @example
 * isMcpTool('mcp__notes__read_note') // => true
 * isMcpTool('mcp__syntax-highlight__show_code') // => false
 * isMcpTool('Bash') // => false
 */
export const isMcpTool = (tool: string) => tool.startsWith('mcp__') && tool !== SHOW_CODE
