import type { EngineInterface } from 'claude-code'

import { changeShown } from './changeShown'
import { getDiffStatus } from './diffState'
import { OPEN_LINES } from './layout/layoutFile'
import type { BarRow } from './layout/layoutFile'
import { withLineMemory } from './lineMemory'
import { readOpened } from './readOpened'
import type { ChangedFile, Sides } from './types'

/** From which side a press opens lines: those after the code above, those before the code below, or both. */
export type OpenSide = 'down' | 'up' | 'both'

/**
 * Opens lines that Git left out; a press on a bar runs it.
 *
 * @param $ - The engine interface.
 * @param row - The bar.
 * @param side - From which side; 20 lines each, or all when there are fewer.
 */
export async function openLines($: EngineInterface, { file: { path }, from, to, delta }: BarRow, side: OpenSide): Promise<void> {
  const numbers = Array.from({ length: to - from + 1 }, (_, index) => from + index)
  const wanted = numbers.filter(number => (side !== 'up' && number < from + OPEN_LINES) || (side !== 'down' && number > to - OPEN_LINES))
  const closed = new Map(wanted.map(number => [number - delta, null]))
  for (let found = findFile(path); found !== null; found = findFile(path)) {
    const opened = await readOpened($, found.sides, found.file, closed)
    // A reading that arrived meanwhile has other numbers, so its file is read instead
    if (findFile(path)?.file !== found.file) continue
    // Lines without a text are noted too: the file has changed, and the next reading opens them
    await changeShown($, ({ memories }) => ({ memories: withLineMemory(memories, path, memory => ({ opened: new Map([...memory.opened, ...opened]) })) }))
    return
  }
}

/** Finds a file in the diff that shows, with what that diff compares. */
function findFile(path: string): { file: ChangedFile; sides: Sides } | null {
  const status = getDiffStatus()
  if (status.kind !== 'ready' || status.diff.sides === null) return null
  const file = status.diff.files.find(candidate => candidate.path === path)
  return file === undefined ? null : { file, sides: status.diff.sides }
}
