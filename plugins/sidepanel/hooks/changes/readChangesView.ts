import type { ChangesLayout, ChangesView } from '../../types'
import { SCOPES } from './layout/scopeNames'
import { FIRST_VIEW } from './viewState'

/** A full hash, of SHA-1 or SHA-256. Git gets it as an argument, so nothing else may stand in its place. */
const HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/**
 * Checks what was kept of Changes, which a person can edit and another version can have written.
 *
 * @param value - What was kept, unchecked.
 * @returns The view; a field that does not fit has its first value. No menu is open, and the diff is read again.
 * @example
 * readChangesView({ style: 'split', diffTop: 'x' }) // => { ...FIRST_VIEW, style: 'split' }
 */
export function readChangesView(value: unknown): ChangesView {
  const kept = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof ChangesView, unknown>>
  const oneOf = <Choice extends string>(field: unknown, choices: readonly Choice[], first: Choice) => choices.find(choice => choice === field) ?? first
  const isTrue = (field: unknown, first: boolean) => (typeof field === 'boolean' ? field : first)
  const textOrNull = (field: unknown) => (typeof field === 'string' ? field : null)
  const texts = (field: unknown) => (Array.isArray(field) ? field.filter(item => typeof item === 'string') : [])
  const row = (field: unknown) => (Number.isSafeInteger(field) ? Math.max(0, Number(field)) : 0)
  return {
    scope: oneOf(kept.scope, SCOPES, FIRST_VIEW.scope),
    base: textOrNull(kept.base),
    commit: typeof kept.commit === 'string' && HASH.test(kept.commit) ? kept.commit : null,
    style: oneOf(kept.style, ['auto', 'unified', 'split'], FIRST_VIEW.style),
    isTreeShown: isTrue(kept.isTreeShown, FIRST_VIEW.isTreeShown),
    isTreeOver: isTrue(kept.isTreeOver, FIRST_VIEW.isTreeOver),
    menu: null,
    menuTop: 0,
    filter: textOrNull(kept.filter) ?? '',
    filterField: textOrNull(kept.filter) ?? '',
    isChangedOpen: isTrue(kept.isChangedOpen, FIRST_VIEW.isChangedOpen),
    isAllOpen: isTrue(kept.isAllOpen, FIRST_VIEW.isAllOpen),
    closedFolders: texts(kept.closedFolders),
    openFolders: texts(kept.openFolders),
    collapsedFiles: texts(kept.collapsedFiles),
    shownLargeFiles: texts(kept.shownLargeFiles),
    markedFile: textOrNull(kept.markedFile),
    diffTop: row(kept.diffTop),
    layout: readLayout(kept.layout),
    reading: 0,
    treeTop: row(kept.treeTop),
    revision: 0,
  }
}

/** Reads the layout `diffTop` counts at; without a width that makes sense the panel takes its own. */
function readLayout(value: unknown): ChangesLayout {
  const kept = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof ChangesLayout, unknown>>
  if (!Number.isSafeInteger(kept.columns) || Number(kept.columns) < 0) return FIRST_VIEW.layout
  return { columns: Number(kept.columns), isWide: kept.isWide === true, isSplit: kept.isSplit === true }
}
