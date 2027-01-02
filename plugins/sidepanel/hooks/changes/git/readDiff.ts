import type { EngineInterface } from 'claude-code'

import type { ChangesView, LeftOut } from '../../../types'
import type { Diff, Sides } from '../types'
import { addLeftOut } from './addLeftOut'
import { changedFiles } from './changedFiles'
import { findSides } from './findSides'
import { BRANCH_ARGUMENTS, HEAD_ARGUMENTS, INDEX_ARGUMENTS, listArguments, UNMERGED_ARGUMENTS } from './gitArguments'
import { listUntracked } from './listUntracked'
import { copyIndex, makeFolder, removeFolder } from './ownIndex'
import { parseList } from './parseList'
import type { ListedFile } from './parseList'
import { readBodies } from './readBodies'
import { runGit } from './runGit'
import type { GitAnswer } from './runGit'

/** How many files one command reads the patches of. */
const BATCH_FILES = 200

/**
 * Reads what changed: first the list with its counts, then the patches, batch by batch, so that a large diff can be seen
 * before all of it is there. Nothing more runs once the caller leaves the loop.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @param view - What the person picked: entry, base, commit, large files to show, and the marked file, which is read first.
 * @returns The diff after each step; in the last one no file waits for its patch.
 * @throws When Git fails, with its reason.
 */
export async function* readDiff(
  $: EngineInterface,
  top: string,
  view: Pick<ChangesView, 'scope' | 'base' | 'commit' | 'shownLargeFiles' | 'markedFile'>,
): AsyncGenerator<Diff> {
  const answers = [0, 1]
  const [branchName, head] = await Promise.all([runGit($, top, BRANCH_ARGUMENTS, { answers }), runGit($, top, HEAD_ARGUMENTS, { answers })])
  const branch = (branchName.stdout || head.stdout).trim()
  const { leftOut, ...comparison } = await findSides($, top, view, { branch, hasCommit: head.exitCode === 0 })
  const { sides } = comparison
  const empty: Diff = { ...comparison, branch, files: [], moreUntracked: 0, isUntrackedCut: false }
  if (sides === null) {
    yield empty
    return
  }
  // Only what is compared with the disk goes by times
  const folder = sides.newSide === 'disk' ? await makeFolder($).catch(() => null) : null
  if (folder === null) return yield* readFiles($, top, view, empty, sides, leftOut)
  try {
    const { stdout: index } = await runGit($, top, INDEX_ARGUMENTS)
    // `git diff` writes the new times of files that were only touched into the index, and locks it for that, also with
    // `GIT_OPTIONAL_LOCKS=0`: a `git commit` of that moment would fail. Without a copy it goes by the repository's own all the same
    const isCopied = await copyIndex($, top, index.replace(/\n$/, ''), folder)
    yield* readFiles($, top, view, empty, isCopied ? { ...sides, env: { GIT_INDEX_FILE: `${folder}/index` } } : sides, leftOut)
  } finally {
    await removeFolder($, folder)
  }
}

/**
 * Reads the files of a diff for {@link readDiff}.
 *
 * @param empty - The diff without them.
 * @param sides - What is compared, with what Git needs in its environment for this reading alone.
 * @param leftOut - From {@link findSides}.
 * @returns The diff after each step, as {@link readDiff} gives it.
 */
async function* readFiles(
  $: EngineInterface,
  top: string,
  view: Pick<ChangesView, 'shownLargeFiles' | 'markedFile'>,
  empty: Diff,
  sides: Sides,
  leftOut: { start: LeftOut; end: LeftOut },
): AsyncGenerator<Diff> {
  const [list, unmerged, untracked] = await Promise.all([
    runGit($, top, listArguments(sides.compared), { env: sides.env }),
    // Against a commit Git lists a file in conflict as modified
    empty.scope === 'branch' ? listUnmerged($, top, sides.env) : new Set<string>(),
    sides.newSide === 'disk' ? listUntracked($, top, sides.env) : { files: [], more: 0, isCut: false },
  ])
  let named = filesIn(list)
  // A tree without a file that was left out says nothing of it, so Git is wrong to take it for the old or the new name of another
  const isLeftOut = (path: string | null) => path !== null && (Object.hasOwn(leftOut.start, path) || Object.hasOwn(leftOut.end, path))
  const wrong = named.filter(({ path, oldPath }) => oldPath !== null && (isLeftOut(path) || isLeftOut(oldPath)))
  if (wrong.length > 0) {
    const apart = new Set(wrong.flatMap(({ path, oldPath }) => [path, oldPath]))
    const unpaired = filesIn(await runGit($, top, listArguments(sides.compared, false), { env: sides.env }))
    named = [...named.filter(file => !wrong.includes(file)), ...unpaired.filter(({ path }) => apart.has(path))]
  }
  const listed = addLeftOut(named, leftOut.start, leftOut.end).map(file => (unmerged.has(file.path) ? { ...file, state: 'U' as const } : file))

  let diff: Diff = {
    ...empty,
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
    const bodies = await readBodies($, top, sides, waiting.splice(0, BATCH_FILES), untrackedByPath)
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

/** Reads Git's list. The counts come after all the names, so one that was cut has none. */
function filesIn(list: GitAnswer): ListedFile[] {
  if (list.isCut) throw new Error('Too many changed files')
  return parseList(list.stdout)
}

/** Lists the files in conflict. */
async function listUnmerged($: EngineInterface, top: string, env: Sides['env']): Promise<Set<string>> {
  const { stdout } = await runGit($, top, UNMERGED_ARGUMENTS, { env })
  // `100644 <blob> 2<tab>name`, once for each side
  return new Set(
    stdout
      .split('\0')
      .slice(0, -1)
      .map(entry => entry.slice(entry.indexOf('\t') + 1)),
  )
}
