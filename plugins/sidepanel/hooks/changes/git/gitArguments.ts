import type { ChangedFile, NewSide } from '../types'

/** What the first 50 branches are taken from: a remote's `HEAD` is no branch, and each remote can have one. */
const MAX_LISTED_REFS = 100

/** How many commits the menu has. */
const MAX_COMMITS = 50

/** What a person's own settings could change in a list of commits: signatures, colours, another encoding. */
const LOG = ['log', '--no-show-signature', '--no-color', '--encoding=UTF-8']

/**
 * What each command needs that may write an index of the mod's own. With the first, or Git would write a part of it into a repository
 * that splits its own; with the second, or it would run the person's `post-index-change` hook for an index that is none of theirs.
 */
const OWN_INDEX = ['-c', 'core.splitIndex=false', '-c', 'core.hooksPath=/dev/null']

/**
 * What a person's own settings could change in a diff: colours, prefixes, context, other programs. Each is set here, so a
 * diff reads the same in every repository.
 */
const DIFF = [
  ...OWN_INDEX,
  '-c',
  'core.quotePath=false',
  // Off, it lists files that were only touched; on, it writes their times into the index, which is a copy
  '-c',
  'diff.autoRefreshIndex=true',
  'diff',
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--no-relative',
  '--src-prefix=a/',
  '--dst-prefix=b/',
  '--submodule=short',
  '-M',
]

/** The top folder of the working tree the command runs in. */
export const TOP_ARGUMENTS = ['rev-parse', '--show-toplevel']

/** The branch that is checked out; exit code 1 on a detached `HEAD`. */
export const BRANCH_ARGUMENTS = ['symbolic-ref', '--quiet', '--short', 'HEAD']

/** The short commit of `HEAD`; exit code 1 before the first commit. */
export const HEAD_ARGUMENTS = ['rev-parse', '--verify', '--quiet', '--short', 'HEAD']

/** Files Git does not track and would: a repository inside this one is one entry that ends in `/`. */
export const UNTRACKED_ARGUMENTS = ['ls-files', '--others', '--exclude-standard', '-z']

/** Files in conflict, each up to three times. */
export const UNMERGED_ARGUMENTS = ['ls-files', '--unmerged', '-z']

/** Every file Git knows or would track. */
export const KNOWN_ARGUMENTS = ['ls-files', '--cached', '--others', '--exclude-standard', '--deduplicate', '-z']

/** Branches with the newest commits first, each with what it stands for when it is a remote's `HEAD`. */
export const BRANCHES_ARGUMENTS = [
  'for-each-ref',
  '--sort=-committerdate',
  `--count=${MAX_LISTED_REFS}`,
  '--format=%(refname:lstrip=2) %(symref)',
  'refs/heads',
  'refs/remotes',
]

/** Where a repository has its index, from the folder the command runs in. */
export const INDEX_ARGUMENTS = ['rev-parse', '--git-path', 'index']

/** Where a repository has its index and its objects, each on a line of its own; in a worktree the two stand apart. Needs Git 2.31. */
export const PLACES_ARGUMENTS = ['rev-parse', '--path-format=absolute', '--git-path', 'index', '--git-path', 'objects']

/** What differs from the index: changed, deleted and untracked files. A repository inside this one is one entry that ends in `/`. */
export const UNRECORDED_ARGUMENTS = ['ls-files', '--modified', '--others', '--exclude-standard', '--deduplicate', '-z']

/** Makes a tree of the index and prints its hash. In a partial clone some of its files are not there. */
export const WRITE_TREE_ARGUMENTS = [...OWN_INDEX, 'write-tree', '--missing-ok']

/** The newest commits of `HEAD`, each as its full hash, a blank, and its name; an empty answer before the first commit. */
export const COMMITS_ARGUMENTS = [...LOG, '--ignore-missing', `--max-count=${MAX_COMMITS}`, '--format=%H %h %s', 'HEAD', '--']

/** The hash of a tree without files. It writes nothing, and a repository with SHA-256 has another one than most. */
export const EMPTY_TREE_ARGUMENTS = ['hash-object', '-t', 'tree', '/dev/null']

/**
 * Asks for one commit: its full hash, its parents and its name, each on a line of its own.
 *
 * @param picked - The full hash of the one that is wanted. Git passes over one it does not have, and `HEAD` stands first then.
 * @returns Git's arguments; an empty answer before the first commit.
 */
export function commitArguments(picked: string | null): string[] {
  return [...LOG, '--ignore-missing', '--no-walk=unsorted', '--format=%H%n%P%n%h %s', ...(picked === null ? [] : [picked]), 'HEAD', '--']
}

/**
 * Asks for a commit as Git stores it, with its parents also where a shallow clone ends, which `%P` leaves out.
 *
 * @param hash - The commit.
 * @returns Git's arguments.
 */
export function storedCommitArguments(hash: string): string[] {
  return ['cat-file', 'commit', hash]
}

/**
 * Asks whether the repository has a commit with its files.
 *
 * @param hash - The commit.
 * @returns Git's arguments; exit code 1 when it is not there.
 */
export function treeArguments(hash: string): string[] {
  return ['rev-parse', '--verify', '--quiet', `${hash}^{tree}`]
}

/**
 * Asks which of some refs exist, and what a symbolic one leads to.
 *
 * @param refs - Full names, such as `refs/remotes/origin/main`.
 * @returns Git's arguments; the answer has one line for each ref that exists.
 */
export function refsArguments(refs: readonly string[]): string[] {
  return ['for-each-ref', '--format=%(refname) %(symref)', ...refs]
}

/**
 * Asks where the branch left its base.
 *
 * @param ref - The base's full name.
 * @returns Git's arguments; exit code 1 when the two have no commit in common.
 */
export function mergeBaseArguments(ref: string): string[] {
  return ['merge-base', 'HEAD', ref]
}

/**
 * Takes files out of the index of a record.
 *
 * @param paths - The files. One that is not in it is passed over.
 * @returns Git's arguments.
 */
export function leaveOutArguments(paths: readonly string[]): string[] {
  return [...OWN_INDEX, 'update-index', '--force-remove', '--', ...paths]
}

/**
 * Brings the index of a record to the state of the working files.
 *
 * @param leftOut - The files and repositories that stay out.
 * @returns Git's arguments; exit code 1 when a file could not be read, and the others are in.
 */
export function addAllArguments(leftOut: readonly string[]): string[] {
  return [
    ...OWN_INDEX,
    // It would refuse files with two kinds of line ends
    '-c',
    'core.safecrlf=false',
    // The objects are gone with the next turn
    '-c',
    'core.compression=0',
    // All files go into one pack. A file for each takes ten times as long for 10,000
    '-c',
    'core.bigFileThreshold=1',
    'add',
    '--all',
    // Files outside a sparse checkout are files of the turn too
    '--sparse',
    '--ignore-errors',
    '--',
    '.',
    ...leftOut.map(path => `:(exclude,literal)${path}`),
  ]
}

/**
 * Asks for the changed files with their counts. Nothing about context lines here: `-U3` would add every patch to the list.
 *
 * @param compared - As in `Sides`.
 * @param hasRenames - Whether a renamed file is one file, with both its names; else it is a deleted and a new one.
 * @returns Git's arguments.
 */
export function listArguments(compared: readonly string[], hasRenames = true): string[] {
  return [...DIFF, ...(hasRenames ? [] : ['--no-renames']), '--raw', '--numstat', '-z', ...compared, '--']
}

/**
 * Asks for the patches of some of the changed files.
 *
 * @param compared - As in `Sides`.
 * @param files - The files. Of a renamed one Git needs both names, or it calls the file new.
 * @returns Git's arguments.
 */
export function patchArguments(compared: readonly string[], files: readonly Pick<ChangedFile, 'path' | 'oldPath'>[]): string[] {
  const paths = files.flatMap(file => (file.oldPath === null ? [file.path] : [file.oldPath, file.path]))
  return [...DIFF, '--patch', '-U3', '--inter-hunk-context=0', ...compared, '--', ...paths]
}

/**
 * Asks how many lines some files have. Files that Git takes for binary, and empty ones, are left out of the answer.
 *
 * @param where - Where the files stand; `untracked` for those on disk that Git does not track.
 * @param paths - The files.
 * @returns Git's arguments; exit code 1 when no file has a line. In a commit or tree each name has the hash and a colon before it.
 */
export function countArguments(where: NewSide | 'untracked', paths: readonly string[]): string[] {
  const place = where === 'index' ? ['--cached'] : where === 'untracked' ? ['--untracked'] : []
  const tree = typeof where === 'string' ? [] : [where.tree]
  return ['grep', '--no-color', '--no-recurse-submodules', ...place, '--count', '-z', '-I', '-e', '', ...tree, '--', ...paths]
}

/**
 * Asks for a file as Git holds it.
 *
 * @param where - The index, or a commit or tree.
 * @param path - From the top folder.
 * @returns Git's arguments.
 */
export function fileArguments(where: Exclude<NewSide, 'disk'>, path: string): string[] {
  // Without the 0, which is the index outside a conflict, `1:notes.txt` would be `notes.txt` on one side of a conflict
  return ['show', '--no-color', '--no-textconv', `${where === 'index' ? ':0' : where.tree}:${path}`]
}
