import type { EngineInterface } from 'claude-code'

import { readChangesView } from './changes/readChangesView'
import { changeView } from './changes/viewState'
import { viewToKeep } from './changes/viewToKeep'
import { KEEP_EVERY_MS, MAX_KEPT_SESSIONS, STORE_BYTES } from './panel/constants'
import { isPaneOpen } from './panel/isPaneOpen'
import { movePanel } from './panel/movePanel'
import { changePanel, getPanel } from './panel/panelState'
import { readPanel } from './panel/readPanel'
import { getChats, getLive } from './side-chat/chatState'
import { chatsToKeep, restoreChats } from './side-chat/keptChats'
import { bytesOf } from './utils/bytesOf'
import { takeChange } from './utils/changeMark'

/** What the store holds for one session. Another version of the mod that changes it raises `version`. */
type Kept = { version: 1; savedAt: number; tabs: unknown; changes: unknown; chats: unknown }

/** What the keys in the store begin with; the session's id follows. */
const KEY_PREFIX = 'session:'

/**
 * The session the tabs in memory belong to. None until they were read, and none between two sessions, while Claude Code empties
 * `$.state`: nothing empty, and no tab of the next session, may be kept over them.
 */
let boundSession: string | undefined

/** The session whose panel the store could not give; what is there stays, and the panel of this session is not kept over it. */
let unreadSession: string | undefined

/**
 * Brings back the panel of a session, or an empty one; runs when a session starts and when another one is opened.
 *
 * @param $ - The engine interface.
 * @param sessionId - The session that runs now.
 */
export async function restorePanel($: EngineInterface, sessionId: string): Promise<void> {
  const read = await $.store.get(`${KEY_PREFIX}${sessionId}`).then(
    value => ({ value: value as Partial<Kept> | undefined }),
    () => null,
  )
  const value = read?.value
  // Another version's value, or one that somebody edited into something else
  const kept: Partial<Kept> = value?.version === 1 ? value : {}
  const restored = readPanel(kept.tabs)
  const isOpen = await isPaneOpen($)
  // An open panel asks what is wanted when the session had no tabs
  await changePanel($, () => (isOpen ? movePanel(restored, { kind: 'open' }) : restored))
  await changeView($, () => readChangesView(kept.changes))
  await restoreChats(
    $,
    kept.chats,
    restored.tabs.filter(tab => tab.tool === 'side-chat').map(tab => tab.id),
  )
  unreadSession = read === null ? sessionId : undefined
  boundSession = sessionId
}

/**
 * Takes the panel in memory for this session's without reading the store; runs after a reload of the mod, and after the plugin
 * was off, which both leave `$.state` as it was.
 *
 * @param $ - The engine interface.
 * @param sessionId - The session that runs now.
 */
export async function takePanel($: EngineInterface, sessionId: string): Promise<void> {
  const isOpen = await isPaneOpen($)
  await changePanel($, panel => (isOpen ? panel : movePanel(panel, { kind: 'hide' })))
  // An update of the plugin reloads the mod too, and the version before did not know every field
  await changeView($, readChangesView)
  boundSession = sessionId
}

/**
 * Tells whether the panel in memory belongs to a session.
 *
 * @returns False from the end of a session until {@link restorePanel}.
 */
export function isPanelBound(): boolean {
  return boundSession !== undefined
}

/**
 * Keeps the panel for the last time in its session; runs when the session ends. What changes from here on belongs to another
 * one.
 *
 * @param $ - The engine interface.
 */
export async function partWithPanel($: EngineInterface): Promise<void> {
  await keepPanel($)
  boundSession = undefined
}

/**
 * Keeps the panel for the session it belongs to. Runs within a second of a change, before another session is opened, and when
 * the session ends. A write that fails changes nothing on the screen, and the next change tries again.
 *
 * @param $ - The engine interface.
 */
export async function keepPanel($: EngineInterface): Promise<void> {
  const sessionId = boundSession
  if (sessionId === undefined || sessionId === unreadSession) return
  const panel = await getPanel($)
  const kept: Kept = {
    version: 1,
    savedAt: await $.clock.now(),
    tabs: panel,
    changes: await viewToKeep($),
    chats: chatsToKeep(await getChats($), await getLive($)),
  }
  // Another session can have begun while this one was read, and then the two are mixed
  if (boundSession !== sessionId) return
  const key = `${KEY_PREFIX}${sessionId}`
  // A session without the panel would take the place of one with chats. One whose tabs were all closed has its place already
  if (panel.tabs.length === 0 && !(await $.store.keys().catch((): string[] => [])).includes(key)) return
  const isKept = await writeKept($, key, kept)
  await dropOldest($, key, bytesOf(kept), isKept)
  if (!isKept) await writeKept($, key, kept)
}

/** Writes one session's panel, unless the store is full or another session holds it. */
async function writeKept($: EngineInterface, key: string, kept: Kept): Promise<boolean> {
  return await $.store.set(key, kept).then(
    () => true,
    () => false,
  )
}

/**
 * Keeps the panel from now on, a second after it changed at the latest; runs once at the start and after each reload of the
 * mod, which stops the timer of the old copy.
 *
 * @param $ - The engine interface.
 */
export function startKeeping($: EngineInterface): void {
  $.clock.every(KEEP_EVERY_MS, async () => {
    if (takeChange()) await keepPanel($)
  })
}

/**
 * Removes the sessions that were kept longest ago: those above the number that is kept, and, after a write that failed, as many
 * as make room in a full store. {@link keepPanel} runs it.
 *
 * @param $ - The engine interface.
 * @param key - The session that is kept now, which stays.
 * @param bytes - What it takes.
 * @param isKept - Whether it is in the store.
 */
async function dropOldest($: EngineInterface, key: string, bytes: number, isKept: boolean): Promise<void> {
  const others = (await $.store.keys().catch(() => [])).filter(other => other.startsWith(KEY_PREFIX) && other !== key)
  if (isKept && others.length < MAX_KEPT_SESSIONS) return
  // One that cannot be read now is not known to be old
  const sized = (await Promise.all(others.map(other => sizeUp($, other)))).flatMap(other => other ?? [])
  const newestFirst = sized.sort((left, right) => right.savedAt - left.savedAt)
  const total = newestFirst.reduce((sum, other) => sum + other.bytes, bytes)
  // A write can also fail because another session holds the store, and then nothing has to go
  const limit = isKept || total <= STORE_BYTES.full ? Infinity : STORE_BYTES.left
  // One session too large for the store would not fit without the others either
  if (bytes > limit) return
  let used = bytes
  for (const [index, other] of newestFirst.entries()) {
    used += other.bytes
    // Unless another terminal has kept it again since
    if (index >= MAX_KEPT_SESSIONS - 1 || used > limit) await $.store.delete(other.key, { ifVersion: other.version }).catch(() => undefined)
  }
}

/** Reads when a session was kept and how much it takes. */
async function sizeUp($: EngineInterface, key: string): Promise<{ key: string; version: number; savedAt: number; bytes: number } | null> {
  const read = await $.store.get(key, { isVersioned: true }).catch(() => null)
  if (read === null) return null
  const kept = read.value as Partial<Kept> | undefined
  return { key, version: read.version, savedAt: Number(kept?.savedAt) || 0, bytes: bytesOf(kept) }
}
