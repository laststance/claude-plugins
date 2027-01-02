import type { EngineInterface, FsEntry } from 'claude-code'

/**
 * Looks up kind, size and time of files that Git named. One look at a folder tells them of everything in it, and does not
 * follow links.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @param paths - The files.
 * @returns The entries by path. A file that is gone by now has none, and neither has one in a folder that may not be read.
 */
export async function listEntries($: EngineInterface, top: string, paths: readonly string[]): Promise<Map<string, FsEntry>> {
  const folders = [...new Set(paths.map(folderOf))]
  const entries = new Map<string, FsEntry>()
  await Promise.all(
    folders.map(async folder => {
      for (const entry of await $.fs.list(`${top}/${folder}`).catch(() => [])) entries.set(nameKey(folder + entry.name), entry)
    }),
  )
  return new Map(
    paths.flatMap(path => {
      const entry = entries.get(nameKey(path))
      return entry === undefined ? [] : [[path, entry] as const]
    }),
  )
}

/** The folder a path stands in, with its `/`; `''` for the top folder. */
function folderOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/') + 1)
}

/** macOS keeps `が` in one letter or in two, as the file's maker wrote it, while Git always tells it in one. */
function nameKey(path: string): string {
  return path.normalize('NFC')
}
