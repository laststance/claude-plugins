import { FILE_TOOLS, MCP_TOOL_PREFIX, PATH_FIELDS, SHELL_TOOLS } from '../constants'
import { findMcpWrite } from './findMcpWrite'
import { findShellWrite } from './findShellWrite'
import { isProtectedPath } from './isProtectedPath'

/** A tool call as a `tool.call` hook gets it: the tool's name, and the arguments the tool takes beside it. */
export type ToolCall = {
  readonly tool: string
  readonly [argument: string]: unknown
}

/**
 * Finds the protected file (TODOS.md or TODO.md) that a tool call would create or change.
 *
 * Why it exists: follow-up work goes to the issue tracker, and agent workflows still like to park it in
 * a TODOS.md. The call is judged by what it names, before anything runs. Called by the `tool.call` hook of {@link register}
 * for every tool call of the session, subagents included.
 *
 * A file tool (Write, Edit, MultiEdit, NotebookEdit) is judged by the path in its input. A shell tool (Bash,
 * PowerShell) is judged by what its command would write, see {@link findShellWrite}. An MCP tool (`mcp__*`)
 * is judged by the path fields of its input, see {@link findMcpWrite}. Every other tool is passed, so reading,
 * searching and deleting the file stay possible.
 *
 * @param call - The tool call: its `tool` and the arguments it was given.
 * @returns
 * - The path, as the call spelled it, of the protected file it would write
 * - `undefined` when the call writes no such file
 * @example
 * findTodosWrite({ tool: 'Write', file_path: '/repo/TODOS.md', content: '- [ ] x' }) // => "/repo/TODOS.md"
 * findTodosWrite({ tool: 'Bash', command: 'cat >> TODOS.md <<EOF\n- [ ] x\nEOF' }) // => "TODOS.md"
 * findTodosWrite({ tool: 'Read', file_path: '/repo/TODOS.md' }) // => undefined
 */
export function findTodosWrite(call: ToolCall): string | undefined {
  // A file tool names the path it writes
  if (FILE_TOOLS.has(call.tool)) {
    for (const field of PATH_FIELDS) {
      const path = call[field]
      if (typeof path === 'string' && isProtectedPath(path)) return path
    }
    return undefined
  }

  // A shell tool carries a command line
  const dialect = SHELL_TOOLS.get(call.tool)
  const command = call.command
  if (dialect !== undefined && typeof command === 'string') return findShellWrite(command, dialect)

  // An MCP tool is read by the path fields of its input
  if (call.tool.startsWith(MCP_TOOL_PREFIX)) return findMcpWrite(call.tool, call)

  return undefined
}
