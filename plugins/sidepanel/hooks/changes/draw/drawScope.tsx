import type { Elements, EngineInterface } from 'claude-code'

import type { ChangesView, DiffStyle } from '../../../types'
import { cellsOf } from '../../utils/cellsOf'
import { cutToCells } from '../../utils/cutToCells'
import { drawTooltip } from '../../utils/drawTooltip'
import { changeShown } from '../changeShown'
import { getReading } from '../diffState'
import { askAgain } from '../folderState'
import { getPullRequest, openPullRequest } from '../git/pullRequest'
import { refreshDiff } from '../git/refreshDiff'
import { giveFilterField } from '../giveFilterField'
import { goToFile } from '../goToFile'
import type { ScopeInput, ScopeLayout } from '../layout/layoutScope'
import { TREE_COLUMNS } from '../layout/layoutWidth'
import type { Diff } from '../types'
import { changeView, getView } from '../viewState'
import { drawCounts } from './drawCounts'

/** The style a press switches to, and what the tooltip says, as in the Codex app. */
const NEXT_STYLE: Record<DiffStyle, { style: DiffStyle; tip: string }> = {
  auto: { style: 'unified', tip: 'Auto diff: switch to unified diff' },
  unified: { style: 'split', tip: 'Unified diff: switch to split diff' },
  split: { style: 'auto', tip: 'Split diff: switch to auto diff' },
}

/** What stands in the scope row while Git is read again. */
const REFRESHING = 'Refreshing…'

/** Opens a menu, or closes the one that is open. */
async function toggleMenu($: EngineInterface, menu: NonNullable<ChangesView['menu']>): Promise<void> {
  if (menu === 'base') askAgain('bases')
  if (menu === 'commit') askAgain('commits')
  await changeView($, view => ({ ...view, menu: view.menu === menu ? null : menu, menuTop: 0 }))
}

/** Goes to the next style. */
async function switchStyle($: EngineInterface): Promise<void> {
  await changeShown($, () => ({}), view => ({ ...view, menu: null, style: NEXT_STYLE[view.style].style }))
}

/** Collapses all files, or opens them when any is collapsed. */
async function toggleCollapsed($: EngineInterface, diff: Diff | null): Promise<void> {
  const paths = diff?.files.map(file => file.path) ?? []
  await changeShown($, () => ({}), view => ({ ...view, menu: null, collapsedFiles: hasCollapsed(view, diff) ? [] : paths }))
}

/** Shows or hides the tree beside the diff. */
async function toggleTreeBeside($: EngineInterface): Promise<void> {
  await changeShown($, () => ({}), view => ({ ...view, menu: null, isTreeShown: !view.isTreeShown, filterField: view.filter }))
}

/** Opens or closes the tree over the diff; while `▥` names the one file that changed, it goes there instead. */
async function toggleTreeOver($: EngineInterface): Promise<void> {
  const view = await getView($)
  const [path, ...others] = getReading(view).changedNow ?? []
  if (path !== undefined && others.length === 0 && !view.isTreeOver) await goToFile($, path)
  else await changeView($, view => ({ ...view, menu: null, isTreeOver: !view.isTreeOver, filterField: view.filter }))
}

/** Whether any file of the diff is collapsed, so that the button opens them. */
const hasCollapsed = (view: ChangesView, diff: Diff | null) => diff?.files.some(file => view.collapsedFiles.includes(file.path)) === true

/** What the scope row is drawn with. */
type ScopeDrawing = { view: ChangesView; diff: Diff | null; isRefreshing: boolean; columns: number; input: ScopeInput; layout: ScopeLayout }

/** Draws an icon with a blank beside it, so that it is easier to hit; the tooltip lights with it. */
function drawIcon({ Box, Button, Text }: Elements['terminal'], key: string, label: string, press: () => Promise<void> | void) {
  const scope = `tip ${key}`
  return (
    <Box key={`icon ${key}`} hover={{ scope, backgroundColor: 'userMessageBackground' }}>
      <Button key={key} plain hover={{ scope, inverse: false }} onPress={press}>
        <Text color="text">{label}</Text>
      </Button>
    </Box>
  )
}

/**
 * Draws what is compared, the counts and the buttons: one row in a narrow panel, two in a wide one.
 *
 * @param $ - The engine interface of the presses.
 * @param elements - The terminal's elements.
 * @param scope - What to draw, and what of it fits.
 * @returns The rows. {@link drawScopeTips} has the tooltips, which are drawn after everything they may cover.
 */
export async function drawScope($: EngineInterface, elements: Elements['terminal'], { view, diff, isRefreshing, columns, input, layout }: ScopeDrawing) {
  const { Box, Button, Text } = elements
  const { label, counts, isWide } = input
  const gap = isWide ? ' ' : ''
  const hasPullRequest = getPullRequest() !== null
  // A narrow row has no room for the word, so it stands where the base is, which moves nothing
  const isWordInBase = isRefreshing && !isWide && layout.free <= cellsOf(REFRESHING) && layout.base !== null
  const base = isWordInBase ? cutToCells(REFRESHING, cellsOf(layout.base ?? '')).padEnd(cellsOf(layout.base ?? '')) : layout.base

  const entry = (
    <Box key="entry" hover={{ backgroundColor: 'userMessageBackground' }}>
      <Button key="scope menu" plain hover={{ inverse: false }} onPress={() => toggleMenu($, 'scope')}>
        <Text color="text">{`${label}${gap}⌄`}</Text>
      </Button>
    </Box>
  )
  const baseMenu = view.scope === 'commit' ? 'commit' : 'base'
  const branches =
    base === null ? null : (
      <Box marginLeft={isWide ? 3 : 1}>
        {layout.branch === null ? null : <Text color="inactive">{`${layout.branch} → `}</Text>}
        <Box key="base" hover={{ backgroundColor: 'userMessageBackground' }}>
          <Button key={`${baseMenu} menu`} plain hover={{ inverse: false }} onPress={() => toggleMenu($, baseMenu)}>
            <Text color={isWordInBase ? 'inactive' : 'text'}>{`${base}${gap}`}</Text>
            <Text color="text">⌄</Text>
          </Button>
        </Box>
      </Box>
    )
  const pullRequest =
    layout.pullRequest === null ? null : hasPullRequest ? (
      <Button key="pull request" variant="primary" onPress={() => openPullRequest($)}>
        {layout.pullRequest}
      </Button>
    ) : (
      <Text color="inactive">{`[ ${layout.pullRequest} ]`}</Text>
    )
  const pad = isWide ? '  ' : ' '
  const icons = [
    drawIcon(elements, 'refresh', `⟳${pad}`, () => refreshDiff($)),
    layout.isStyleShown ? drawIcon(elements, 'style', `◧${pad}`, () => switchStyle($)) : null,
    layout.isCollapseShown ? drawIcon(elements, 'collapse', `≡${pad}`, () => toggleCollapsed($, diff)) : null,
  ]
  const word = isRefreshing && !isWordInBase && (isWide || layout.free > cellsOf(REFRESHING)) ? <Text color="inactive"> {REFRESHING}</Text> : null

  if (!isWide) {
    return (
      <Box height={1} width={columns} justifyContent="space-between">
        <Box>
          {entry}
          {counts === null ? null : <Text> </Text>}
          {counts === null ? null : drawCounts(elements, counts)}
          {branches}
          {word}
        </Box>
        <Box>
          {icons}
          {drawIcon(elements, 'files', `▥ ${layout.files}`.trimEnd(), () => toggleTreeOver($))}
          {pullRequest === null ? null : <Text> </Text>}
          {pullRequest}
        </Box>
      </Box>
    )
  }
  return (
    <Box flexDirection="column" height={2} width={columns} paddingLeft={1}>
      <Box height={1} justifyContent="space-between">
        <Box>
          {entry}
          {counts === null ? null : <Text> </Text>}
          {counts === null ? null : drawCounts(elements, counts)}
          {branches}
        </Box>
        {pullRequest}
      </Box>
      <Box height={1} justifyContent="space-between">
        <Box>
          {icons}
          {word}
        </Box>
        <Box>
          {view.isTreeShown ? (
            <Box width={TREE_COLUMNS - 2}>
              <Text color="inactive">⌕ </Text>
              {await drawFilter($, elements, view.filterField, TREE_COLUMNS - 5)}
            </Box>
          ) : null}
          {drawIcon(elements, 'files', ' ▥', () => toggleTreeBeside($))}
        </Box>
      </Box>
    </Box>
  )
}

/** The newest text of the filter field. */
let typed = ''

/** Keeps what is typed into the filter; the tree begins at its first row again. */
async function setFilter($: EngineInterface, filter: string): Promise<void> {
  typed = filter
  // Two letters in a row are written at the same time, and the first can arrive last. So each writes the newest text
  await changeView($, view => ({ ...view, filter: typed, treeTop: 0 }))
}

/** How long the field gets to take a text before it is given the next one; two in one drawing would count as one. */
const FIELD_MS = 50

/**
 * Takes the filter at Enter, where Claude Code empties the field, and has the field show it again. The field takes only a text
 * other than the last one it was given, so it gets none in between.
 */
async function submitFilter($: EngineInterface, filter: string): Promise<void> {
  await setFilter($, filter)
  await changeView($, view => ({ ...view, filterField: '' }))
  void $.clock.after(FIELD_MS, () => giveFilterField($))
}

/**
 * Draws the field that filters the tree: over the tree in a wide panel, as its first row where it lies over the diff.
 *
 * Claude Code keeps the text of a field by its key, so each session has one of its own; else the field would show the filter of
 * the session before after `/clear`, and nothing would be filtered.
 *
 * @param $ - The engine interface of the field.
 * @param elements - The terminal's elements.
 * @param given - `filterField` of the view. It stays the same while the person types, and the letters stay as typed.
 * @param columns - The cells of the field.
 */
export async function drawFilter($: EngineInterface, { Box, Input }: Elements['terminal'], given: string, columns: number) {
  const key = `filter-${await $.session.id()}`
  return (
    <Box width={columns} height={1} overflow="hidden">
      <Input key={key} placeholder="Filter files" submitLabel="" value={given} onInput={value => void setFilter($, value)} onSubmit={value => void submitFilter($, value)} />
    </Box>
  )
}

/**
 * Draws the tooltips of the icons, hidden until the pointer comes.
 *
 * @param elements - The terminal's elements.
 * @param scope - What the scope row was drawn with.
 */
export function drawScopeTips(elements: Elements['terminal'], { view, diff, input: { isWide } }: Pick<ScopeDrawing, 'view' | 'diff' | 'input'>) {
  const isTreeVisible = isWide ? view.isTreeShown : view.isTreeOver
  const place = (left: number) => (isWide ? { top: 2, left } : { top: 1, right: 0 })
  return [
    drawTooltip(elements, 'tip refresh', 'Refresh', place(1)),
    drawTooltip(elements, 'tip style', NEXT_STYLE[view.style].tip, place(4)),
    drawTooltip(elements, 'tip collapse', hasCollapsed(view, diff) ? 'Expand all diffs' : 'Collapse all diffs', place(7)),
    drawTooltip(elements, 'tip files', isTreeVisible ? 'Hide files' : 'Show files', isWide ? { top: 2, right: 0 } : place(0)),
  ]
}
