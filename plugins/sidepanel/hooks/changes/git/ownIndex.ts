import type { EngineInterface } from 'claude-code'

import { PLACES_ARGUMENTS } from './gitArguments'
import { runGit } from './runGit'

/** Where a repository has its index and its objects. */
type Places = { index: string; objects: string }

/**
 * Looks up where a repository has its index and its objects.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 */
export async function findPlaces($: EngineInterface, top: string): Promise<Places> {
  const [index = '', objects = ''] = (await runGit($, top, PLACES_ARGUMENTS)).stdout.split('\n')
  return { index, objects }
}

/**
 * Makes a temporary folder that only this user can read, for an index of the mod's own. {@link removeFolder} has to follow.
 *
 * @param $ - The engine interface.
 * @returns Its path.
 * @throws When the system makes none, with its reason.
 */
export async function makeFolder($: EngineInterface): Promise<string> {
  const { exitCode, stdout, stderr } = await $.process.run(['mktemp', '-d'])
  if (exitCode !== 0) throw new Error(stderr.trim() || 'mktemp failed')
  return stdout.replace(/\n$/, '')
}

/**
 * Copies a repository's index into a folder, where Git may write it: `git diff` notes the new times of files that were only touched,
 * and locks the index for it, also with `GIT_OPTIONAL_LOCKS=0`. In the repository a `git commit` of that moment would fail.
 *
 * @param $ - The engine interface.
 * @param index - From {@link findPlaces}.
 * @param folder - From {@link makeFolder}.
 * @returns What Git needs in its environment to go by the copy.
 * @throws When the copy fails. Without it Git would take every file for deleted.
 */
export async function copyIndex($: EngineInterface, index: string, folder: string): Promise<{ GIT_INDEX_FILE: string }> {
  const copy = `${folder}/index`
  // With its time, by which Git knows the files it has to look into
  const { exitCode, stderr } = await $.process.run(['cp', '-p', index, copy], { env: { LC_ALL: 'C' } })
  // Before the first `git add` there is none, and Git does without
  if (exitCode !== 0 && !stderr.includes('No such file')) throw new Error(stderr.trim() || 'cp failed')
  return { GIT_INDEX_FILE: copy }
}

/**
 * Deletes a folder of {@link makeFolder}. One that stays is taken by the system, as anything in the temporary folder.
 *
 * @param $ - The engine interface.
 * @param folder - Its path.
 */
export async function removeFolder($: EngineInterface, folder: string): Promise<void> {
  await $.process.run(['rm', '-rf', folder]).catch(() => undefined)
}
