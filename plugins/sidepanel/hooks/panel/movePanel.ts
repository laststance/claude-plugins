import type { Panel, Tab, ToolId } from '../../types'
import { NEW_TAB_TITLE } from './constants'

/** Everything that can happen to the tabs. */
export type PanelMove =
  | { kind: 'open' }
  | { kind: 'hide' }
  | { kind: 'add' }
  /** `isSingle`: the tool has one tab at most, and picking it again goes there. */
  | { kind: 'pick'; id: string; tool: ToolId; title: string; isSingle: boolean }
  | { kind: 'show'; id: string }
  | { kind: 'close'; id: string }
  | { kind: 'name'; id: string; title: string }
  | { kind: 'busy'; id: string; isBusy: boolean }

/**
 * Applies one event to the tabs; the only place that changes them. Every press in the tab strip and on the `New tab` page,
 * and a tool that names its tab, comes through here.
 *
 * @param panel - The tabs as they are.
 * @param move - What happened.
 * @returns The tabs after it; the same object when nothing changed, as for a tab that is gone by then.
 * @example
 * movePanel(EMPTY_PANEL, { kind: 'open' })
 * // => { isOpen: true, tabs: [{ id: 'tab-1', tool: null, title: 'New tab', isBusy: false }], activeId: 'tab-1', nextNumber: 2 }
 */
export function movePanel(panel: Panel, move: PanelMove): Panel {
  switch (move.kind) {
    case 'open':
      // What was left stays; only a panel without tabs asks what is wanted
      return panel.tabs.length === 0 ? { ...addTab(panel), isOpen: true } : { ...panel, isOpen: true }
    case 'hide':
      return { ...panel, isOpen: false }
    case 'add':
      return addTab(panel)
    case 'pick':
      return pickTool(panel, move)
    case 'show':
      return hasTab(panel, move.id) ? { ...panel, activeId: move.id } : panel
    case 'close':
      return closeTab(panel, move.id)
    case 'name':
      return changeTab(panel, move.id, { title: move.title })
    case 'busy':
      return changeTab(panel, move.id, { isBusy: move.isBusy })
  }
}

/** Whether the tab is still there: an answer can arrive after its tab was closed. */
const hasTab = (panel: Panel, id: string) => panel.tabs.some(tab => tab.id === id)

/** Puts a `New tab` at the end and shows it. */
function addTab(panel: Panel): Panel {
  const tab: Tab = { id: `tab-${panel.nextNumber}`, tool: null, title: NEW_TAB_TITLE, isBusy: false }
  return { ...panel, tabs: [...panel.tabs, tab], activeId: tab.id, nextNumber: panel.nextNumber + 1 }
}

/** Gives the tab to the tool, or goes to the tab a single tool has already, which uses up the `New tab` page. */
function pickTool(panel: Panel, { id, tool, title, isSingle }: Extract<PanelMove, { kind: 'pick' }>): Panel {
  // The second press of a double click comes when the page is gone already
  if (panel.tabs.find(tab => tab.id === id)?.tool !== null) return panel
  const opened = isSingle ? panel.tabs.find(tab => tab.tool === tool) : undefined
  if (opened !== undefined) return { ...panel, tabs: panel.tabs.filter(tab => tab.id !== id), activeId: opened.id }
  return changeTab(panel, id, { tool, title })
}

/** Takes the tab out; the one after it shows, else the one before. Without any tab left the panel hides. */
function closeTab(panel: Panel, id: string): Panel {
  const index = panel.tabs.findIndex(tab => tab.id === id)
  if (index === -1) return panel
  const tabs = panel.tabs.filter(tab => tab.id !== id)
  const neighbour = tabs[index] ?? tabs[index - 1]
  if (neighbour === undefined) return { ...panel, tabs, activeId: '', isOpen: false }
  return { ...panel, tabs, activeId: panel.activeId === id ? neighbour.id : panel.activeId }
}

/** Changes fields of one tab. */
function changeTab(panel: Panel, id: string, change: Partial<Tab>): Panel {
  if (!hasTab(panel, id)) return panel
  return { ...panel, tabs: panel.tabs.map(tab => (tab.id === id ? { ...tab, ...change } : tab)) }
}
