import type { EngineInterface } from 'claude-code'

import { visibleText } from '../utils/visibleText'
import { reasonOf } from './git/reasonOf'
import { gapsOf } from './layout/layoutFile'
import type { LineMemory } from './lineMemory'
import { readLines } from './readLines'
import type { ChangedFile, Sides } from './types'

/**
 * Reads the text of the lines the person opened; a press on a bar and each new reading run it.
 *
 * @param $ - The engine interface.
 * @param sides - What the diff compares.
 * @param file - The file as it stands in the diff.
 * @param opened - The lines by their number in the old file; `null` for one that a press asked for and that has no text yet.
 * @returns The same lines with their text. Those the file has changed under keep what they had: Git is read again then, and
 *   this runs once more. When the text cannot be had, a toast tells whoever pressed, and the lines without one are left out,
 *   so that no later reading tells it again.
 */
export async function readOpened($: EngineInterface, sides: Sides, file: ChangedFile, opened: LineMemory['opened']): Promise<LineMemory['opened']> {
  if (file.body.kind !== 'hunks' || opened.size === 0) return opened
  const runs = gapsOf(file, file.body.hunks).flatMap(({ from, to, delta }) =>
    runsOf([...opened.keys()].map(old => old + delta).filter(number => number >= from && number <= to)),
  )
  try {
    const texts = await Promise.all(runs.map(run => readLines($, sides, file, run)))
    return new Map([...opened, ...texts.flat().map(line => [line.old, line] as const)])
  } catch (error) {
    const read = [...opened].filter(([, line]) => line !== null)
    // Lines that were open before are read again without a press
    if (read.length < opened.size) $.ui.toast(`Could not read ${visibleText(file.path)}: ${reasonOf(error)}`)
    return new Map(read)
  }
}

/** Puts numbers that follow each other together, so that each run is read at once. */
function runsOf(numbers: readonly number[]): { from: number; to: number }[] {
  const runs: { from: number; to: number }[] = []
  for (const number of [...numbers].sort((left, right) => left - right)) {
    const last = runs.at(-1)
    if (last !== undefined && last.to + 1 === number) last.to = number
    else runs.push({ from: number, to: number })
  }
  return runs
}
