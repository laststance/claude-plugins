import type { EngineInterface } from 'claude-code'

import type { FilesRecord, LeftOut } from '../../../types'
import { addAllArguments, leaveOutArguments, UNRECORDED_ARGUMENTS, WRITE_TREE_ARGUMENTS } from './gitArguments'
import { listEntries } from './listEntries'
import { MAX_READ_BYTES } from './readBodies'
import { runGit } from './runGit'

/** How long Git may take for one record. */
const MAX_RECORD_MS = 10_000
/** How many changed files one record takes. */
const MAX_CHANGED_FILES = 10_000
/** How much of changed files one record copies, since each turn copies them anew. */
const MAX_COPIED_BYTES = 256 * 1024 * 1024
/** How many files and repositories are left out by name; each is an argument of one command. */
const MAX_LEFT_OUT = 200

/** Why a turn has no record, in the panel. */
export const TOOK_TOO_LONG = 'Took too long to record the files'

/** Where the records of one turn are. The temporary folder has the index they go on with, and the objects Git writes. */
export type RecordPlace = {
  /** The top folder of the repository. */
  top: string
  folder: string
  /** The repository's own objects, which are only read. */
  objects: string
}

/**
 * Gives what Git needs in its environment to read the trees of a record. What it writes goes into the record's folder.
 *
 * @param place - Where the record is.
 */
export function recordEnvironment({ folder, objects }: Pick<RecordPlace, 'folder' | 'objects'>): Record<string, string> {
  // A list of folders with `:` between them. In quotes a folder may have one in its name
  return { GIT_OBJECT_DIRECTORY: folder, GIT_ALTERNATE_OBJECT_DIRECTORIES: `"${objects.replace(/["\\]/g, '\\$&')}"` }
}

/**
 * Records the working files as they are now, as a Git tree, and changes nothing in the repository. It runs when a turn starts,
 * when it ends, and at each reading of a turn that still runs. Two at once would write the same index.
 *
 * The index is the one the record before left, so a file counts as it did when the turn began: one that Git was told to ignore
 * since is still compared, and only what changed since is read.
 *
 * @param $ - The engine interface.
 * @param place - Where the record goes.
 * @param earlier - What the records of the turn left out until now. It is looked up again, or a file that Git ignores would seem
 * deleted: a record takes what it leaves out from its index, and then Git no longer names it.
 * @returns The tree and what it leaves out. A file that may not be read is in neither.
 * @throws When there is too much to record, or Git fails or takes longer than 10 seconds.
 */
export async function recordFiles($: EngineInterface, place: RecordPlace, earlier: LeftOut = {}): Promise<FilesRecord> {
  const { top, folder } = place
  const startedAt = await $.clock.now()
  const leftMs = async () => startedAt + MAX_RECORD_MS - (await $.clock.now())
  const run = async (args: readonly string[], { answers = [0], env = {} }: { answers?: readonly number[]; env?: Record<string, string> } = {}) => {
    try {
      // Each of these can ask the filter of Git LFS, which keeps a copy of the file, in the repository unless it is told otherwise
      return await runGit($, top, ['-c', `lfs.storage=${folder}/lfs`, ...args], {
        answers,
        // In a partial clone Git would ask the remote for each new file, whether it has it
        env: { ...recordEnvironment(place), GIT_INDEX_FILE: `${folder}/index`, GIT_NO_LAZY_FETCH: '1', ...env },
        timeoutMs: Math.max(1, await leftMs()),
      })
    } catch (error) {
      if ((await leftMs()) <= 0) throw new Error(TOOK_TOO_LONG)
      throw error
    }
  }

  const { stdout, isCut } = await run(UNRECORDED_ARGUMENTS)
  const changed = stdout.split('\0').slice(0, -1)
  if (isCut || changed.length > MAX_CHANGED_FILES) throw new Error('Over 10,000 changed files')
  const { leftOut, copiedBytes } = await findLeftOut($, top, changed, earlier)
  const leftOutPaths = Object.keys(leftOut)
  if (leftOutPaths.length > MAX_LEFT_OUT) throw new Error('Over 200 changed files of more than 4 MiB')
  if (copiedBytes > MAX_COPIED_BYTES) throw new Error('Over 256 MiB of changed files')

  if (leftOutPaths.length > 0) await run(leaveOutArguments(leftOutPaths))
  // The paths are patterns here, or nothing could be left out. Git ends with 1 when it could not read a file, and goes on
  if (changed.length > 0) await run(addAllArguments(leftOutPaths), { answers: [0, 1], env: { GIT_LITERAL_PATHSPECS: '0' } })
  return { tree: (await run(WRITE_TREE_ARGUMENTS)).stdout.trim(), leftOut }
}

/** Finds the files that are too large to be shown, and the repositories, which Git would take for submodules. */
async function findLeftOut($: EngineInterface, top: string, changed: readonly string[], earlier: LeftOut): Promise<{ leftOut: LeftOut; copiedBytes: number }> {
  // Git ends the name of a repository with `/`
  const isRepository = (path: string) => path.endsWith('/')
  const paths = [...new Set([...changed, ...Object.entries(earlier).map(([path, { kind }]) => (kind === 'repository' ? `${path}/` : path))])]
  const entries = await listEntries(
    $,
    top,
    paths.filter(path => !isRepository(path)),
  )
  const leftOut: LeftOut = {}
  let copiedBytes = 0
  for (const [path, { kind, size, mtimeMs }] of entries) {
    if (kind === 'file' && size > MAX_READ_BYTES) leftOut[path] = { kind, size, mtimeMs }
    else copiedBytes += size
  }
  const named = new Set(changed)
  await Promise.all(
    paths.filter(isRepository).map(async path => {
      const look = async (place: string) => await $.fs.stat(`${top}/${place}`).catch(() => null)
      // Git names one that still is a repository. The turn can have deleted its `.git`, and then its files are files of the turn
      if (!named.has(path) && (await look(`${path}.git`)) === null) return
      const found = await look(path)
      if (found !== null) leftOut[path.slice(0, -1)] = { kind: 'repository', size: found.size, mtimeMs: found.mtimeMs }
    }),
  )
  return { leftOut, copiedBytes }
}
