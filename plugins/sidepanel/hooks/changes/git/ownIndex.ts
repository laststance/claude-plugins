import type { EngineInterface } from 'claude-code'

/**
 * Makes a temporary folder that only this user can read, for an index of the mod's own: that of one reading, or of the record of a
 * turn. {@link removeFolder} has to follow.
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
 * Copies a repository's index into a folder, as `index`, with its time, by which Git knows the files it has to look into.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @param index - Where its index is, from there.
 * @param folder - From {@link makeFolder}.
 * @returns Whether it is copied. Before the first `git add` there is none.
 */
export async function copyIndex($: EngineInterface, top: string, index: string, folder: string): Promise<boolean> {
  const copied = await $.process.run(['cp', '-p', index, `${folder}/index`], { cwd: top }).catch(() => null)
  return copied?.exitCode === 0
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
