import type { EngineInterface } from 'claude-code'

import type { ChangesView, LeftOut } from '../../../types'
import type { Diff, Sides } from '../types'
import { findBase } from './findBase'
import { findCommit } from './findCommit'
import { recordEnvironment } from './recordFiles'
import { readTurn } from './turnRecord'

/** What an entry of the menu compares, before anything is compared. */
type Comparison = Pick<Diff, 'scope' | 'comparison' | 'sides' | 'isBaseMissing' | 'base' | 'commit'> & {
  /** What the records of a turn left out at its start and its end. */
  leftOut: { start: LeftOut; end: LeftOut }
}

/** What most entries have none of. */
const NOTHING_NAMED = { isBaseMissing: false, base: null, commit: null, leftOut: { start: {}, end: {} } }

/** `--ours`, so that a file in conflict has a diff like any other. */
const UNSTAGED: Comparison = { ...NOTHING_NAMED, scope: 'unstaged', comparison: 'unstaged', sides: { compared: ['--ours'], newSide: 'disk', env: {} } }

const STAGED: Comparison = { ...NOTHING_NAMED, scope: 'staged', comparison: 'staged', sides: { compared: ['--cached'], newSide: 'index', env: {} } }

/**
 * Finds what Git has to compare for the entry the person picked. Every reading begins with it, and what follows goes by its
 * answer and not by the entry.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @param view - What the person picked.
 * @param head - The branch that is checked out, and whether it has a commit.
 * @returns The comparison; for `branch` without a base it is the one of `unstaged`.
 * @throws When Git fails, and for `last-turn` with the reason why the turn has no record.
 */
export async function findSides(
  $: EngineInterface,
  top: string,
  view: Pick<ChangesView, 'scope' | 'base' | 'commit'>,
  head: { branch: string; hasCommit: boolean },
): Promise<Comparison> {
  switch (view.scope) {
    case 'unstaged':
      return UNSTAGED
    case 'staged':
      return STAGED
    case 'branch': {
      // Before the first commit there is none the branch could have in common with a base
      const base = head.hasCommit ? await findBase($, top, view.base, head.branch) : null
      if (base === null) return { ...UNSTAGED, isBaseMissing: true }
      return { ...NOTHING_NAMED, scope: 'branch', comparison: `branch ${base.name}`, sides: { compared: [base.commit], newSide: 'disk', env: {} }, base: base.name }
    }
    case 'commit': {
      const found = await findCommit($, top, view.commit)
      if (found === null) return { ...NOTHING_NAMED, scope: 'commit', comparison: 'commit', sides: null }
      const { commit, parent } = found
      const sides: Sides = { compared: [parent, commit.hash], newSide: { tree: commit.hash }, env: {} }
      return { ...NOTHING_NAMED, scope: 'commit', comparison: `commit ${commit.hash}`, sides, commit }
    }
    case 'last-turn': {
      const turn = await readTurn($, top)
      if (turn === null) return { ...NOTHING_NAMED, scope: 'last-turn', comparison: 'last-turn', sides: null }
      const { folder, start, end } = turn
      const sides: Sides = { compared: [start.tree, end.tree], newSide: { tree: end.tree }, env: recordEnvironment(turn) }
      return { ...NOTHING_NAMED, scope: 'last-turn', comparison: `last-turn ${folder}`, sides, leftOut: { start: start.leftOut, end: end.leftOut } }
    }
  }
}
