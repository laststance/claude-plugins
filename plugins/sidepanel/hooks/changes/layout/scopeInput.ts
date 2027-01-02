import type { Scope } from '../../../types'
import type { ChangedFile, Diff } from '../types'
import type { ScopeInput } from './layoutScope'
import { SCOPE_NAMES } from './scopeNames'
import { visibleName } from './visibleName'

/**
 * Gathers what the scope row has to say; each drawing calls it.
 *
 * @param scope - The entry the person picked.
 * @param diff - What Git told; `null` before the first reading.
 * @param changedNow - The files that changed in the last seconds, or `null`.
 * @param isWide - Whether the icons have a row of their own.
 * @param unreadCommit - What stands for the name of a commit that could not be read; `null` when it was.
 */
export function scopeInput(scope: Scope, diff: Diff | null, changedNow: readonly string[] | null, isWide: boolean, unreadCommit: string | null = null): ScopeInput {
  const now = new Set(changedNow)
  // The diff of another entry shows until the new one is there, and it has no base
  const isBaseKnown = diff !== null && scope === 'branch' && (diff.scope === 'branch' || diff.isBaseMissing)
  const commit = scope === 'commit' ? (diff?.commit?.name ?? unreadCommit) : null
  const sum = (side: 'added' | 'removed') => diff?.files.reduce((total, file) => total + file[side], 0) ?? 0
  return {
    label: SCOPE_NAMES[scope],
    counts: diff === null ? null : { added: sum('added'), removed: sum('removed') },
    branches: isBaseKnown
      ? { branch: visibleName(diff.branch), base: visibleName(diff.base ?? 'No base') }
      : commit === null
        ? null
        : { branch: null, base: visibleName(commit) },
    files: diff === null || isWide ? { before: '', name: '', after: '' } : wordsBesideTree(diff, diff.files.filter(file => now.has(file.path))),
    isWide,
  }
}

/** Gives the number of files, or for five seconds after a change what changed. */
function wordsBesideTree({ files, moreUntracked, isUntrackedCut }: Diff, [changed, ...others]: readonly ChangedFile[]): ScopeInput['files'] {
  if (changed === undefined) return { before: `${files.length + moreUntracked}${isUntrackedCut ? '+' : ''}`, name: '', after: '' }
  if (others.length > 0) return { before: `${others.length + 1} files changed`, name: '', after: '' }
  const name = visibleName(changed.path.slice(changed.path.lastIndexOf('/') + 1))
  return { before: '', name, after: ` +${changed.added} -${changed.removed}` }
}
