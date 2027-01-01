import type { EngineInterface } from 'claude-code'

import type { ChangesView } from '../../../types'
import type { Diff } from '../types'
import { changedFiles } from './changedFiles'
import { findBase } from './findBase'
import { BRANCH_ARGUMENTS, HEAD_ARGUMENTS, listArguments, UNMERGED_ARGUMENTS } from './gitArguments'
import { listUntracked } from './listUntracked'
import { parseList } from './parseList'
import { readBodies } from './readBodies'
import { runGit } from './runGit'

/** How many files one command reads the patches of. */
const BATCH_FILES = 200

/**
 * Reads what changed: first the list with its counts, then the patches, batch by batch, so that a large diff can be seen
 * before all of it is there. Nothing more runs once the caller leaves the loop.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @param view - What the person picked: entry, base, large files to show, and the marked file, which is read first.
 * @returns The diff after each step; in the last one no file waits for its patch.
 * @throws When Git fails, with its reason.
 */
export async function* readDiff(
  $: EngineInterface,
  top: string,
  view: Pick<ChangesView, 'scope' | 'base' | 'shownLargeFiles' | 'markedFile'>,
): AsyncGenerator<Diff> {
  const [branchName, head] = await Promise.all([runGit($, top, BRANCH_ARGUMENTS, [0, 1]), runGit($, top, HEAD_ARGUMENTS, [0, 1])])
  const branch = (branchName.stdout || head.stdout).trim()
  // Before the first commit there is none the branch could have in common with a base
  const base = view.scope === 'branch' && head.exitCode === 0 ? await findBase($, top, view.base, branch) : null
  const isBaseMissing = view.scope === 'branch' && base === null
  const scope = isBaseMissing ? 'unstaged' : view.scope
  // `--ours`, so that a file in conflict has a diff like any other
  const compared = scope === 'staged' ? '--cached' : (base?.commit ?? '--ours')

  const [list, unmerged, untracked] = await Promise.all([
    runGit($, top, listArguments(compared)),
    // Against a commit Git lists a file in conflict as modified
    scope === 'branch' ? listUnmerged($, top) : new Set<string>(),
    scope === 'staged' ? { files: [], more: 0, isCut: false } : listUntracked($, top),
  ])
  // The counts come after all the names, so a list that was cut has none
  if (list.isCut) throw new Error('Too many changed files')
  const listed = parseList(list.stdout).map(file => (unmerged.has(file.path) ? { ...file, state: 'U' as const } : file))

  let diff: Diff = {
    scope,
    isBaseMissing,
    branch,
    base: base?.name ?? null,
    files: changedFiles(listed, untracked.files, view.shownLargeFiles),
    moreUntracked: untracked.more,
    isUntrackedCut: untracked.isCut,
  }
  yield diff

  const waiting = diff.files.filter(file => file.body.kind === 'waiting')
  const untrackedByPath = new Map(untracked.files.map(file => [file.path, file]))
  // The marked file is the one in view
  waiting.sort((left, right) => Number(right.path === view.markedFile) - Number(left.path === view.markedFile))
  while (waiting.length > 0) {
    const bodies = await readBodies($, top, compared, waiting.splice(0, BATCH_FILES), untrackedByPath)
    diff = {
      ...diff,
      files: diff.files.flatMap(file => {
        const read = bodies.get(file.path)
        if (read === undefined) return file
        return read === null ? [] : { ...file, ...read }
      }),
    }
    yield diff
  }
}

/** Lists the files in conflict. */
async function listUnmerged($: EngineInterface, top: string): Promise<Set<string>> {
  const { stdout } = await runGit($, top, UNMERGED_ARGUMENTS)
  // `100644 <blob> 2<tab>name`, once for each side
  return new Set(
    stdout
      .split('\0')
      .slice(0, -1)
      .map(entry => entry.slice(entry.indexOf('\t') + 1)),
  )
}
