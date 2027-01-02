import type { EngineInterface } from 'claude-code'

import { findContexts } from './findContexts'
import type { LineMemories, LineMemory } from './lineMemory'
import { readOpened } from './readOpened'
import type { ChangedFile, Diff, DiffLine, Hunk } from './types'

/**
 * Takes what the person opened over into a new reading; `adoptDiff` runs it before the new rows show, so that no gap closes
 * for a moment.
 *
 * @param $ - The engine interface.
 * @param next - The new reading of the same comparison.
 * @param memories - What was opened in the old one.
 * @param near - The files on the screen and around it; only their lines of enclosing functions are looked up at once.
 * @returns What is open in the new one. The text of each opened line is read again, since the base can have moved too.
 */
export async function carryLines($: EngineInterface, next: Diff, memories: LineMemories, near: ReadonlySet<string>): Promise<LineMemories> {
  const { sides } = next
  // Nothing is compared, so there is no file
  if (sides === null) return new Map()
  const carried = await Promise.all(
    next.files.map(async (file): Promise<[string, LineMemory][]> => {
      const memory = memories.get(file.path)
      if (memory === undefined) return []
      const seen = near.has(file.path) ? hunksSeen(file, memory) : []
      // At the same time, so that the file is read once for both
      const [opened, contexts] = await Promise.all([readOpened($, sides, file, memory.opened), findContexts($, sides, file, seen)])
      return [[file.path, { opened, contexts, wrapped: findWrapped(file, opened, memory.wrapped) }]]
    }),
  )
  return new Map(carried.flat())
}

/** Lists the hunks whose line of the enclosing function was found before. */
function hunksSeen(file: ChangedFile, { contexts }: LineMemory): Hunk[] {
  const seen = new Set([...contexts.keys()].map(hunk => `${hunk.oldStart} ${hunk.context}`))
  return file.body.kind === 'hunks' ? file.body.hunks.filter(hunk => seen.has(`${hunk.oldStart} ${hunk.context}`)) : []
}

/** Finds the wrapped lines again by side and text, the nearest by number; a number of the old side does not move. */
function findWrapped(file: ChangedFile, opened: LineMemory['opened'], wrapped: LineMemory['wrapped']): Set<DiffLine> {
  const lines = [...(file.body.kind === 'hunks' ? file.body.hunks.flatMap(hunk => hunk.lines) : []), ...opened.values()].filter(line => line !== null)
  const found = [...wrapped].flatMap(line => {
    const side = line.old !== null ? 'old' : 'new'
    const distance = (other: DiffLine) => Math.abs((other[side] ?? 0) - (line[side] ?? 0))
    const same = lines.filter(other => other.text === line.text && other[side] !== null)
    return same.sort((left, right) => distance(left) - distance(right)).slice(0, 1)
  })
  return new Set(found)
}
