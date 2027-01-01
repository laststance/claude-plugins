import { cellsOf } from '../utils/cellsOf'
import { cutToCells } from '../utils/cutToCells'
import { visibleText } from '../utils/visibleText'
import { SHORT_TITLE_CELLS } from './constants'

/** A tab as the strip gets it. */
type TabInput = { id: string; icon: string; title: string; isBusy: boolean }

/** A tab as the strip draws it. */
export type TabCell = TabInput & { isActive: boolean }

/** The cells between two tabs. */
const GAP = 2

/** An icon is one cell; a title stands one cell after it. A spinner keeps that blank without a title too. */
const widthOf = (tab: TabCell) => 1 + (tab.title === '' && !tab.isBusy ? 0 : 1 + cellsOf(tab.title)) + (tab.isActive ? 2 : 0)

/**
 * Counts the cells a row of tabs takes, which is where `+` stands.
 *
 * @param tabs - The tabs as they are drawn.
 * @returns The cells, the gap after each tab included.
 */
export const cellsOfTabs = (tabs: readonly TabCell[]) => tabs.reduce((sum, tab) => sum + widthOf(tab) + GAP, 0)

/**
 * Fits the tabs into the strip, so that the tab that shows, `+` and `⤢` are always there; the panel's drawing calls it.
 *
 * @param tabs - All tabs, in order.
 * @param activeId - The one that shows.
 * @param cells - The cells for tabs alone, without `+` and `⤢`.
 * @returns The tabs to draw. With too little room the titles of the others are cut to 8 cells, then to the icon; then the
 *   tabs farthest from the active one are left out; then the active title is cut.
 * @example
 * layoutTabs([{ id: 'tab-1', icon: '±', title: 'Changes', isBusy: false }], 'tab-1', 40)
 * // => [{ id: 'tab-1', icon: '±', title: 'Changes', isBusy: false, isActive: true }]
 */
export function layoutTabs(tabs: readonly TabInput[], activeId: string, cells: number): TabCell[] {
  const full = tabs.map((tab): TabCell => ({ ...tab, title: visibleText(tab.title).replaceAll('\n', ' '), isActive: tab.id === activeId }))
  if (cellsOfTabs(full) <= cells) return full

  const cut = (width: number) => full.map(tab => (tab.isActive ? tab : { ...tab, title: cutToCells(tab.title, width) }))
  const short = cut(SHORT_TITLE_CELLS)
  if (cellsOfTabs(short) <= cells) return short

  const shown = cut(0)
  // The active tab keeps its `×` and at least a few letters, so its neighbours go first
  while (shown.length > 1 && cellsOfTabs(shown) > cells) {
    const activeIndex = shown.findIndex(tab => tab.isActive)
    const isLeftFarther = activeIndex > shown.length - 1 - activeIndex
    if (isLeftFarther) shown.shift()
    else shown.pop()
  }
  const excess = cellsOfTabs(shown) - cells
  return shown.map(tab => (tab.isActive && excess > 0 ? { ...tab, title: cutToCells(tab.title, cellsOf(tab.title) - excess) } : tab))
}
