import type { Panel, Tab } from '../../types'
import { EMPTY_PANEL } from './panelState'

/**
 * Checks tabs that come from the store, which a person can edit and another version can have written.
 *
 * @param value - What was kept, unchecked.
 * @returns The tabs that make sense, closed; the panel opens only when the person asks. Without any it is the empty panel. The
 * number of a closed tab is not given again, since Claude Code can still hold what was typed under it.
 * @example
 * readPanel({ tabs: 'x' }) // => EMPTY_PANEL
 */
export function readPanel(value: unknown): Panel {
  const kept = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof Panel, unknown>>
  const tabs = (Array.isArray(kept.tabs) ? kept.tabs : []).flatMap(readTab)
  const numbers = tabs.map(tab => Number(tab.id.slice('tab-'.length)))
  const keptNumber = Number.isSafeInteger(kept.nextNumber) ? Number(kept.nextNumber) : 1
  const nextNumber = Math.max(keptNumber, ...numbers.map(number => number + 1))
  const active = tabs.find(tab => tab.id === kept.activeId) ?? tabs.at(-1)
  return { ...EMPTY_PANEL, tabs, activeId: active?.id ?? '', nextNumber }
}

/** Reads one tab; an unusable one is left out. Nothing runs after a restart, so no tab is busy. */
function readTab(value: unknown): Tab[] {
  const tab = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof Tab, unknown>>
  if (typeof tab.id !== 'string' || !/^tab-\d+$/.test(tab.id) || typeof tab.title !== 'string') return []
  if (tab.tool !== null && tab.tool !== 'changes' && tab.tool !== 'side-chat') return []
  return [{ id: tab.id, tool: tab.tool, title: tab.title, isBusy: false }]
}
