import type { Scope } from '../../types'

/** A file's letter in the tree: added, deleted, modified, renamed, or in conflict. */
export type FileState = 'A' | 'D' | 'M' | 'R' | 'U'

/**
 * One line of a hunk. A removed line has an old number only, an added line a new one only, an unchanged line both.
 * `note` is Git's `No newline at end of file`, which has neither.
 */
export type DiffLine = { kind: 'same' | 'added' | 'removed' | 'note'; old: number | null; new: number | null; text: string }

/** A run of changes with the lines around it, as Git cuts it. */
export type Hunk = {
  oldStart: number
  newStart: number
  /** The line of the enclosing function from the hunk's header, `null` when Git found none. */
  context: string | null
  lines: DiffLine[]
}

/** What stands under a file's header. */
export type FileBody =
  | { kind: 'hunks'; hunks: Hunk[] }
  /** One line of words, such as `Binary file`. */
  | { kind: 'note'; text: string }
  /** Too much to show unasked: `8,200 lines  [ Show ]`. */
  | { kind: 'large'; lines: number }
  /** The header alone, as for a deleted file. */
  | { kind: 'none' }
  /** Listed, but its patch has not been read yet. */
  | { kind: 'waiting' }

/** One changed file. A path stands once in a diff. */
export type ChangedFile = {
  /** From the top folder of the repository, with `/`. */
  path: string
  /** The name before a rename, else `null`. */
  oldPath: string | null
  state: FileState
  added: number
  removed: number
  body: FileBody
  /** How many lines the new file has, for the bar after the last hunk; `null` while unknown. */
  lineCount: number | null
}

/** A commit: its full hash, and `1a2b3c4 Subject` as the scope row and the menu show it. */
export type Commit = { hash: string; name: string }

/** Where the new side of a file stands: on disk, in the index, or in a commit or tree, by its hash. */
export type NewSide = 'disk' | 'index' | { tree: string }

/** What is compared, so that whatever reads more of a file need not know the entries of the menu. */
export type Sides = {
  /** What `git diff` gets: `--cached` for `HEAD` with the index, `--ours` for the index with the disk, a commit for it with the disk, or two commits or trees. */
  compared: readonly string[]
  newSide: NewSide
  /** What Git needs in its environment to find them; empty but for the trees of a turn, which are not in the repository. */
  env: Readonly<Record<string, string>>
}

/** What changed, as Git told it in one reading. */
export type Diff = {
  /** What was compared; `unstaged` when `branch` was asked for and there is no base. */
  scope: Scope
  /** Names what was compared. Two readings with the same one compare the same things. */
  comparison: string
  /** `null` while there is nothing to compare: no commit yet, or no turn. */
  sides: Sides | null
  /** True when `branch` was asked for and there is no base to compare with. */
  isBaseMissing: boolean
  /** The branch that is checked out, or the short commit on a detached `HEAD`. */
  branch: string
  /** What the branch is compared with, such as `origin/main`. */
  base: string | null
  /** The commit that is compared with its first parent; `null` for the other entries, and before the first commit. */
  commit: Commit | null
  files: ChangedFile[]
  /** Untracked files past the first 500. */
  moreUntracked: number
  /** True when there are still more than `moreUntracked`, since Git's list of them was over 4 MiB. */
  isUntrackedCut: boolean
}

/** What Changes has to draw. Only one of these at a time. */
export type DiffStatus =
  | { kind: 'loading' }
  | { kind: 'no-repository' }
  /** The first reading failed, so there is nothing older to show. */
  | { kind: 'failed'; error: string }
  /** `error`: a refresh failed and the rows are older than they could be. */
  | { kind: 'ready'; diff: Diff; isRefreshing: boolean; error: string | null }

/** Lines of a file that Git left out between two hunks, in order; the first one's number on each side. */
export type UnmodifiedLines = { old: number; new: number; lines: string[] }
