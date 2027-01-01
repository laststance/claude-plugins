import type { EngineInterface } from 'claude-code'

import { changeView } from '../viewState'
import { reasonOf } from './reasonOf'

/** How long a failure stays on the screen; its reason takes longer to read than the default 4 seconds give. */
const FAILURE_TOAST_MS = 10_000

/** The pull request's address; `null` when there is none, as far as is known. */
let address: string | null = null
/** The folder and the branch `gh` was asked about last. */
let askedFor = ''
/** Whether `gh` is asked again although the branch is the same. */
let isDue = false

/**
 * Gives the address of the branch's pull request, as far as it is known.
 *
 * @returns An `https:` address, or `null`: none, not asked yet, or no `gh` to ask. `Open PR` is dim then.
 */
export function getPullRequest(): string | null {
  return address
}

/** Has the next reading ask `gh` again: when Changes opens, and on `Refresh`. An edit does not, since `gh` goes over the network. */
export function requestPullRequest(): void {
  isDue = true
}

/** Counts the questions to `gh`, so that a slow answer does not replace a newer one. */
let newest = 0

/**
 * Forgets the pull request, when the session has moved out of the repository.
 *
 * @param $ - The engine interface.
 */
export async function forgetPullRequest($: EngineInterface): Promise<void> {
  askedFor = ''
  await showAddress($, null)
}

/**
 * Asks `gh` for the branch's pull request, when that was requested or the branch is another one; every reading calls it and
 * waits for nothing.
 *
 * @param $ - The engine interface.
 * @param top - The top folder of the repository.
 * @param branch - The branch that is checked out.
 */
export async function readPullRequest($: EngineInterface, top: string, branch: string): Promise<void> {
  const asking = `${top}\n${branch}`
  if (asking === askedFor && !isDue) return
  const isOtherBranch = asking !== askedFor
  askedFor = asking
  isDue = false
  if (isOtherBranch) await showAddress($, null)
  const number = ++newest
  const found = await askForAddress($, top)
  // Another branch was checked out meanwhile, or `gh` was asked again
  if (asking === askedFor && number === newest) await showAddress($, found)
}

/**
 * Opens the pull request in the browser; a press on `Open PR` runs it. The outcome is a toast.
 *
 * @param $ - The engine interface.
 */
export async function openPullRequest($: EngineInterface): Promise<void> {
  const opened = address
  if (opened === null) return
  try {
    const { platform } = await $.session.info()
    const program = platform === 'macos' ? 'open' : 'xdg-open'
    const { exitCode, stderr } = await $.process.run([program, opened])
    if (exitCode !== 0) throw new Error(stderr.trim() || `${program} ended with code ${exitCode}`)
    $.ui.toast(`Opened ${opened}`)
  } catch (error) {
    $.ui.toast(`Could not open the pull request: ${reasonOf(error)}`, { timeoutMs: FAILURE_TOAST_MS })
  }
}

/** Runs `gh`. No `gh`, not signed in, no pull request: all the same for the button. */
async function askForAddress($: EngineInterface, top: string): Promise<string | null> {
  try {
    const { stdout } = await $.process.run(['gh', 'pr', 'view', '--json', 'url'], { cwd: top })
    const { url } = JSON.parse(stdout) as { url?: unknown }
    // The address goes to `open`, which starts any program for any other kind of address
    return typeof url === 'string' && URL.canParse(url) && new URL(url).protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

/** Keeps the address and has the button drawn again when it changed. */
async function showAddress($: EngineInterface, next: string | null): Promise<void> {
  if (next === address) return
  address = next
  await changeView($, view => ({ ...view, revision: view.revision + 1 }))
}
