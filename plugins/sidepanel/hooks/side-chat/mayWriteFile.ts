import type { EngineInterface } from 'claude-code'

/** The real paths of temporary folders; {@link lockWrites} opens the same ones to commands on macOS. */
const TEMPORARY = /^\/(private\/)?(tmp|var\/folders)\//

/** A web page, which skills such as `/learn-html` make for the person to read. */
const PAGE = /\.html?$/i

/** The pages side chats saved outside temporary folders, by their real paths. They can correct these. */
const ownPages = new Set<string>()

/**
 * Tells whether a side chat may write a file with `Write` or `Edit`.
 *
 * The check of `registerWithoutFileChanges` asks it. A skill keeps its own files in temporary folders, and can save a new page
 * elsewhere too. The files of the project are closed to it, and so are every other Git repository and the pages the person has.
 *
 * @param path - The path as the call names it.
 * @returns `false` also when it cannot be told where the path leads.
 *
 * @example
 * await mayWriteFile($, '/tmp/notes.json') // => true
 * await mayWriteFile($, '/Users/me/Documents/page.html') // => true, as long as no such file is there
 * await mayWriteFile($, '/Users/me/app/index.html') // => false, as `/Users/me/app` is the project or has a `.git`
 */
export async function mayWriteFile($: EngineInterface, path: string): Promise<boolean> {
  const file = await realPathOf($, path)
  const root = await realPathOf($, await $.session.root())
  if (file === undefined || root === undefined || file.startsWith(`${root}/`)) return false
  if (await isInRepository($, file)) return false
  if (TEMPORARY.test(file)) return true
  if (!PAGE.test(file)) return false
  // A page that is there and not a side chat's own is the person's
  if (!(await $.fs.exists(file))) ownPages.add(file)
  return ownPages.has(file)
}

/**
 * Follows the links in a path. The file and the folders over it need not be there yet: `Write` makes them.
 *
 * @returns The path without links, or `undefined` for one that leads nowhere or climbs with `..`.
 */
async function realPathOf($: EngineInterface, path: string): Promise<string | undefined> {
  if (!path.startsWith('/') || path.split('/').some(name => name === '..' || name === '.')) return undefined
  // From the file up to the first folder that is there; what is missing below it can hold no link
  for (let there = path; there !== ''; there = there.slice(0, there.lastIndexOf('/'))) {
    const found = await statOf($, there)
    if (found !== undefined) return found.realPath === undefined ? undefined : found.realPath + path.slice(there.length)
  }
  return undefined
}

/** What lies at a path, or `undefined` when nothing does. */
async function statOf($: EngineInterface, path: string): Promise<{ realPath?: string } | undefined> {
  try {
    return await $.fs.stat(path, { resolve: true })
  } catch (error) {
    // Any other failure leaves open what lies there, and the check refuses
    if (/ failed: ENOENT$/.test(String(error))) return undefined
    throw error
  }
}

/** Whether a folder over the file is a Git repository or one of its worktrees. */
async function isInRepository($: EngineInterface, file: string): Promise<boolean> {
  for (let folder = file.slice(0, file.lastIndexOf('/')); folder !== ''; folder = folder.slice(0, folder.lastIndexOf('/'))) {
    if (await $.fs.exists(`${folder}/.git`)) return true
  }
  return false
}
