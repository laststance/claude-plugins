import { baseName } from './baseName'

/**
 * Names the program a command word runs: lower case, without its directory and without `.exe`.
 *
 * Why it exists: `/usr/bin/TEE`, `tee.exe` and `tee` are one program, and PowerShell cmdlets such as
 * `Set-Content` are case-insensitive. Called by {@link commandIndexOf} and {@link findShellWrite}.
 *
 * @param word - The word in command position, quotes already removed.
 * @returns The lower-case program name.
 * @example
 * commandNameOf('/usr/bin/tee') // => "tee"
 * commandNameOf('Set-Content') // => "set-content"
 * commandNameOf('C:\\Git\\bin\\bash.exe') // => "bash"
 */
export function commandNameOf(word: string): string {
  return baseName(word).toLowerCase().replace(/\.exe$/, '')
}
