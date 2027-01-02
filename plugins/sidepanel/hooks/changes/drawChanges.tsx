import type { Elements, EngineInterface } from 'claude-code'

import type { ChangesView } from '../../types'
import { afterDrawing } from '../utils/afterDrawing'
import { adoptHeldDiff, hasHeldDiff } from './adoptDiff'
import { clampTop } from './clampTop'
import { diffIn, getReading } from './diffState'
import { drawDiff } from './draw/drawDiff'
import { drawMenu, placeMenu } from './draw/drawMenu'
import type { MenuEntry } from './draw/drawMenu'
import { drawFilter, drawScope, drawScopeTips } from './draw/drawScope'
import { drawTree } from './draw/drawTree'
import { drawWords } from './draw/drawWords'
import { fitWidth } from './fitWidth'
import { findMissing, getLists } from './folderState'
import type { ListFailure, ListId } from './folderState'
import { readOwed } from './git/reading'
import { giveFilterField } from './giveFilterField'
import { isCovered } from './isCovered'
import { layoutScope } from './layout/layoutScope'
import type { TreeRow } from './layout/layoutTree'
import { partsOf } from './layout/layoutWidth'
import { layoutWords, NO_REPOSITORY } from './layout/layoutWords'
import { scopeInput } from './layout/scopeInput'
import { SCOPES } from './layout/scopeNames'
import { visibleName } from './layout/visibleName'
import { loadLists } from './loadLists'
import { findUnsearched, locateContexts } from './locateContexts'
import { getPlace, setPlace } from './placeState'
import { rowsOf } from './rowsOf'
import { treeOf } from './treeOf'
import type { Diff } from './types'
import { changeView, getView } from './viewState'

/** The cells a tool has under the tab strip. */
type Room = { columns: number; rows: number }

/** The rows of the tree over the diff that are not files: its border and the filter field. */
const COVER_FRAME = 3

/**
 * Draws the Changes tab; the panel's drawing calls it while that tab shows. It draws the rows that fit and no others, and
 * fills the room exactly, or Claude Code would scroll the pane itself.
 *
 * @param $ - The engine interface of the drawing, so it reads and never writes. What it finds missing it asks for through the
 *   clock.
 * @param elements - The terminal's elements.
 * @param room - The cells there are.
 */
export async function drawChanges($: EngineInterface, elements: Elements['terminal'], room: Room) {
  const { Box, Text } = elements
  const kept = await getView($)
  const reading = getReading(kept)
  const { status } = reading
  // At another width the first row is another one. This drawing has it already, and then it is written
  const view = fitWidth(kept, room.columns)
  // A row of the last session counts at the width it was kept with, so that width stays until its diff is there
  const isRowWaiting = status.kind === 'loading' && kept.diffTop > 0
  if (view !== kept && !isRowWaiting) afterDrawing($, () => changeView($, now => fitWidth(now, room.columns)))

  await readOwed($)
  if (status.kind === 'no-repository') return drawWords($, elements, NO_REPOSITORY, room.columns)

  const diff = diffIn(reading)
  const words = layoutWords(status)
  const { isWide } = view.layout
  const { margin, diffColumns, treeColumns } = partsOf(view)
  const bodyTop = (isWide ? 2 : 1) + words.above.length
  const bodyRows = Math.max(1, room.rows - bodyTop)
  const rows = rowsOf(view, reading)
  const top = clampTop(view.diffTop, rows.length, bodyRows)

  const tree = treeOf(view)
  const isTreeOver = !isWide && view.isTreeOver
  const treeRows = isTreeOver ? Math.max(1, Math.min(tree.length, bodyRows - COVER_FRAME)) : bodyRows
  const treeTop = clampTop(view.treeTop, tree.length, treeRows)
  const treeDrawing = { rows: tree, top: treeTop, height: treeRows, marked: view.markedFile, isFiltered: view.filter.trim() !== '' }

  // One that could not be read has no name yet, and its menu is the way to another one
  const unreadCommit = status.kind === 'failed' ? (view.commit?.slice(0, 7) ?? 'HEAD') : null
  const input = scopeInput(view.scope, diff, reading.changedNow, isWide, unreadCommit)
  const scope = layoutScope(room.columns - margin, input)
  const entries = entriesOf(view, diff)
  const menu = view.menu === null ? null : placeMenu(entries, room, margin + (view.menu === 'scope' ? 0 : scope.baseLeft))

  // After a reload of the mod nobody knows whether the filter field is a new one
  if (getPlace() === null) afterDrawing($, () => giveFilterField($))
  setPlace({ bodyTop, bodyRows, treeRows, coverRows: isTreeOver ? treeRows + COVER_FRAME : 0, menu })
  if (hasHeldDiff() && !isCovered(view)) afterDrawing($, () => adoptHeldDiff($))
  const bars = findUnsearched(rows.slice(Math.max(0, top - bodyRows), top + 2 * bodyRows), reading.memories)
  const sides = diff?.sides ?? null
  if (bars.length > 0 && sides !== null) afterDrawing($, () => locateContexts($, sides, bars))
  const lists = findMissing(shownLists(view, isTreeOver || treeColumns > 0 ? tree : []), diff)
  if (lists.length > 0) afterDrawing($, () => loadLists($, lists))

  return (
    <Box flexDirection="column" width={room.columns} height={room.rows}>
      {await drawScope($, elements, { view, diff, isRefreshing: status.kind === 'ready' && status.isRefreshing, columns: room.columns, input, layout: scope })}
      {words.above.map(row => drawWords($, elements, row, room.columns))}
      <Box height={bodyRows}>
        <Box width={diffColumns + margin} paddingLeft={margin}>
          {words.instead === null ? drawDiff($, elements, rows, top, { columns: diffColumns, rows: bodyRows }) : drawWords($, elements, words.instead, diffColumns)}
        </Box>
        {treeColumns === 0 ? null : (
          <Box width={treeColumns}>
            <Text color="promptBorder">{Array.from({ length: bodyRows }, () => '│').join('\n')}</Text>
            <Box flexDirection="column">
              {drawTree($, elements, { ...treeDrawing, columns: treeColumns - 1, step: 1 })}
            </Box>
          </Box>
        )}
      </Box>
      {isTreeOver ? (
        <Box position="absolute" top={bodyTop} left={0} width={room.columns} flexDirection="column" borderStyle="round" borderColor="promptBorder">
          <Box height={1}>
            {/* An empty field draws nothing, and the diff would show through */}
            <Box position="absolute" top={0} left={0}>
              <Text>{' '.repeat(room.columns - 2)}</Text>
            </Box>
            <Text color="inactive">⌕ </Text>
            {await drawFilter($, elements, view.filterField, room.columns - 4)}
          </Box>
          {drawTree($, elements, { ...treeDrawing, columns: room.columns - 2, step: 2 })}
        </Box>
      ) : null}
      {menu === null ? null : drawMenu($, elements, entries, clampTop(view.menuTop, entries.length, menu.rows), menu)}
      {drawScopeTips(elements, { view, diff, input })}
    </Box>
  )
}

/** Lists what the open menu offers, or says why there is nothing to pick. */
function entriesOf(view: ChangesView, diff: Diff | null): MenuEntry[] {
  const { bases, commits } = getLists()
  switch (view.menu) {
    case 'base':
      return choicesOf(bases, 'branches', base => ({ kind: 'base', base, isPicked: base === diff?.base }))
    case 'commit':
      return choicesOf(commits, 'commits', (commit, index) => ({ kind: 'commit', commit, isNewest: index === 0, isPicked: commit.hash === diff?.commit?.hash }))
    default:
      return SCOPES.map(scope => ({ kind: 'scope', scope, isPicked: scope === view.scope }))
  }
}

/** Makes the entries of a list that Git gives, or the words in their place. */
function choicesOf<Item>(list: readonly Item[] | ListFailure | null, name: string, choiceOf: (item: Item, index: number) => MenuEntry): MenuEntry[] {
  if (list === null) return [{ kind: 'words', text: 'Loading…' }]
  if ('reason' in list) return [{ kind: 'words', text: `Could not read the ${name}: ${visibleName(list.reason)}` }]
  return list.length === 0 ? [{ kind: 'words', text: `No ${name}` }] : list.map(choiceOf)
}

/** Lists what the drawing has to know beside the diff. Only folders on the screen are read. */
function shownLists(view: ChangesView, tree: readonly TreeRow[]): ListId[] {
  const lists: ListId[] = view.menu === 'base' ? ['bases'] : view.menu === 'commit' ? ['commits'] : []
  if (!view.isAllOpen || tree.length === 0) return lists
  if (view.filter.trim() !== '') return [...lists, 'known']
  return [...lists, 'folder ', ...tree.flatMap((row): ListId[] => (row.kind === 'folder' && row.section === 'all' && row.isOpen ? [`folder ${row.path}`] : []))]
}
