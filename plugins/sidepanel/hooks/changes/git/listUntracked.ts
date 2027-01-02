import type { EngineInterface } from 'claude-code'

import type { Sides } from '../types'
import type { UntrackedFile } from './changedFiles'
import { countLines } from './countLines'
import { UNTRACKED_ARGUMENTS } from './gitArguments'
import { listEntries } from './listEntries'
import { MAX_READ_BYTES } from './readBodies'
import { runGit } from './runGit'

/** How many untracked files are listed. A folder of packages that nobody told Git to ignore has thousands. */
const MAX_UNTRACKED = 500

/**
 * Lists what Git does not track and would, with sizes and line counts.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @param env - What Git needs in its environment for this reading, as in {@link Sides}.
 * @returns The first 500, and how many more there are; with `isCut` there are still more, past the 4 MiB that Git's list was cut
 * at. A file that is gone by now is left out.
 */
export async function listUntracked($: EngineInterface, top: string, env: Sides['env']): Promise<{ files: UntrackedFile[]; more: number; isCut: boolean }> {
  const { stdout, isCut } = await runGit($, top, UNTRACKED_ARGUMENTS, { env })
  const names = stdout.split('\0').slice(0, -1)
  const listed = names.slice(0, MAX_UNTRACKED)

  const entries = await listEntries(
    $,
    top,
    listed.filter(name => !name.endsWith('/')),
  )
  const files: UntrackedFile[] = []
  for (const name of listed) {
    if (name.endsWith('/')) {
      files.push({ path: name.slice(0, -1), kind: 'repository', size: 0, lineCount: null })
      continue
    }
    const entry = entries.get(name)
    if (entry !== undefined) files.push({ path: name, kind: entry.isLink ? 'link' : 'file', size: entry.size, lineCount: null })
  }

  // Git reads a file whole to count, so one that can never be shown is left alone
  const countable = files.filter(file => file.kind === 'file' && file.size > 0 && file.size <= MAX_READ_BYTES)
  const counts = await countLines(
    $,
    top,
    'untracked',
    countable.map(file => file.path),
    env,
  )
  return { files: files.map(file => ({ ...file, lineCount: counts.get(file.path) ?? null })), more: names.length - listed.length, isCut }
}
