/**
 * Writes a length of time as Claude Code does.
 *
 * @param ms - Milliseconds.
 * @returns Whole seconds, and from a minute on minutes too.
 * @example
 * duration(8400) // => '8s'
 * duration(68000) // => '1m 8s'
 */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}
