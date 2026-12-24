import { BROWSER_SERVER, BROWSER_TOOLS } from '../constants'
import { isNamedIn } from './isNamedIn'

/** Whether an argument, at any depth, names a place on disk: `filePath`, `outputDirPath`, `requestFilePath`. */
const hasPathArgument = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && Object.entries(value).some(([key, inner]) => /path/i.test(key) || hasPathArgument(inner))

/**
 * Decides a call of a `browser` worker to an MCP tool; {@link isAllowed} calls it. The browser runs outside the sandbox, so
 * nothing else keeps it from writing files.
 *
 * @param input - The `rawInput` of the request: the server, the tool and its arguments.
 * @param brief - Everything Claude wrote to the worker.
 * @returns
 * - `true` for a known tool of the worker's own browser, on an address the brief names
 * - `false` for another server, another tool, an argument that names a file, and an address of the page's choosing
 * @example
 * isBrowserCallAllowed({ ServerName: 'swarm-browser', ToolName: 'take_screenshot', Arguments: {} }, 'http://localhost:3000')
 * // => true
 */
export function isBrowserCallAllowed(input: Record<string, unknown>, brief: string): boolean {
  if (input.ServerName !== BROWSER_SERVER.name) return false
  // A list of what may run, since a later version may add a tool that writes
  if (typeof input.ToolName !== 'string' || !BROWSER_TOOLS.includes(input.ToolName)) return false
  const toolArguments = input.Arguments ?? {}
  // Arguments in another shape cannot be read, so they cannot be judged
  if (typeof toolArguments !== 'object' || hasPathArgument(toolArguments)) return false
  // `navigate_page` without an address goes back, forward or reloads
  const address = 'url' in toolArguments ? toolArguments.url : undefined
  return address === undefined || (typeof address === 'string' && isNamedIn(address, brief))
}
