import type { EngineInterface, UiScrollInput } from 'claude-code'

import type { Chat } from '../../types'
import { EMPTY_CHAT, changeChat, getChats, getLive } from './chatState'
import { partOfChat } from './partOfChat'
import { scrollPanel } from './scrollPanel'

/** How often, and after how many milliseconds, the view is asked for again while the pane is on its way to the screen. */
const TRIES = { count: 40, everyMs: 25 }

/** What is on the screen; `tabId` is `null` for anything but a side chat. The tabs of each session count from `tab-1`. */
type Shown = { sessionId: string; tabId: string | null }

/** What is on the screen; `undefined` until the panel has said so once since the mod was loaded. */
let shown: Shown | undefined

/**
 * The first row that shows in the side chat, `null` at the end of an earlier part, `undefined` until something has told it since
 * the mod was loaded. `$.state` gets it when the chat is left, since each write there draws the panel again.
 */
let shownTop: number | null | undefined

/**
 * Names the mark at the first row that showed when the chat was left. The drawing puts it there, and the view goes to it:
 * Claude Code scrolls to what is drawn, never to a row by its number.
 *
 * @param tabId - Which chat.
 * @param top - The row.
 * @returns A key of its own for each chat and row, so that the mark of another chat is never taken for it.
 */
export const placeKey = (tabId: string, top: number) => `place-${tabId}-${top}`

/**
 * Notes the first row that shows when nothing else has told it: after a reload of the mod only a drawing knows where the view
 * stands. The drawing of a side chat calls it each time.
 *
 * @param top - The row the pane shows first.
 */
export function noteDrawnTop(top: number): void {
  if (shownTop === undefined) shownTop = top
}

/**
 * Puts the part before the one that shows in its place, with its end on the screen, since one reads on upwards. `Show earlier`
 * runs it.
 *
 * @param $ - The engine interface of a press.
 * @param tabId - Which chat.
 * @param firstBlock - The block the part that shows starts with.
 */
export async function showPartBefore($: EngineInterface, tabId: string, firstBlock: number): Promise<void> {
  // Claude Code does not say which row that is, and it is the end also when the chat shows again
  shownTop = null
  await changeChat($, tabId, () => ({ lastBlock: firstBlock - 1, isFollowing: false }))
  await scrollPanel($, 'end')
}

/**
 * Notes which side chat is on the screen, and puts the view back to where it was when that chat was left: the pane has one
 * place for all tabs, and none after it was hidden. The panel tells it after each press.
 *
 * @param $ - The engine interface of anything but a drawing.
 * @param tabId - The side chat that shows; `null` when something else does, or nothing.
 */
export async function showSideChat($: EngineInterface, tabId: string | null): Promise<void> {
  const sessionId = await $.session.id()
  const left = shown
  const isSameSession = left?.sessionId === sessionId
  if (isSameSession && left.tabId === tabId) return
  const here = { sessionId, tabId }
  shown = here
  // After a reload of the mod the view stands where it stood
  if (left === undefined) return
  const chats = await getChats($)
  // After /resume a chat of the other session can have the id of the one that was left
  if (isSameSession && left.tabId !== null && chats[left.tabId] !== undefined) {
    const top = shownTop
    // The field is gone with the drawing, and starts with what was typed when it comes back
    await changeChat($, left.tabId, chat => ({ top: top === undefined ? chat.top : top, field: chat.draft }))
  }
  // The mod can be turned off while this waits for the pane
  if (tabId !== null) void returnToPlace($, here, tabId, chats[tabId] ?? EMPTY_CHAT).catch(() => undefined)
}

/** Moves the view to the end of a chat or of its part, or to the row where the person was reading, as long as the chat shows. */
async function returnToPlace($: EngineInterface, here: Shown, tabId: string, { isFollowing, top }: Chat): Promise<void> {
  shownTop = top
  for (let count = 0; count < TRIES.count && shown === here; count++) {
    // What is not drawn yet is waited for; only a pane that is not on the screen refuses
    if (await scrollPanel($, isFollowing || top === null ? 'end' : { key: placeKey(tabId, top) })) return
    await $.clock.sleep(TRIES.everyMs)
  }
}

/**
 * Follows the person's scrolling: away from the end the view stays where it is while an answer arrives, and back at the end it
 * goes along again. The `ui.scroll` hook runs it after each move.
 *
 * @param $ - The engine interface.
 * @param move - Where the view is now.
 */
export async function noteScroll($: EngineInterface, move: Pick<UiScrollInput, 'offset' | 'bodyRows' | 'contentRows'>): Promise<void> {
  const tabId = shown?.tabId
  if (tabId === undefined || tabId === null) return
  shownTop = move.offset
  const chat = (await getChats($))[tabId] ?? EMPTY_CHAT
  const { lastBlock, isNewest } = partOfChat(chat, (await getLive($))[tabId]?.text ?? '')
  // The end of an earlier part is not the end of the chat
  const isFollowing = isNewest && move.offset >= move.contentRows - move.bodyRows
  if (isFollowing === chat.isFollowing) return
  // Away from the end the part stays the same too, or a long answer would push what is read off the page
  await changeChat($, tabId, () => ({ isFollowing, lastBlock: isFollowing ? null : lastBlock }))
  // Only a move to `end` keeps the view there while the chat grows
  if (isFollowing) await scrollPanel($, 'end')
}
