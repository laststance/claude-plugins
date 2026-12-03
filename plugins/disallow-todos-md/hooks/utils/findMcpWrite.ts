import {
  MAX_MCP_INPUT_DEPTH,
  MCP_COMMAND_FIELDS,
  MCP_DESTINATION_FIELDS,
  MCP_NOTE_NAME_FIELDS,
  MCP_PATH_FIELDS,
  MCP_SOURCE_FIELDS,
} from '../constants'
import { findCopyDestination } from './findCopyDestination'
import { findShellWrite } from './findShellWrite'
import { isMcpTransferTool } from './isMcpTransferTool'
import { isNonWritingMcpTool } from './isNonWritingMcpTool'
import { isProtectedPath } from './isProtectedPath'

/** What the reader of one call's input needs to know about the tool: whether its paths are written, and whether it moves files. */
type ReadContext = { isReadingPaths: boolean; isTransferTool: boolean }

/** `filePath`, `file_path` and `file-path` are the same field. */
function normalizeFieldName(field: string): string {
  return field.toLowerCase().replace(/[_-]/g, '')
}

/**
 * Finds the protected file (TODOS.md or TODO.md) that an MCP tool call would write.
 *
 * Why it exists: Serena's `create_text_file` and `replace_content`, GitHub's `create_or_update_file`
 * and `push_files`, Obsidian's `obsidian_put_content` write a file as well as the file tools do, and
 * they are the tools an agent reaches for when it has them. The call is read by its input, not by the
 * server: a path field (`path`, `file_path`, `filePath`, `relative_path`, `filename`, `target`, `to`, …), or a
 * path inside an object or list in the input (`files: [{ path, content }]`), or a key of a map under a path field
 * (`files: { 'TODOS.md': … }`), whose last component is protected, in a tool whose own name does not say it only
 * reads, deletes or works on something that is not a file. A move, rename or copy tool is read like `mv`: the
 * source field (`from`, `source`, `path` beside a destination) is not written, and a source moved into a directory
 * keeps its name. A field that holds a shell command line (`command`, `cmd`, `script`), as the tools that run one for
 * Claude have, is read as a shell command whatever the tool is named. Called by {@link findTodosWrite} for every
 * tool named `mcp__*`.
 *
 * @param toolName - The full name of the MCP tool: `mcp__<server>__<tool>`.
 * @param input - The call's input, with `tool` and the other arguments beside it.
 * @returns
 * - The path, as the call spelled it, whose file name is protected
 * - `undefined` for a tool that only reads or deletes, and when no path field of the input is protected
 * @example
 * findMcpWrite('mcp__serena__create_text_file', { relative_path: 'docs/TODOS.md', content: '…' }) // => "docs/TODOS.md"
 * findMcpWrite('mcp__github__push_files', { files: [{ path: 'TODO.md', content: '…' }] }) // => "TODO.md"
 * findMcpWrite('mcp__files__rename_file', { path: 'TODOS.md', new_path: 'BACKLOG.md' }) // => undefined
 * findMcpWrite('mcp__github__get_file_contents', { path: 'TODOS.md' }) // => undefined
 */
export function findMcpWrite(toolName: string, input: Readonly<Record<string, unknown>>): string | undefined {
  const context: ReadContext = {
    isReadingPaths: !isNonWritingMcpTool(toolName),
    isTransferTool: isMcpTransferTool(toolName),
  }
  return findProtectedPathIn(input, false, 0, context)
}

/** Reads the move, rename or copy an object describes: its source fields are not written, its destination is. */
function findTransferWrite(entries: readonly [string, unknown][]): string | undefined {
  const sources: string[] = []
  const destinations: string[] = []
  const sourceLikeFields = new Set(['path', 'filepath', 'relativepath', 'file', 'filename'])

  for (const [field, value] of entries) {
    if (typeof value !== 'string') continue
    const normalizedField = normalizeFieldName(field)
    if (MCP_DESTINATION_FIELDS.has(normalizedField)) destinations.push(value)
    else if (MCP_SOURCE_FIELDS.has(normalizedField) || sourceLikeFields.has(normalizedField)) sources.push(value)
  }

  // Without a destination there is no transfer to read: the fields are read one by one
  const [destination] = destinations
  if (destination === undefined) return undefined
  // A rename that names its source by an id (`{ file_id, new_name }`) has the destination alone
  if (sources.length === 0) return isProtectedPath(destination) ? destination : undefined
  return findCopyDestination('mv', [...sources, destination])
}

/** Reads a value of the input: a path is only a path under the name of a path field, or in a list under one. */
function findProtectedPathIn(value: unknown, isPathField: boolean, depth: number, context: ReadContext): string | undefined {
  if (depth > MAX_MCP_INPUT_DEPTH) return undefined

  if (typeof value === 'string') return context.isReadingPaths && isPathField && isProtectedPath(value) ? value : undefined

  // A list under the name of a path field is a list of paths; a list of objects is read object by object
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findProtectedPathIn(item, isPathField, depth + 1, context)
      if (found !== undefined) return found
    }
    return undefined
  }

  if (typeof value !== 'object' || value === null) return undefined

  const entries = Object.entries(value)
  const isTransfer = context.isReadingPaths && context.isTransferTool
  const transferWrite = isTransfer ? findTransferWrite(entries) : undefined
  if (transferWrite !== undefined) return transferWrite
  const hasTransfer = isTransfer && entries.some(([field]) => MCP_DESTINATION_FIELDS.has(normalizeFieldName(field)))

  for (const [field, fieldValue] of entries) {
    const normalizedField = normalizeFieldName(field)

    // A map keyed by path (`files: { 'TODOS.md': … }`): the keys under a path field are paths
    if (context.isReadingPaths && isPathField && isProtectedPath(field)) return field

    // A shell command line in the input (a tool that runs one for Claude) is read as a shell reads it: as a POSIX one and as a PowerShell one
    if (MCP_COMMAND_FIELDS.has(normalizedField) && typeof fieldValue === 'string') {
      const written = findShellWrite(fieldValue, 'posix') ?? findShellWrite(fieldValue, 'powershell')
      if (written !== undefined) return written
    }

    // A note named without its extension (Serena's `memory_name: 'TODOS'`) is the file `TODOS.md`
    if (
      context.isReadingPaths &&
      MCP_NOTE_NAME_FIELDS.has(normalizedField) &&
      typeof fieldValue === 'string' &&
      (isProtectedPath(fieldValue) || isProtectedPath(`${fieldValue}.md`))
    ) {
      return fieldValue
    }

    // The source of a transfer, whatever it is called, is read from, not written
    const isTransferSource = hasTransfer && (MCP_SOURCE_FIELDS.has(normalizedField) || MCP_PATH_FIELDS.has(normalizedField))
    const isPath = !isTransferSource && MCP_PATH_FIELDS.has(normalizedField)
    const found = findProtectedPathIn(fieldValue, isPath, depth + 1, context)
    if (found !== undefined) return found
  }

  return undefined
}
