import type { ChangedFile } from '../types'

/** What the first 50 branches are taken from: a remote's `HEAD` is no branch, and each remote can have one. */
const MAX_LISTED_REFS = 100

/**
 * What a person's own settings could change in a diff: colours, prefixes, context, other programs. Each is set here, so a
 * diff reads the same in every repository.
 */
const DIFF = [
  '-c',
  'core.quotePath=false',
  // Off, it lists files that were only touched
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
 * Asks for the changed files with their counts. Nothing about context lines here: `-U3` would add every patch to the list.
 *
 * @param compared - A commit, `--ours` for the index with the files on disk, `--cached` for `HEAD` with the index.
 * @returns Git's arguments.
 */
export function listArguments(compared: string): string[] {
  return [...DIFF, '--raw', '--numstat', '-z', compared, '--']
}

/**
 * Asks for the patches of some of the changed files.
 *
 * @param compared - As in {@link listArguments}.
 * @param files - The files. Of a renamed one Git needs both names, or it calls the file new.
 * @returns Git's arguments.
 */
export function patchArguments(compared: string, files: readonly Pick<ChangedFile, 'path' | 'oldPath'>[]): string[] {
  const paths = files.flatMap(file => (file.oldPath === null ? [file.path] : [file.oldPath, file.path]))
  return [...DIFF, '--patch', '-U3', '--inter-hunk-context=0', compared, '--', ...paths]
}

/**
 * Asks how many lines some files have. Files that Git takes for binary, and empty ones, are left out of the answer.
 *
 * @param where - `--cached` for the index, `--untracked` for files on disk Git does not track, `null` for tracked ones on disk.
 * @param paths - The files.
 * @returns Git's arguments; exit code 1 when no file has a line.
 */
export function countArguments(where: '--cached' | '--untracked' | null, paths: readonly string[]): string[] {
  return ['grep', '--no-color', '--no-recurse-submodules', ...(where === null ? [] : [where]), '--count', '-z', '-I', '-e', '', '--', ...paths]
}

/**
 * Asks for a file as it stands in the index.
 *
 * @param path - From the top folder.
 * @returns Git's arguments.
 */
export function indexFileArguments(path: string): string[] {
  // Without the 0, which is the index outside a conflict, `1:notes.txt` would be `notes.txt` on one side of a conflict
  return ['show', '--no-color', '--no-textconv', `:0:${path}`]
}
