import type { DiffLine } from './types'

/** The lines on the screen that a click wraps or cuts, by the key of what lies over them. */
let drawn: ReadonlyMap<string, { path: string; line: DiffLine }> = new Map()

/**
 * Finds the line a click was on.
 *
 * @param key - The key of the `Client` over it.
 * @returns The line and its file; `undefined` when the click came from another part of the panel.
 */
export function getCutLine(key: string): { path: string; line: DiffLine } | undefined {
  return drawn.get(key)
}

/**
 * Notes which lines a click can wrap; each drawing calls it.
 *
 * @param lines - Those on the screen.
 */
export function setCutLines(lines: typeof drawn): void {
  drawn = lines
}
