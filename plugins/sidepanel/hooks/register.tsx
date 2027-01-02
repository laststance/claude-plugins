import type { Elements, EngineInterface, Register } from 'claude-code'

import type { Tab, ToolId } from '../types'
import { drawChanges } from './changes/drawChanges'
import { setChangesShown } from './changes/git/setChangesShown'
import { forgetTurn } from './changes/git/turnRecord'
import { giveFilterField } from './changes/giveFilterField'
import { registerChanges } from './changes/registerChanges'
import { isPanelBound, keepPanel, partWithPanel, restorePanel, startKeeping, takePanel } from './keptPanel'
import { NEEDS_FULLSCREEN, PANE, PANE_ID, TAB_ROWS, WIDEST_DOCK } from './panel/constants'
import { drawNewTab } from './panel/drawNewTab'
import { drawTabs, spinnerKey } from './panel/drawTabs'
import { cellsOfTabs, layoutTabs } from './panel/layoutTabs'
import { movePanel } from './panel/movePanel'
import type { PanelMove } from './panel/movePanel'
import { changePanel, getPanel } from './panel/panelState'
import { enterWholeWindow, leaveWholeWindow, noteSeat, returnDraft } from './panel/wholeWindow'
import { drawSideChat } from './side-chat/drawSideChat'
import { focusField } from './side-chat/focusField'
import { showSideChat } from './side-chat/readingPlace'
import { registerSideChat } from './side-chat/registerSideChat'
import { closeSideChat, stopSideChats } from './side-chat/stopSideChats'
import { drawTooltip } from './utils/drawTooltip'

/**
 * The tools the panel offers, in the order of the `New tab` page. One more tool is one more row here, a folder, and a case
 * in {@link drawTool} and {@link closeTab}.
 */
const TOOLS: Record<ToolId, { name: string; icon: string; isSingle: boolean }> = {
  changes: { name: 'Changes', icon: '±', isSingle: true },
  'side-chat': { name: 'Side chat', icon: '⊕', isSingle: false },
}

/** The icon of a tab without a tool. */
const NEW_TAB_ICON = '+'

/** Applies a press to the tabs and tells the tools what shows now. */
async function applyMove($: EngineInterface, move: PanelMove): Promise<void> {
  await changePanel($, panel => movePanel(panel, move))
  await noteShownTool($)
}

/** Tells each tool what is on the screen: Changes reads Git only then, and each side chat has its own reading place. */
async function noteShownTool($: EngineInterface): Promise<void> {
  const { isOpen, tabs, activeId } = await getPanel($)
  const shown = isOpen ? tabs.find(tab => tab.id === activeId)?.tool : undefined
  if (shown !== 'changes') await giveFilterField($)
  await setChangesShown($, shown === 'changes')
  await showSideChat($, shown === 'side-chat' ? activeId : null)
}

/** Shows the panel as it was left; only a press, the command and the chord run it, so Claude Code seats it at once. */
async function showPanel($: EngineInterface): Promise<void> {
  await applyMove($, { kind: 'open' })
  await $.ui.open({ ...PANE, columns: WIDEST_DOCK })
}

/** Hides the panel and keeps everything in it. */
async function hidePanel($: EngineInterface): Promise<void> {
  await applyMove($, { kind: 'hide' })
  await $.ui.close({ id: PANE_ID })
  await leaveWholeWindow($)
}

/** The button, `/sidepanel` and ctrl+x s. */
async function togglePanel($: EngineInterface): Promise<void> {
  const { isOpen } = await getPanel($)
  await (isOpen ? hidePanel($) : showPanel($))
}

/** Turns a `New tab` page into a tool. */
async function pickTool($: EngineInterface, id: string, tool: ToolId): Promise<void> {
  await applyMove($, { kind: 'pick', id, tool, title: TOOLS[tool].name, isSingle: TOOLS[tool].isSingle })
  if (tool === 'side-chat') await focusField($, id)
}

/** Closes a tab; its tool lets go of what it holds first, or keeps the tab when it cannot. The last one takes the panel with it. */
async function closeTab($: EngineInterface, id: string): Promise<void> {
  const { tabs } = await getPanel($)
  if (tabs.find(tab => tab.id === id)?.tool === 'side-chat' && !(await closeSideChat($, id))) return
  await applyMove($, { kind: 'close', id })
  if ((await getPanel($)).tabs.length > 0) return
  await $.ui.close({ id: PANE_ID })
  await leaveWholeWindow($)
}

/** Draws what the tab is for. */
async function drawTool($: EngineInterface, elements: Elements['terminal'], tab: Tab, room: { columns: number; rows: number; top: number }) {
  switch (tab.tool) {
    case 'changes':
      return await drawChanges($, elements, room)
    case 'side-chat':
      return await drawSideChat($, elements, tab.id, room)
    case null:
      return drawNewTab(
        elements,
        (Object.keys(TOOLS) as ToolId[]).map(id => ({ id, ...TOOLS[id] })),
        room,
        tool => pickTool($, tab.id, tool),
      )
  }
}

/** Lays out the row of tabs: `+` with the gap before it and `⤢` with a blank before it keep their cells. */
async function layoutStrip($: EngineInterface, columns: number) {
  const { tabs, activeId } = await getPanel($)
  const inputs = tabs.map(tab => ({ id: tab.id, title: tab.title, isBusy: tab.isBusy, icon: tab.tool === null ? NEW_TAB_ICON : TOOLS[tab.tool].icon }))
  return layoutTabs(inputs, activeId, columns - 3)
}

/** Draws the row of tabs. */
async function drawStrip($: EngineInterface, elements: Elements['terminal'], columns: number, isWhole: boolean) {
  return drawTabs(elements, await layoutStrip($, columns), {
    show: id => applyMove($, { kind: 'show', id }),
    close: id => closeTab($, id),
    add: () => applyMove($, { kind: 'add' }),
    toggleWhole: () => (isWhole ? showPanel($) : enterWholeWindow($)),
  })
}

/**
 * Builds the panel out of its tab strip and its tools; the engine calls it at load and on every reload.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 * @returns Nothing; the hooks it adds are the mod.
 * @example
 * // a press on `[▢]` beside the prompt
 * // => the panel opens at the right of the chat and asks: Changes or Side chat
 */
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // `claude -p`, the SDK, the desktop app and VS Code stay as they are
    if (!(await $.session.surfaces()).includes('terminal')) return next(e)

    await $.command.register({
      name: 'sidepanel',
      description: 'Show or hide the side panel: Changes and Side chat',
      // Opening it touches nothing of the turn, so it need not wait for it
      immediate: true,
      isTerminalOnly: true,
    })
    const isReloaded = (await $.state.get({ plugin: 'sidepanel', key: 'panel' })).version > 0
    const sessionId = await $.session.id()
    if (isReloaded) await takePanel($, sessionId)
    else await restorePanel($, sessionId)
    startKeeping($)
    await noteShownTool($)
    return next(e)
  })

  on('command.run', { command: 'sidepanel' }, async ($, e) => {
    // Without fullscreen rendering the terminal reports no mouse, and nothing in the panel could be pressed
    if (!e.presentation.isFullscreen) return { text: NEEDS_FULLSCREEN, isTextDisplayOnly: true }
    await togglePanel($)
    // Any `text` makes the engine record the command, and the next request then carries it
    return {}
  })

  on('ui.key', { key: 'ctrl+x s' }, async $ => {
    await togglePanel($)
    return {}
  })

  // A Button and not a Client beside the prompt: Claude Code opens a pane under 144 columns only for a press, a command or a key
  on('ui.render', { component: 'SessionMode', surface: 'terminal' }, async ($, e, next) => {
    const modes = await next(e)
    // Without fullscreen rendering the terminal reports no click
    if (e.viewport?.isFullscreen !== true) return modes
    const elements = $.ui.resolve(e)
    const { Box, Button, Text } = elements
    const { isOpen } = await getPanel($)
    return (
      <Box columnGap={1}>
        {modes}
        <Box key="toggle-box" hover={{ scope: 'tip-toggle' }}>
          <Button key="toggle" plain onPress={() => togglePanel($)}>
            <Text color={isOpen ? 'text' : 'inactive'}>{isOpen ? '[▣]' : '[▢]'}</Text>
          </Button>
        </Box>
        {drawTooltip(elements, 'tip-toggle', `${isOpen ? 'Hide tabs' : 'Show tabs'}  ctrl+x s`, { top: -1, right: 0 })}
      </Box>
    )
  })

  on('ui.close', { id: PANE_ID }, async ($, e, next) => {
    const closed = await next(e)
    // Claude Code's own ✕ hides the panel as the button does
    await applyMove($, { kind: 'hide' })
    await leaveWholeWindow($)
    return closed
  })

  on('ui.render', { component: 'Pane', requestId: PANE_ID, surface: 'terminal' }, async ($, e) => {
    const elements = $.ui.resolve(e)
    const { Box, Text } = elements
    if (e.viewport?.isFullscreen === false) return <Text>{NEEDS_FULLSCREEN}</Text>

    const isWhole = e.props.placement === 'full'
    await noteSeat($, isWhole)
    const columns = e.props.bodyColumns
    const { tabs, activeId } = await getPanel($)
    const active = tabs.find(tab => tab.id === activeId)
    const room = { columns, rows: Math.max(1, e.props.scroll.bodyRows - TAB_ROWS), top: e.props.scroll.offset }
    return (
      <Box flexDirection="column">
        {/* The tabs stand over the tool on the screen and after it in the tree: Claude Code takes the keys from a field when the
            buttons before it change, as at the title of a chat, and the rest of a question would go to the main chat */}
        <Box flexDirection="column-reverse">
          {active === undefined ? <Text> </Text> : await drawTool($, elements, active, room)}
          {await drawStrip($, elements, columns, isWhole)}
        </Box>
        {drawTooltip(elements, 'tip-add', 'New tab', { top: TAB_ROWS, left: cellsOfTabs(await layoutStrip($, columns)) })}
      </Box>
    )
  }).catch(async ($, e, next) => {
    // Something in the tab could not be drawn. The tabs still can, so the person can leave it
    if (e.surface !== 'terminal' || e.component !== 'Pane') return next(e)
    const elements = $.ui.resolve(e)
    const { Box, Text } = elements
    return (
      <Box flexDirection="column">
        {await drawStrip($, elements, e.props.bodyColumns, e.props.placement === 'full')}
        <Text color="error">This could not be drawn.</Text>
      </Box>
    )
  })

  on('ui.message', { component: 'Pane', requestId: PANE_ID }, async ($, e, next) => {
    // A click on the spinner of a tab, which may have room for nothing else
    const pressed = (await getPanel($)).tabs.find(tab => spinnerKey(tab.id) === e.element)
    if (pressed !== undefined && e.data === 'down') await applyMove($, { kind: 'show', id: pressed.id })
    return next(e)
  })

  on('session.state', async ($, e, next) => {
    // The prompt takes the draft back only when no question is open
    void returnDraft($)
    return next(e)
  })

  on('session.load', async ($, e, next) => {
    const before = await $.session.id()
    await keepPanel($)
    const loaded = await next(e)
    const after = await $.session.id()
    // A rewind keeps the id, and the panel has nothing to do with it. So does a /resume of this very session, which ended first
    if (after !== before || !isPanelBound()) {
      await restorePanel($, after)
      await noteShownTool($)
    }
    return loaded
  })

  on('session.end', async ($, e, next) => {
    // A side agent runs on after /clear, /resume and the plugin's end, and nobody would keep its report out of the main chat.
    // When Claude Code itself ends, it asks the person what becomes of running work
    if (e.reason === 'clear' || e.reason === 'resume' || e.reason === 'unload') await stopSideChats($, e.reason)
    // After the stop, so that the kept chats say how long the answer ran
    await partWithPanel($)
    // The plugin can be turned off while its panel has the whole window
    await leaveWholeWindow($)
    await forgetTurn($)
    return next(e)
  })

  registerChanges(on)
  registerSideChat(on)
}

