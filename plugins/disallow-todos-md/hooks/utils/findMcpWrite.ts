import { MAX_MCP_INPUT_DEPTH, MCP_PATH_FIELDS } from '../constants'
import { isNonWritingMcpTool } from './isNonWritingMcpTool'
import { isProtectedPath } from './isProtectedPath'

/**
 * Finds the protected file (TODOS.md or TODO.md) that an MCP tool call would write.
 *
 * Why it exists: Serena's `create_text_file` and `replace_content`, GitHub's `create_or_update_file`
 * and `push_files`, Obsidian's `obsidian_put_content` write a file as well as the file tools do, and
 * they are the tools an agent reaches for when it has them. The call is read by its input, not by the
 * server: a path field (`path`, `file_path`, `filePath`, `relative_path`, `filename`, `target`, …), or a
 * path inside an object or list in the input (`files: [{ path, content }]`), whose last component
 * is protected, in a tool whose own name does not say it only reads or deletes. Called by {@link findTodosWrite}
 * for every tool named `mcp__*`.
 *
 * @param toolName - The full name of the MCP tool: `mcp__<server>__<tool>`.
 * @param input - The call's input, with `tool` and the other arguments beside it.
 * @returns
 * - The path, as the call spelled it, whose file name is protected
 * - `undefined` for a tool that only reads or deletes, and when no path field of the input is protected
 * @example
 * findMcpWrite('mcp__serena__create_text_file', { relative_path: 'docs/TODOS.md', content: '…' }) // => "docs/TODOS.md"
 * findMcpWrite('mcp__github__push_files', { files: [{ path: 'TODO.md', content: '…' }] }) // => "TODO.md"
 * findMcpWrite('mcp__github__get_file_contents', { path: 'TODOS.md' }) // => undefined
 */
export function findMcpWrite(toolName: string, input: Readonly<Record<string, unknown>>): string | undefined {
  if (isNonWritingMcpTool(toolName)) return undefined
  return findProtectedPathIn(input, false, 0)
}

/** Reads a value of the input: a path is only a path under the name of a path field, or in a list under one. */
function findProtectedPathIn(value: unknown, isPathField: boolean, depth: number): string | undefined {
  if (depth > MAX_MCP_INPUT_DEPTH) return undefined

  if (typeof value === 'string') return isPathField && isProtectedPath(value) ? value : undefined

  // A list under the name of a path field is a list of paths; a list of objects is read object by object
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findProtectedPathIn(item, isPathField, depth + 1)
      if (found !== undefined) return found
    }
    return undefined
  }

  if (typeof value === 'object' && value !== null) {
    for (const [field, fieldValue] of Object.entries(value)) {
      // `filePath`, `file_path` and `file-path` are the same field
      const isPath = MCP_PATH_FIELDS.has(field.toLowerCase().replace(/[_-]/g, ''))
      const found = findProtectedPathIn(fieldValue, isPath, depth + 1)
      if (found !== undefined) return found
    }
  }

  return undefined
}
