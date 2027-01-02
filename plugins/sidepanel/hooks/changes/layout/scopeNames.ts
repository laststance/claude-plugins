import type { Scope } from '../../../types'

/** What can be compared, in the order of the first menu. */
export const SCOPES: readonly Scope[] = ['branch', 'unstaged', 'staged', 'commit']

/** What the entries of the first menu are called. */
export const SCOPE_NAMES: Record<Scope, string> = { branch: 'Branch', unstaged: 'Unstaged', staged: 'Staged', commit: 'Commit' }
