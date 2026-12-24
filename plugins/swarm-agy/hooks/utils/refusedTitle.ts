import type { PermissionCall } from '../types'
import { unknownKeys } from './unknownKeys'

/**
 * Names a refused action for the worker and for Claude, each time {@link isAllowed} has said no. For a shell command it also
 * says which key was the reason, so that a harmless key of a later `agy` can be told from a way out of the sandbox; for a
 * browser tool, which address.
 *
 * @param call - The refused request.
 * @returns The title of the action, with the unknown keys of a shell command or the address of a browser tool.
 * @example
 * refusedTitle({ name: 'run_command', title: 'touch a', rawInput: { CommandLine: 'touch a', BypassSandbox: true } })
 * // => 'touch a (BypassSandbox)'
 */
export function refusedTitle(call: PermissionCall): string {
  const title = call.title ?? call.name ?? 'an unnamed action'
  if (call.name === 'run_command') return `${title} (${unknownKeys(call).join(', ')})`
  const toolArguments = call.rawInput?.Arguments
  // Claude has to see where the worker wanted to go, to decide whether to allow it
  if (typeof toolArguments === 'object' && toolArguments !== null && 'url' in toolArguments) return `${title} (${String(toolArguments.url)})`
  return title
}
