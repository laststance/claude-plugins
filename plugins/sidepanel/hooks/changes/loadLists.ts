import type { EngineInterface } from 'claude-code'

import { getLists, markAsked, setLists } from './folderState'
import type { ListFailure, ListId } from './folderState'
import { listBases } from './git/listBases'
import { listCommits } from './git/listCommits'
import { listFolder, listKnownFiles } from './git/listFiles'
import { reasonOf } from './git/reasonOf'
import { changeView } from './viewState'

/**
 * Reads lists the drawing found missing, and has it drawn again. The drawing asks for it, and two drawings in a row ask for
 * the same lists.
 *
 * @param $ - The engine interface.
 * @param ids - Which lists.
 */
export async function loadLists($: EngineInterface, ids: readonly ListId[]): Promise<void> {
  markAsked(ids, true)
  try {
    await Promise.all(ids.map(id => loadList($, id)))
    await changeView($, view => ({ ...view, revision: view.revision + 1 }))
  } catch (error) {
    // Nobody has seen them: the write was refused, so whoever tries again has to read them again
    markAsked(ids, false)
    throw error
  }
}

/** Reads one list. One that Git cannot give is not asked for again before the next reading, so the reason shows in its place. */
async function loadList($: EngineInterface, id: ListId): Promise<void> {
  const root = await $.session.root()
  const failed = (error: unknown): ListFailure => ({ reason: reasonOf(error) })
  const keep = await readList($, id, failed)
  // The session can have gone to another repository meanwhile, and that one has lists of its own
  if ((await $.session.root()) === root) keep()
}

/** Reads one list and gives what keeps it. */
async function readList($: EngineInterface, id: ListId, failed: (error: unknown) => ListFailure): Promise<() => void> {
  if (id === 'known') {
    const known = await listKnownFiles($).catch(failed)
    return () => setLists({ known })
  }
  if (id === 'bases') {
    const bases = await listBases($).catch(failed)
    return () => setLists({ bases })
  }
  if (id === 'commits') {
    const commits = await listCommits($).catch(failed)
    return () => setLists({ commits })
  }
  const folder = id.slice('folder '.length)
  const entries = await listFolder($, folder).catch(failed)
  return () => setLists({ folders: new Map(getLists().folders).set(folder, entries) })
}
