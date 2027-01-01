import type { DiffLine, Hunk } from './types'

/** What the person opened in one file, and what is known of its unmodified lines. */
export type LineMemory = {
  /** Unmodified lines the person opened, by their number in the old file, which an edit does not move; `null` until the text is read. */
  opened: ReadonlyMap<number, DiffLine | null>
  /** The line of the enclosing function of a hunk, once it was found in the file. */
  contexts: ReadonlyMap<Hunk, DiffLine>
  /** Long lines the person wrapped. */
  wrapped: ReadonlySet<DiffLine>
}

/** The files with anything to remember, by path. */
export type LineMemories = ReadonlyMap<string, LineMemory>

/** A file nobody has opened anything in; always the same object, so that a layout made with it stays valid. */
export const NOTHING_OPENED: LineMemory = { opened: new Map(), contexts: new Map(), wrapped: new Set() }

/** A reading nobody has opened anything in. */
export const NOTHING_REMEMBERED: LineMemories = new Map()

/**
 * Changes what is remembered of one file.
 *
 * @param all - What is remembered of all files.
 * @param path - The file.
 * @param change - What changes.
 * @returns A new value; the one given stays as it is.
 */
export function withLineMemory(all: LineMemories, path: string, change: (memory: LineMemory) => Partial<LineMemory>): LineMemories {
  const memory = all.get(path) ?? NOTHING_OPENED
  return new Map(all).set(path, { ...memory, ...change(memory) })
}
