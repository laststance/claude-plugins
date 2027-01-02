/**
 * Whether a tool is a tool of an MCP server, whose row this mod may draw.
 *
 * Called by the `ToolGroup` hook to record a group's MCP calls beside its Bash calls, by the `ToolResult` hook to let a
 * call that gets a result block of its own go, and by the `ToolUse` hook to draw the row.
 *
 * @param tool - The tool's name as Claude Code gives it.
 * @returns true for `mcp__<server>__<tool>`
 * @example
 * isMcpTool('mcp__notes__read_note') // => true
 * isMcpTool('Bash') // => false
 */
export const isMcpTool = (tool: string) => tool.startsWith('mcp__')
