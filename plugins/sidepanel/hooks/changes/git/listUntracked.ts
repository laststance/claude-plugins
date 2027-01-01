import type { EngineInterface } from 'claude-code'

import type { UntrackedFile } from './changedFiles'
import { countLines } from './countLines'
import { UNTRACKED_ARGUMENTS } from './gitArguments'
import { MAX_READ_BYTES } from './readBodies'
import { runGit } from './runGit'

/** How many untracked files are listed. A folder of packages that nobody told Git to ignore has thousands. */
const MAX_UNTRACKED = 500

/**
 * Lists what Git does not track and would, with sizes and line counts.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @returns The first 500, and how many more there are; with `isCut` there are still more, past the 4 MiB that Git's list was cut
 * at. A file that is gone by now is left out.
 */
export async function listUntracked($: EngineInterface, top: string): Promise<{ files: UntrackedFile[]; more: number; isCut: boolean }> {
  const { stdout, isCut } = await runGit($, top, UNTRACKED_ARGUMENTS)
  const names = stdout.split('\0').slice(0, -1)
  const listed = names.slice(0, MAX_UNTRACKED)

  // One look at a folder tells size and kind of everything in it, and does not follow links
  const folders = [...new Set(listed.map(folderOf))]
  const entries = new Map<string, { size: number; isLink: boolean }>()
  await Promise.all(
    folders.map(async folder => {
      for (const entry of await $.fs.list(`${top}/${folder}`).catch(() => [])) entries.set(nameKey(folder + entry.name), entry)
    }),
  )

  const files: UntrackedFile[] = []
  for (const name of listed) {
    if (name.endsWith('/')) {
      files.push({ path: name.slice(0, -1), kind: 'repository', size: 0, lineCount: null })
      continue
    }
    const entry = entries.get(nameKey(name))
    if (entry !== undefined) files.push({ path: name, kind: entry.isLink ? 'link' : 'file', size: entry.size, lineCount: null })
  }

  // Git reads a file whole to count, so one that can never be shown is left alone
  const countable = files.filter(file => file.kind === 'file' && file.size > 0 && file.size <= MAX_READ_BYTES)
  const counts = await countLines(
    $,
    top,
    '--untracked',
    countable.map(file => file.path),
  )
  return { files: files.map(file => ({ ...file, lineCount: counts.get(file.path) ?? null })), more: names.length - listed.length, isCut }
}

/** The folder a path stands in, with its `/`; `''` for the top folder. */
function folderOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/', path.length - 2) + 1)
}

/** macOS keeps `が` in one letter or in two, as the file's maker wrote it, while Git always tells it in one. */
function nameKey(path: string): string {
  return path.normalize('NFC')
}
