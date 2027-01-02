import type { EngineInterface } from 'claude-code'

import type { ChangedFile, Hunk, Sides, UnmodifiedLines } from '../types'
import { cleanLine } from './cleanLine'
import { findTop } from './findTop'
import { fileArguments } from './gitArguments'
import { isReadingDue, scheduleReading } from './reading'
import { runGit } from './runGit'

/** By path, a text that did not fit the diff, and the file of the diff it did not fit. Git was read again because of it. */
const unfit = new Map<string, { text: string; file: ChangedFile }>()

/** The files that are read now, so that all the gaps of one are taken out of one reading. */
const running = new Map<ChangedFile, Promise<string[] | null>>()

/**
 * Reads lines of a file that Git left out of the diff: for a press on a bar of unmodified lines, for the lines that are open
 * when Git was read again, and to find the line of an enclosing function.
 *
 * @param $ - The engine interface.
 * @param sides - What the diff of the file compares. Another one can show by the time the file is read.
 * @param file - The file, as it stands in the diff.
 * @param range - The first and the last line to read, by their numbers in the new file.
 * @returns The lines; `null` when the file changed since the last reading, which then runs again.
 * @throws When the lines cannot be had: from a file of more than 4 MiB, and from one that Git changes on its way to the disk,
 * as Git LFS, `ident` and `working-tree-encoding` have it do. The caller tells it after a press only.
 */
export async function readUnmodified($: EngineInterface, sides: Sides, file: ChangedFile, range: { from: number; to: number }): Promise<UnmodifiedLines | null> {
  const hunks = file.body.kind === 'hunks' ? file.body.hunks : []
  // After a hunk come unchanged lines, so its last line stands on both sides and tells how far they are apart
  const before = hunks
    .filter(hunk => hunk.newStart < range.from)
    .at(-1)
    ?.lines.at(-1)
  const distance = (before?.old ?? 0) - (before?.new ?? 0)
  let reading = running.get(file)
  if (reading === undefined) {
    reading = readFile($, sides, file, hunks).finally(() => running.delete(file))
    running.set(file, reading)
  }
  const lines = await reading
  return lines && { old: range.from + distance, new: range.from, lines: lines.slice(range.from - 1, range.to) }
}

/** Reads the new side of a file whole; `null` when it is not the file the diff shows, and then Git is read again. */
async function readFile($: EngineInterface, sides: Sides, file: ChangedFile, hunks: readonly Hunk[]): Promise<string[] | null> {
  const top = await findTop($)
  if (top === null) throw new Error('Not a Git repository')
  const text = await readText($, top, sides, file.path)
  const lines = text.replace(/\n$/, '').split('\n').map(cleanLine)
  const path = `${top}/${file.path}`
  if (isAsRead(lines, file, hunks)) {
    unfit.delete(path)
    return lines
  }
  const earlier = unfit.get(path)
  // Git was read again for this very text, and the new diff does not have it either. One more reading would not help, and each
  // one asks for the opened lines again
  if (earlier?.text === text && earlier.file !== file && !isReadingDue()) throw new Error('the text on disk is not the one Git compares')
  unfit.set(path, { text, file })
  scheduleReading($)
  return null
}

/** Reads the new side of a file from where it stands. */
async function readText($: EngineInterface, top: string, sides: Sides, path: string): Promise<string> {
  if (sides.newSide === 'disk') return await $.fs.read(`${top}/${path}`)
  const { stdout, isCut } = await runGit($, top, fileArguments(sides.newSide, path), { env: sides.env })
  if (isCut) throw new Error('more than 4 MiB')
  return stdout
}

/** Tells whether the file is still the one the diff shows: as many lines, and the lines of the hunks where they were. */
function isAsRead(lines: readonly string[], file: ChangedFile, hunks: readonly Hunk[]): boolean {
  if (file.lineCount !== null && file.lineCount !== lines.length) return false
  return hunks.every(hunk => hunk.lines.every(line => line.new === null || line.text.replace(/␍$/, '') === lines[line.new - 1]))
}
