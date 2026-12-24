import { SANDBOXED_COMMAND_KEYS } from '../constants'
import type { PermissionCall } from '../types'

/**
 * Lists the keys of a request that no sandboxed shell command has. {@link isAllowed} refuses a command that has one, and
 * {@link refusedTitle} names it.
 *
 * @param call - A worker's permission request.
 * @returns The unknown keys; none for a command that stays in the sandbox.
 * @example
 * unknownKeys({ rawInput: { CommandLine: 'ls', BypassSandbox: true } })
 * // => ['BypassSandbox']
 */
export const unknownKeys = (call: PermissionCall): string[] =>
  Object.keys(call.rawInput ?? {}).filter(key => !SANDBOXED_COMMAND_KEYS.includes(key))
