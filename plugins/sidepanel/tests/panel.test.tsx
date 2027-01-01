import { describe, expect, test } from 'claude-code/testing'

import { layoutTabs } from '../hooks/panel/layoutTabs'
import { cellsOf } from '../hooks/utils/cellsOf'
import { mountButton, mountPanel, start, typeCommand, world } from './panelWorld'

describe('opening the panel', () => {
  test('/sidepanel opens the panel on a page that offers Changes and Side chat, and typed again hides it', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)

    // Act
    const answer = await typeCommand($)
    const panel = await mountPanel($)

    // Assert
    expect(await panel.find({ type: 'Text', text: 'Open' })).toBeDefined()
    expect(await panel.find({ key: 'open-changes' })).toBeDefined()
    expect(await panel.find({ key: 'open-side-chat' })).toBeDefined()
    // An answer with text would put the command into the next request
    expect(answer.text).toBeUndefined()
    await typeCommand($)
    expect(engine.calls).toEqual(['register /sidepanel', 'open dock', 'close'])
  })

  test('in a narrow and low panel both buttons of the New tab page are there, one under the other', async ($, on) => {
    // Arrange
    world(on)
    await start($)
    await typeCommand($)

    // Act: the word Open, a blank row and two buttons of four rows take all ten rows
    const panel = await mountPanel($, { columns: 30, rows: 11 })

    // Assert
    const page = await panel.find({ type: 'Box', text: 'Side chat' })
    expect(JSON.stringify(await panel.drawn())).toContain('"paddingTop":0')
    expect(page).toBeDefined()
  })

  test('a click on the button at the prompt opens the panel, and the button shows that it is open', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    const button = await mountButton($)
    expect((await button.find({ key: 'toggle' }))?.text).toBe('[▢]')

    // Act
    await button.press({ key: 'toggle' })

    // Assert
    expect(engine.calls).toContain('open dock')
    expect((await button.find({ key: 'toggle' }))?.text).toBe('[▣]')
    // The pointer over it shows what the next click does, and the keys that do the same
    expect(await button.find({ type: 'Text', text: 'Hide tabs  ctrl+x s' })).toBeDefined()
  })

  test('the button is not there without fullscreen rendering, where it could not be clicked', async ($, on) => {
    // Arrange
    world(on)
    await start($)

    // Act
    const button = await mountButton($, { isFullscreen: false })

    // Assert
    expect(await button.find({ key: 'toggle' })).toBeUndefined()
  })

  test('without fullscreen rendering /sidepanel opens nothing and names the command that turns it on', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)

    // Act
    const answer = await typeCommand($, false)

    // Assert
    expect(answer.text).toBe('The side panel needs fullscreen rendering. Run /tui fullscreen.')
    expect(engine.calls).not.toContain('open dock')
  })

  test('a panel that is open when fullscreen rendering is turned off says what it needs', async ($, on) => {
    // Arrange
    world(on)
    await start($)
    await typeCommand($)

    // Act
    const panel = await mountPanel($, { isFullscreen: false })

    // Assert
    expect((await panel.find({ type: 'Text' }))?.text).toBe('The side panel needs fullscreen rendering. Run /tui fullscreen.')
  })

  test('where no terminal draws the session, as under claude -p and in the desktop app, nothing is registered', async ($, on) => {
    // Arrange
    const engine = world(on)
    engine.session.surfaces = []

    // Act
    await start($, null)

    // Assert
    expect(engine.calls).toEqual([])
  })
})

describe('tabs', () => {
  test('a picked tool takes over the tab it was picked in', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    const panel = await mountPanel($)

    // Act
    await panel.press({ key: 'open-side-chat' })

    // Assert
    expect(engine.panel().tabs).toEqual([{ id: 'tab-1', tool: 'side-chat', title: 'Side chat', isBusy: false }])
  })

  test('side chats can be many, Changes only one: picking it again goes to the open tab', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    const panel = await mountPanel($)

    // Act
    await panel.press({ key: 'open-changes' })
    for (const tool of ['open-side-chat', 'open-side-chat', 'open-changes']) {
      await panel.press({ key: 'add' })
      await panel.press({ key: tool })
    }

    // Assert
    expect(engine.panel().tabs.map(tab => tab.tool)).toEqual(['changes', 'side-chat', 'side-chat'])
    expect(engine.panel().activeId).toBe('tab-1')
  })

  test('× stands on the active tab only; it closes the tab, and the tab beside it shows', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    const panel = await mountPanel($)
    await panel.press({ key: 'add' })
    await panel.press({ key: 'add' })
    await panel.press({ key: 'show-tab-2' })
    expect(await panel.find({ key: 'close-tab-1' })).toBeUndefined()

    // Act
    await panel.press({ key: 'close-tab-2' })

    // Assert
    expect(engine.panel().tabs.map(tab => tab.id)).toEqual(['tab-1', 'tab-3'])
    expect(engine.panel().activeId).toBe('tab-3')
  })

  test('a double click on Changes leaves the Changes tab', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    const panel = await mountPanel($)

    // Act: both presses come before the next drawing
    await Promise.all([panel.press({ key: 'open-changes' }), panel.press({ key: 'open-changes' })])

    // Assert
    expect(engine.panel()).toMatchObject({ tabs: [{ id: 'tab-1', tool: 'changes' }], activeId: 'tab-1' })
  })

  test('a double click on × closes one tab and leaves the panel open for the other', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    const panel = await mountPanel($)
    await panel.press({ key: 'add' })

    // Act
    await Promise.all([panel.press({ key: 'close-tab-2' }), panel.press({ key: 'close-tab-2' })])

    // Assert
    expect(engine.panel()).toMatchObject({ isOpen: true, tabs: [{ id: 'tab-1' }] })
    expect(engine.calls).not.toContain('close')
  })

  test('the tabs come after the tool in the tree, or a tab that goes takes the keys from the field one is typing in', async ($, on) => {
    // Arrange
    world(on)
    await start($)
    await typeCommand($)
    const panel = await mountPanel($)

    // Act
    const keysOf = (node: unknown): string[] => {
      const { props, children = [] } = (node ?? {}) as { props?: { key?: string }; children?: unknown[] }
      return [...(props?.key === undefined ? [] : [props.key]), ...children.flatMap(keysOf)]
    }
    const keys = keysOf(await panel.drawn())

    // Assert
    expect(keys.indexOf('open-changes')).toBeGreaterThan(-1)
    expect(keys.indexOf('open-changes')).toBeLessThan(keys.indexOf('show-tab-1'))
  })

  test('closing the last tab hides the panel, and the next opening asks again what is wanted', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    const panel = await mountPanel($)

    // Act
    await panel.press({ key: 'close-tab-1' })

    // Assert
    expect(engine.calls.at(-1)).toBe('close')
    expect(engine.panel().isOpen).toBe(false)
    await typeCommand($)
    expect(engine.panel().tabs).toEqual([{ id: 'tab-2', tool: null, title: 'New tab', isBusy: false }])
  })

  test('hiding and showing keeps the tabs and the one that showed', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    const panel = await mountPanel($)
    await panel.press({ key: 'open-changes' })
    await panel.press({ key: 'add' })
    await panel.press({ key: 'show-tab-1' })
    const before = engine.panel()

    // Act
    await typeCommand($)
    await typeCommand($)

    // Assert
    expect(engine.panel()).toEqual(before)
  })

})

describe('room for the tabs', () => {
  const tabs = [
    { id: 'tab-1', icon: '±', title: 'Changes', isBusy: false },
    { id: 'tab-2', icon: '⊕', title: 'アプリの技術構成を教えて', isBusy: false },
    { id: 'tab-3', icon: '⊕', title: 'How does the menu work', isBusy: false },
  ]
  const shown = (cells: number, activeId = 'tab-1') => layoutTabs(tabs, activeId, cells).map(tab => `${tab.icon} ${tab.title}`.trim())

  test('with room for all every title is whole', () => {
    // Act, Assert
    expect(shown(80)).toEqual(['± Changes', '⊕ アプリの技術構成を教えて', '⊕ How does the menu work'])
  })

  test('with less room the titles of the other tabs are cut to 8 cells, a Japanese letter counted as two', () => {
    // Act, Assert
    expect(shown(45)).toEqual(['± Changes', '⊕ アプリ…', '⊕ How doe…'])
  })

  test('with still less only their icons are left, and the active title stays whole', () => {
    // Act, Assert
    expect(shown(22)).toEqual(['± Changes', '⊕', '⊕'])
  })

  test('the spinner of a tab without a title takes a cell more than an icon, and the row still fits', () => {
    // Arrange: five busy tabs beside the active one
    const tabs = Array.from({ length: 6 }, (_, index) => ({ id: `tab-${index}`, icon: '⊕', title: 'A long title of a chat', isBusy: index > 0 }))

    // Act
    const shown = layoutTabs(tabs, 'tab-0', 44)

    // Assert: a spinner and the blank after it
    const drawn = shown.map(tab => (tab.isBusy ? 2 : 1) + (tab.title === '' ? 0 : (tab.isBusy ? 0 : 1) + cellsOf(tab.title)) + (tab.isActive ? 2 : 0) + 2)
    expect(drawn.reduce((sum, cells) => sum + cells, 0)).toBeLessThanOrEqual(44)
  })

  test('at 24 columns the active tab is still there, cut, and never wider than the row', () => {
    // Act, Assert
    const cells = 21
    const drawn = layoutTabs(tabs, 'tab-2', cells)
    expect(drawn.filter(tab => tab.isActive).map(tab => tab.title)).toEqual(['アプリの技術構…'])
    expect(drawn.length).toBe(1)
  })
})

describe('the whole window', () => {
  test('⤢ takes the draft out of the prompt, and it comes back ahead of what was typed meanwhile', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    engine.prompt.text = 'my draft'
    const docked = await mountPanel($)

    // Act
    await docked.press({ key: 'whole' })
    expect(engine.calls.slice(-2)).toEqual(['fill ', 'open full'])
    await docked.unmount()
    const whole = await mountPanel($, { columns: 132, placement: 'full' })
    await engine.clock.advance(10)
    await whole.unmount()
    engine.prompt.text = 'typed later'
    await mountPanel($)
    await engine.clock.advance(10)

    // Assert
    expect(engine.prompt.text).toBe('my drafttyped later')
    expect(engine.state.get('whole')).toBeNull()
  })

  test('after Esc the panel is asked for beside the chat, or a click in a chat field would give it the whole window again', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    const docked = await mountPanel($)
    await docked.press({ key: 'whole' })
    await docked.unmount()
    const whole = await mountPanel($, { columns: 132, placement: 'full' })
    await engine.clock.advance(10)
    expect(engine.calls.at(-1)).toBe('open full')

    // Act: Esc raises no event, and Claude Code draws the panel beside the chat
    await whole.unmount()
    await mountPanel($)
    await engine.clock.advance(10)

    // Assert
    expect(engine.calls.at(-1)).toBe('open dock')
  })

  for (const [how, close] of [
    ['× on the last tab', async (_, whole) => void (await whole.press({ key: 'close-tab-1' }))],
    ['ctrl+x s', async $ => void (await typeCommand($))],
    ['the end of the plugin', async $ => void (await $.session.end({ reason: 'unload', sessionId: 'session-a', resume: {} } as never))],
  ] as [string, ($: Parameters<typeof mountPanel>[0], whole: Awaited<ReturnType<typeof mountPanel>>) => Promise<void>][]) {
    test(`a panel that is closed in the whole window gives the draft back: ${how}`, async ($, on) => {
      // Arrange
      const engine = world(on)
      await start($)
      await typeCommand($)
      engine.prompt.text = 'my draft'
      const docked = await mountPanel($)
      await docked.press({ key: 'whole' })
      await docked.unmount()
      const whole = await mountPanel($, { columns: 132, placement: 'full' })
      await engine.clock.advance(10)

      // Act
      await close($, whole)
      await engine.clock.advance(10)

      // Assert
      expect(engine.prompt.text).toBe('my draft')
    })
  }

  test('⤢ pressed twice keeps the draft', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    engine.prompt.text = 'my draft'
    const docked = await mountPanel($)

    // Act
    await Promise.all([docked.press({ key: 'whole' }), docked.press({ key: 'whole' })])
    await docked.press({ key: 'whole' })
    await engine.clock.advance(2100)

    // Assert
    expect(engine.prompt.text).toBe('my draft')
  })

  test('⤢ pressed again while the draft still waits for an open question keeps the draft', async ($, on) => {
    // Arrange: the question ended the whole window, and the prompt takes nothing
    const engine = world(on)
    await start($)
    await typeCommand($)
    engine.prompt.text = 'my draft'
    const docked = await mountPanel($)
    await docked.press({ key: 'whole' })
    await docked.unmount()
    const whole = await mountPanel($, { columns: 132, placement: 'full' })
    await engine.clock.advance(10)
    await whole.unmount()
    engine.prompt.isBlocked = true
    const again = await mountPanel($)
    await engine.clock.advance(10)

    // Act
    await again.press({ key: 'whole' })
    await engine.clock.advance(2100)
    engine.prompt.isBlocked = false
    await $.session.state({ status: 'busy' } as never)
    await engine.clock.advance(10)

    // Assert
    expect(engine.prompt.text).toBe('my draft')
  })

  test('⤢ pressed while the draft is on its way back neither loses nor doubles it', async ($, on) => {
    // Arrange: the panel is beside the chat again, and the prompt takes its time
    const engine = world(on)
    await start($)
    await typeCommand($)
    engine.prompt.text = 'my draft'
    const docked = await mountPanel($)
    await docked.press({ key: 'whole' })
    await docked.unmount()
    const whole = await mountPanel($, { columns: 132, placement: 'full' })
    await engine.clock.advance(10)
    await whole.unmount()
    engine.prompt.fillMs = 50
    const again = await mountPanel($)
    await engine.clock.advance(10)

    // Act
    const pressed = again.press({ key: 'whole' })
    await engine.clock.advance(60)
    await engine.clock.advance(60)
    await pressed
    await engine.clock.advance(3000)
    await engine.clock.advance(60)

    // Assert
    expect(engine.prompt.text).toBe('my draft')
  })

  test('⤢ under an open question, where the prompt cannot be emptied, does not double the draft', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    engine.prompt.text = 'my draft'
    engine.prompt.isBlocked = true
    const docked = await mountPanel($)

    // Act
    await docked.press({ key: 'whole' })
    await engine.clock.advance(2100)
    engine.prompt.isBlocked = false
    await $.session.state({ status: 'busy' } as never)
    await engine.clock.advance(10)

    // Assert
    expect(engine.prompt.text).toBe('my draft')
  })

  test('a draft the prompt refuses while a question is open comes back once the question is answered', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    engine.prompt.text = 'my draft'
    const docked = await mountPanel($)
    await docked.press({ key: 'whole' })
    await docked.unmount()
    const whole = await mountPanel($, { columns: 132, placement: 'full' })
    await engine.clock.advance(10)
    await whole.unmount()

    // Act
    engine.prompt.isBlocked = true
    await mountPanel($)
    await engine.clock.advance(10)
    expect(engine.prompt.text).toBe('')
    engine.prompt.isBlocked = false
    await $.session.state({ status: 'busy' } as never)
    await engine.clock.advance(10)

    // Assert
    expect(engine.prompt.text).toBe('my draft')
  })

  test('the draft comes back too when a slow drawing has the first writes refused', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    engine.prompt.text = 'my draft'
    const docked = await mountPanel($)
    await docked.press({ key: 'whole' })
    await docked.unmount()

    // Act
    engine.refusedWrites = 3
    const whole = await mountPanel($, { columns: 132, placement: 'full' })
    await engine.clock.advance(100)
    await whole.unmount()
    engine.refusedWrites = 3
    await mountPanel($)
    await engine.clock.advance(100)

    // Assert
    expect(engine.prompt.text).toBe('my draft')
    expect(engine.state.get('whole')).toBeNull()
  })

  test('a whole window that Claude Code never gives does not keep the draft', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    engine.prompt.text = 'my draft'
    const docked = await mountPanel($)

    // Act
    await docked.press({ key: 'whole' })
    await engine.clock.advance(2100)

    // Assert
    expect(engine.prompt.text).toBe('my draft')
  })

  test('⤢ in the whole window goes back beside the chat', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    const whole = await mountPanel($, { columns: 132, placement: 'full' })

    // Act
    await whole.press({ key: 'whole' })

    // Assert
    expect(engine.calls.at(-1)).toBe('open dock')
  })
})
