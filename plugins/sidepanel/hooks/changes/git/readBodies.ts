import type { EngineInterface } from 'claude-code'

import type { ChangedFile, FileBody, Hunk } from '../types'
import { addedHunk } from './addedHunk'
import type { UntrackedFile } from './changedFiles'
import { countLines } from './countLines'
import { patchArguments } from './gitArguments'
import { isGone } from './isGone'
import { parsePatch } from './parsePatch'
import { patchHead } from './patchHead'
import { runGit } from './runGit'

/** The most Claude Code reads of a file, and hands over of a command's output. */
export const MAX_READ_BYTES = 4 * 1024 * 1024

/** Git calls a file binary when there is a zero byte this far from its start. */
const SNIFFED_BYTES = 8_000

const TOO_LARGE: FileBody = { kind: 'note', text: 'Too large to show' }

/** What reading a file's body tells; `null` when the file is gone by now. */
type ReadBody = { body: FileBody; lineCount: number | null } | null

/**
 * Reads what stands under the headers of some files.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @param compared - As in {@link patchArguments}.
 * @param batch - The files, tracked or not.
 * @param untracked - What is known of the untracked ones, by path.
 * @returns What was read, by path.
 */
export async function readBodies(
  $: EngineInterface,
  top: string,
  compared: string,
  batch: readonly ChangedFile[],
  untracked: ReadonlyMap<string, UntrackedFile>,
): Promise<Map<string, ReadBody>> {
  const tracked = batch.filter(file => !untracked.has(file.path))
  const [patches, counts, texts] = await Promise.all([
    readPatches($, top, compared, tracked),
    countLines(
      $,
      top,
      compared === '--cached' ? '--cached' : null,
      tracked.map(file => file.path),
    ),
    Promise.all(batch.flatMap(file => untracked.get(file.path) ?? []).map(async file => [file.path, await readUntracked($, top, file)] as const)),
  ])
  return new Map([
    ...texts,
    ...tracked.map(({ path }) => [path, { body: patches.get(path) ?? { kind: 'none' }, lineCount: counts.get(path) ?? null }] as const),
  ])
}

/** Reads the patches of some tracked files. What does not fit into one answer is read again in halves, and what Git pairs otherwise alone. */
async function readPatches($: EngineInterface, top: string, compared: string, files: readonly ChangedFile[]): Promise<Map<string, FileBody>> {
  // Without a path Git would give the whole diff
  if (files.length === 0) return new Map()
  const { stdout, isCut } = await runGit($, top, patchArguments(compared, files))
  if (isCut && files.length === 1) return new Map(files.map(file => [file.path, TOO_LARGE]))
  if (isCut) {
    const half = files.length >> 1
    const first = await readPatches($, top, compared, files.slice(0, half))
    return new Map([...first, ...(await readPatches($, top, compared, files.slice(half)))])
  }

  const hunks: Map<string, Hunk[]> = parsePatch(stdout)
  const bodies = new Map<string, FileBody>()
  const missing: ChangedFile[] = []
  for (const file of files) {
    const found = hunks.get(patchHead(file.oldPath ?? file.path, file.path))
    if (found === undefined) missing.push(file)
    else bodies.set(file.path, { kind: 'hunks', hunks: found })
  }
  // Among fewer files than the list has, Git can take a new file for the renamed one. A file alone, with both its names, leaves
  // no choice. Without a renamed file there is none either: a file without a patch is as it was again since the list was made
  if (files.length > 1 && files.some(file => file.oldPath !== null)) {
    for (const file of missing) for (const [path, body] of await readPatches($, top, compared, [file])) bodies.set(path, body)
  }
  return bodies
}

/** Reads an untracked file from disk, as the patch it would have once Git tracks it. */
async function readUntracked($: EngineInterface, top: string, { path, size, lineCount }: UntrackedFile): Promise<ReadBody> {
  try {
    if (lineCount !== null) return { body: { kind: 'hunks', hunks: [addedHunk(await $.fs.read(`${top}/${path}`))] }, lineCount }
    // Git counted no line in it: it is binary, or too large to ask
    const start = await $.fs.read(`${top}/${path}`, { length: SNIFFED_BYTES })
    return { body: size > MAX_READ_BYTES && !start.includes('\0') ? TOO_LARGE : { kind: 'note', text: 'Binary file' }, lineCount }
  } catch (error) {
    return isGone(error) ? null : { body: { kind: 'note', text: 'Not readable' }, lineCount }
  }
}
