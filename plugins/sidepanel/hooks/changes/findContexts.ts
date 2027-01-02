import type { EngineInterface } from 'claude-code'

import { gapsOf } from './layout/layoutFile'
import type { LineMemory } from './lineMemory'
import { readLines } from './readLines'
import type { ChangedFile, DiffLine, Hunk, Sides } from './types'

/**
 * What the head of a function looks like. Without rules for a language Git takes any line that begins with a letter, so the
 * header of a hunk can hold `import {` or a sentence.
 */
const FUNCTION_HEAD = /^(?!\s*(?:import|from)\b).*\(.*[{(:),>]\s*$/

/**
 * Finds the lines of the functions that enclose hunks. Git gives the text in the hunk's header, and only the file tells its
 * number.
 *
 * @param $ - The engine interface.
 * @param sides - What the diff compares.
 * @param file - The file as it stands in the diff.
 * @param hunks - Hunks of it.
 * @returns The lines found. A function that begins in the hunk before is not among them, since its line shows there, and
 *   neither is a line that is no head of a function.
 */
export async function findContexts($: EngineInterface, sides: Sides, file: ChangedFile, hunks: readonly Hunk[]): Promise<LineMemory['contexts']> {
  if (file.body.kind !== 'hunks') return new Map()
  const gaps = gapsOf(file, file.body.hunks)
  const found = await Promise.all(
    hunks.map(async (hunk): Promise<[Hunk, DiffLine][]> => {
      const gap = gaps.find(({ next }) => next === hunk)
      // Git cuts the text after 80 bytes, which can be in the middle of a letter
      const context = hunk.context?.trim().replace(/\ufffd+$/, '') ?? ''
      if (gap === undefined || context === '' || gap.to <= gap.from) return []
      // A file that cannot be read has one bar there. Nobody pressed anything, so nobody is told
      const lines = await readLines($, sides, file, { from: gap.from, to: gap.to }).catch(() => [])
      const line = lines.findLast(({ text }) => text.trimStart().startsWith(context))
      return line === undefined || !FUNCTION_HEAD.test(line.text) ? [] : [[hunk, line]]
    }),
  )
  return new Map(found.flat())
}
