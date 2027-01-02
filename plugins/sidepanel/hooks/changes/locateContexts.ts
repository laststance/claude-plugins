import type { EngineInterface } from 'claude-code'

import { changeShown } from './changeShown'
import { diffIn } from './diffState'
import { findContexts } from './findContexts'
import type { BarRow, DiffRow } from './layout/layoutFile'
import { withLineMemory } from './lineMemory'
import type { LineMemories } from './lineMemory'
import { isUnread } from './readLines'
import type { ChangedFile, Hunk, Sides } from './types'

/** The hunks whose line of the enclosing function was searched. A new reading has new hunks. */
const asked = new WeakSet<Hunk>()

/** What was searched without success. It is not searched in the next reading again, which could then follow on itself for ever. */
const notFound = new Set<string>()

/** The files that could not be searched, by path, as Git told them then. */
const unsearched = new Map<string, ChangedFile>()

/** Names a hunk across readings: the same lines at the same place of the same file. */
const nameOf = ({ file, from, to, next }: BarRow) => `${file.path} ${from} ${to} ${next?.oldStart} ${next?.context}`

/**
 * Finds the bars that may hide the line of an enclosing function; each drawing calls it for the rows on the screen and around
 * it.
 *
 * @param rows - Those rows.
 * @param memories - What is known already. A new reading comes with the lines that were found before.
 * @returns The bars nobody has searched yet.
 */
export const findUnsearched = (rows: readonly DiffRow[], memories: LineMemories) =>
  rows.filter((row): row is BarRow => {
    if (row.kind !== 'bar' || row.next === null || row.next.context === null) return false
    return !asked.has(row.next) && !memories.get(row.file.path)?.contexts.has(row.next) && !notFound.has(nameOf(row))
  })

/**
 * Shows the lines of enclosing functions between two bars. Until then there is one bar in their place, as in the recording.
 *
 * @param $ - The engine interface.
 * @param sides - What the diff with these bars compares.
 * @param bars - What {@link findUnsearched} found.
 */
export async function locateContexts($: EngineInterface, sides: Sides, bars: readonly BarRow[]): Promise<void> {
  const hunks = bars.flatMap(({ next }) => next ?? [])
  for (const hunk of hunks) asked.add(hunk)
  const files = [...new Set(bars.map(bar => bar.file))]
  const found = await Promise.all(files.map(file => findContexts($, sides, file, bars.flatMap(bar => (bar.file === file && bar.next !== null ? [bar.next] : [])))))
  const contexts = new Map(found.flatMap(lines => [...lines]))
  const searched = new Set(files.filter(isSearched))
  for (const bar of bars) if (bar.next !== null && !contexts.has(bar.next) && searched.has(bar.file)) notFound.add(nameOf(bar))
  if (contexts.size === 0) return
  try {
    await changeShown($, reading => {
      // A file that was read again meanwhile has other hunks
      const shown = files.filter(file => diffIn(reading)?.files.includes(file))
      return {
        memories: shown.reduce((all, file) => {
          const lines = found[files.indexOf(file)] ?? []
          return withLineMemory(all, file.path, memory => ({ contexts: new Map([...memory.contexts, ...lines]) }))
        }, reading.memories),
      }
    })
  } catch (error) {
    // Nobody has seen them, so the next drawing may ask again
    for (const hunk of hunks) asked.delete(hunk)
    throw error
  }
}

/**
 * Whether nothing more is to be found in a file. One that changed since its reading is read again, and searched then. When the
 * next reading tells the same of it, it never is as Git tells it, and each search would only have Git read again.
 */
function isSearched(file: ChangedFile): boolean {
  if (!isUnread(file)) return true
  const last = unsearched.get(file.path)
  unsearched.set(file.path, file)
  return last !== undefined && last !== file && JSON.stringify(last) === JSON.stringify(file)
}
