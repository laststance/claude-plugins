import type { PermissionCall, Rights } from '../types'
import { isBrowserCallAllowed } from './isBrowserCallAllowed'
import { isInside } from './isInside'
import { unknownKeys } from './unknownKeys'

/**
 * Decides a worker's permission request; {@link createAcpClient}'s owner passes every request of every worker here. What it
 * does not know it refuses.
 *
 * `agy` repeats a shell command its sandbox refused with `BypassSandbox` under the same title, so a title proves nothing:
 * only the keys of the request do.
 *
 * @param call - The tool call the worker wants to make.
 * @param rights - What this worker may do beyond reading.
 * @returns `true` to allow it this once, `false` to refuse it.
 * @example
 * isAllowed({ name: 'run_command', rawInput: { CommandLine: 'ls' } }, {}) // => true
 * isAllowed({ name: 'run_command', rawInput: { CommandLine: 'ls', BypassSandbox: true } }, {}) // => false
 */
export function isAllowed(call: PermissionCall, rights: Rights): boolean {
  const { rawInput, locations = [] } = call
  // Nothing says what it would do
  if (rawInput === undefined) return false
  // The sandbox keeps a shell command from writing, as long as it stays in the sandbox
  if (call.name === 'run_command') return unknownKeys(call).length === 0

  const { worktree, browserBrief } = rights
  // A file change names its path twice; both must agree on the worktree
  if (call.kind === 'edit' && worktree !== undefined && locations.length > 0) {
    return [rawInput.Path, ...locations.map(location => location.path)].every(path => typeof path === 'string' && isInside(path, worktree))
  }
  if (call.name === 'call_mcp_tool' && browserBrief !== undefined) return isBrowserCallAllowed(rawInput, browserBrief)

  return false
}
