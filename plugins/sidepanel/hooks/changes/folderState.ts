import type { FolderEntry, KnownFiles } from './git/listFiles'
import type { Diff } from './types'

/** Why Git could not give a list; it stands in the place of the list until the next one is there. */
export type ListFailure = { reason: string }

/** What was read for `All files` and for the menu of the base. */
type Lists = {
  folders: ReadonlyMap<string, readonly FolderEntry[] | ListFailure>
  known: KnownFiles | ListFailure | null
  bases: readonly string[] | ListFailure | null
}

/** What one list is asked for under: a folder, every file for the filter, or the bases. */
export type ListId = `folder ${string}` | 'known' | 'bases'

/** It stays in memory: a repository can have a hundred thousand files. */
let lists: Lists = { folders: new Map(), known: null, bases: null }

/** What was asked for since the last reading of Git, so that each drawing does not ask again. */
const asked = new Set<ListId>()

/** The reading it was asked for. Files may have come and gone with another one; what was read shows until the new lists are there. */
let askedFor: Diff | null = null

/**
 * Gives what was read so far.
 *
 * @returns A value that never changes; each list that arrives makes a new one.
 */
export function getLists(): Lists {
  return lists
}

/**
 * Keeps a list that arrived; `loadLists` calls it.
 *
 * @param change - The part that is new.
 */
export function setLists(change: Partial<Lists>): void {
  lists = { ...lists, ...change }
}

/**
 * Finds the lists nobody has read since the last reading of Git.
 *
 * @param ids - Those that show.
 * @param diff - The reading that shows.
 */
export function findMissing(ids: readonly ListId[], diff: Diff | null): ListId[] {
  if (askedFor !== diff) asked.clear()
  askedFor = diff
  return ids.filter(id => !asked.has(id))
}

/**
 * Has Git asked for the branches again if it could not give them; a press that opens their menu runs it.
 */
export function askForBasesAgain(): void {
  if (lists.bases === null || !('reason' in lists.bases)) return
  setLists({ bases: null })
  asked.delete('bases')
}

/**
 * Notes that lists are read now, or that they have to be asked for again.
 *
 * @param ids - Which ones.
 * @param isAsked - False when what was read could not be shown.
 */
export function markAsked(ids: readonly ListId[], isAsked: boolean): void {
  for (const id of ids) {
    if (isAsked) asked.add(id)
    else asked.delete(id)
  }
}
