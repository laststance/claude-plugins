import type { EngineInterface, On } from 'claude-code'

import { PANE_ID } from '../panel/constants'
import { isPaneShown } from '../panel/isPaneShown'
import { getPanel } from '../panel/panelState'
import { registerGit } from './git/registerGit'
import { isCovered } from './isCovered'
import { scrollChanges } from './scrollChanges'
import { toggleWrap } from './toggleWrap'
import { changeView, getView } from './viewState'

/** Whether the Changes tab is the one that shows; the other tools scroll and take keys by themselves. */
async function isChangesShown($: EngineInterface): Promise<boolean> {
  const { isOpen, tabs, activeId } = await getPanel($)
  return isOpen && tabs.some(tab => tab.id === activeId && tab.tool === 'changes')
}

/**
 * Adds the hooks Changes needs beside its drawing; {@link register} calls it once at load.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 */
export function registerChanges(on: On): void {
  registerGit(on)

  on('ui.scroll', { requestId: PANE_ID }, async ($, e, next) => {
    if (!(await isChangesShown($))) return next(e)
    await scrollChanges($, e)
    return {}
  })

  on('ui.key', { key: 'escape' }, async ($, e, next) => {
    // A click opens the tree and leaves the keys with the prompt, so Esc comes from there too
    const isOurs = e.requestId === PANE_ID || e.component === 'Prompt'
    if (!isOurs || !(await isChangesShown($)) || !isCovered(await getView($))) return next(e)
    // The tab of another pane can stand before the panel. Asked last, since nearly every Esc ends above
    if (!(await isPaneShown($))) return next(e)
    // This Esc closes what lies over the diff; the next one does what it does without the panel
    await changeView($, view => ({ ...view, menu: null, isTreeOver: false }))
    return {}
  })

  on('ui.key', { component: 'Pane', requestId: PANE_ID, key: ['up', 'down'] }, async ($, e, next) => {
    if (e.ctrl || e.shift || e.meta || !(await isChangesShown($))) return next(e)
    // Claude Code scrolls a pane by arrows only when its tree is longer than the pane, and this one never is
    await scrollChanges($, { by: e.key === 'up' ? -1 : 1 })
    return {}
  })

  on('ui.message', { component: 'Pane', requestId: PANE_ID }, async ($, e, next) => {
    if (e.data === 'down') await toggleWrap($, e.element)
    return next(e)
  })
}
