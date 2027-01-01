import { describe, expect, test } from 'claude-code/testing'

import { mountPanel, start, typeCommand, world } from './panelWorld'

/** What one session kept: a Changes tab and a side chat, the chat on the screen. */
const KEPT = {
  version: 1,
  savedAt: 1,
  tabs: {
    isOpen: true,
    tabs: [
      { id: 'tab-1', tool: 'changes', title: 'Changes', isBusy: false },
      { id: 'tab-4', tool: 'side-chat', title: '技術構成', isBusy: true },
    ],
    activeId: 'tab-4',
    nextNumber: 5,
  },
  changes: {},
  chats: {},
}

describe('what is kept', () => {
  test('a resumed session has its tabs back, closed until asked for, and none of them busy', async ($, on) => {
    // Arrange
    const engine = world(on, { 'session:session-a': KEPT })

    // Act
    await start($)

    // Assert
    expect(engine.panel()).toEqual({
      isOpen: false,
      tabs: [
        { id: 'tab-1', tool: 'changes', title: 'Changes', isBusy: false },
        { id: 'tab-4', tool: 'side-chat', title: '技術構成', isBusy: false },
      ],
      activeId: 'tab-4',
      nextNumber: 5,
    })
  })

  test('a change is kept within a second, under the id of the session', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)

    // Act
    await engine.clock.advance(1000)

    // Assert
    expect(engine.store.get('session:session-a')).toMatchObject({ version: 1, tabs: { tabs: [{ id: 'tab-1', tool: null }] } })
  })

  test('an untouched panel keeps nothing, or sessions without it would push out the kept chats of others', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)

    // Act
    await engine.clock.advance(5000)
    await $.session.end({ reason: 'clear', sessionId: 'session-a', resume: {} } as never)

    // Assert
    expect([...engine.store.keys()]).toEqual([])
  })

  test('a session whose last tab was closed comes back without tabs', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    await engine.clock.advance(1000)
    const panel = await mountPanel($)

    // Act
    await panel.press({ key: 'close-tab-1' })
    await engine.clock.advance(1000)

    // Assert
    expect(engine.store.get('session:session-a')).toMatchObject({ tabs: { tabs: [] } })
  })

  test('/resume of the session that runs already goes on keeping its tabs', async ($, on) => {
    // Arrange
    const engine = world(on, { 'session:session-a': KEPT })
    await start($)

    // Act
    await $.session.end({ reason: 'resume', sessionId: 'session-a', resume: {} } as never)
    await $.session.load({ id: 'session-a' })
    await typeCommand($)
    await (await mountPanel($)).press({ key: 'add' })
    await engine.clock.advance(1000)

    // Assert
    expect(engine.store.get('session:session-a')).toMatchObject({ tabs: { activeId: 'tab-5' } })
  })

  test('the number of a closed tab is not given again after /resume, or a new chat would show what was typed in the closed one', async ($, on) => {
    // Arrange: tab-6 was open and is closed
    const engine = world(on, { 'session:session-a': { ...KEPT, tabs: { ...KEPT.tabs, nextNumber: 7 } } })
    await start($)
    await typeCommand($)

    // Act
    await (await mountPanel($)).press({ key: 'add' })

    // Assert
    expect(engine.panel().activeId).toBe('tab-7')
  })

  test('/clear keeps the old session its tabs and shows an open panel the New tab page', async ($, on) => {
    // Arrange
    const engine = world(on, { 'session:session-a': KEPT })
    await start($)
    await typeCommand($)

    // Act
    engine.session.next = 'session-b'
    await $.session.load({ messages: [] } as never)
    const panel = await mountPanel($)

    // Assert
    expect(await panel.find({ key: 'open-changes' })).toBeDefined()
    expect(engine.store.get('session:session-a')).toMatchObject({ tabs: { activeId: 'tab-4' } })
  })

  test('/rewind keeps the id of the session, and the tabs stay', async ($, on) => {
    // Arrange
    const engine = world(on, { 'session:session-a': KEPT })
    await start($)

    // Act
    await $.session.load({ id: 'session-a', messages: [] } as never)

    // Assert
    expect(engine.panel().tabs.map(tab => tab.id)).toEqual(['tab-1', 'tab-4'])
  })

  for (const [name, broken] of [
    ['a value of another version', { ...KEPT, version: 2 }],
    ['tabs of the wrong shape', { version: 1, tabs: { tabs: [{ id: 7 }, 'x', { id: 'tab-1', tool: 'terminal', title: 'T' }] } }],
    ['a value that is no object', 'x'],
    ['null', null],
  ] as const) {
    test(`${name} leaves an empty panel that works`, async ($, on) => {
      // Arrange
      const engine = world(on, { 'session:session-a': broken })

      // Act
      await start($)
      await typeCommand($)

      // Assert
      expect(engine.panel().tabs.map(tab => tab.title)).toEqual(['New tab'])
    })
  }

  test('a store that refuses to write does not disturb the panel', async ($, on) => {
    // Arrange
    const engine = world(on)
    engine.isStoreHeld = true
    await start($)
    await typeCommand($)
    await engine.clock.advance(1000)

    // Act
    const panel = await mountPanel($)

    // Assert
    expect(await panel.find({ key: 'open-changes' })).toBeDefined()
  })

  test('the 101st session drops the one that was kept longest ago', async ($, on) => {
    // Arrange
    const others = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`session:old-${index}`, { ...KEPT, savedAt: index === 42 ? 5 : 1000 + index }]))
    const engine = world(on, { ...others, 'another key': 1 })
    await start($)
    await typeCommand($)

    // Act
    await engine.clock.advance(1000)

    // Assert
    expect(engine.store.has('session:old-42')).toBe(false)
    expect(engine.store.has('session:session-a')).toBe(true)
    expect(engine.store.size).toBe(101)
  })

  test('between two sessions, while Claude Code empties what the mod holds, nothing is kept over the old one', async ($, on) => {
    // Arrange
    const engine = world(on, { 'session:session-a': KEPT })
    await start($)
    await typeCommand($)
    await engine.clock.advance(1000)

    // Act: the old session has ended, the next one is not there yet, and the tabs change
    await $.session.end({ reason: 'clear', sessionId: 'session-a', resume: {} } as never)
    await (await mountPanel($)).press({ key: 'add' })
    await engine.clock.advance(3000)

    // Assert
    expect(engine.store.get('session:session-a')).toMatchObject({ tabs: { tabs: [{ id: 'tab-1' }, { id: 'tab-4' }] } })
  })

  test('a full store drops the oldest sessions and keeps this one', async ($, on) => {
    // Arrange: 50 sessions with long questions fill it
    const others = Object.fromEntries(Array.from({ length: 50 }, (_, index) => [`session:old-${index}`, { ...KEPT, savedAt: index, changes: 'x'.repeat(84_000) }]))
    const engine = world(on, others)
    await start($)
    await typeCommand($)

    // Act
    await engine.clock.advance(1000)

    // Assert
    expect(engine.store.has('session:session-a')).toBe(true)
    expect(engine.store.has('session:old-0')).toBe(false)
    expect(engine.store.has('session:old-49')).toBe(true)
  })

  test('a store that is full by its keys and not by its values alone makes room too', async ($, on) => {
    // Arrange: the values alone leave 900 bytes free, and the keys of 50 sessions take more
    const value = (index: number, letters: number) => ({ ...KEPT, savedAt: 10 + index, changes: 'x'.repeat(letters) })
    const letters = Math.floor((4 * 1024 * 1024 - 900) / 50) - JSON.stringify(value(0, 0)).length
    const others = Object.fromEntries(Array.from({ length: 50 }, (_, index) => [`session:old-${index}`, value(index, letters)]))
    const engine = world(on, others)
    await start($)
    await typeCommand($)

    // Act
    await engine.clock.advance(1000)

    // Assert
    expect(engine.store.has('session:session-a')).toBe(true)
  })

  test('a store that another session holds for a moment loses no session', async ($, on) => {
    // Arrange: nearly full, and still with room
    const long = { ...KEPT, changes: 'x'.repeat(1_800_000) }
    const engine = world(on, { 'session:old': long, 'session:older': long })
    await start($)
    engine.isStoreHeld = true
    await typeCommand($)

    // Act
    await engine.clock.advance(1000)

    // Assert
    expect([...engine.store.keys()]).toEqual(['session:old', 'session:older'])
  })

  test('a store that cannot be read at the start loses nothing of what it holds for the session', async ($, on) => {
    // Arrange
    const engine = world(on, { 'session:session-a': KEPT })
    engine.isStoreUnreadable = true
    await start($)
    engine.isStoreUnreadable = false

    // Act
    await typeCommand($)
    await engine.clock.advance(3000)
    await $.session.end({ reason: 'clear', sessionId: 'session-a', resume: {} } as never)

    // Assert
    expect(engine.store.get('session:session-a')).toEqual(KEPT)
  })

  test('a plugin that was off comes back with its tabs and a button that opens the panel', async ($, on) => {
    // Arrange
    const engine = world(on)
    await start($)
    await typeCommand($)
    await $.session.end({ reason: 'unload', sessionId: 'session-a', resume: {} } as never)
    engine.isPaneOpen = false

    // Act
    await start($)

    // Assert
    expect(engine.panel()).toMatchObject({ isOpen: false, tabs: [{ id: 'tab-1' }] })
  })

  test('a session that another terminal keeps while the oldest are dropped is not dropped', async ($, on) => {
    // Arrange: 100 older sessions, and the oldest of them is open in another terminal
    const others = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`session:old-${index}`, { ...KEPT, savedAt: 1 + index }]))
    const engine = world(on, others)
    engine.afterStoreRead = key => {
      if (key === 'session:old-0') engine.keepElsewhere(key, { ...KEPT, savedAt: 9_000 })
    }
    await start($)
    await typeCommand($)

    // Act
    await engine.clock.advance(1000)

    // Assert
    expect(engine.store.get('session:old-0')).toMatchObject({ savedAt: 9_000 })
  })

  test('a rewind in a session whose kept panel could not be read leaves its tabs', async ($, on) => {
    // Arrange
    const engine = world(on, { 'session:session-a': KEPT })
    engine.isStoreUnreadable = true
    await start($)
    engine.isStoreUnreadable = false
    await typeCommand($)
    await (await mountPanel($)).press({ key: 'add' })

    // Act
    await $.session.load({ id: 'session-a', messages: [] } as never)

    // Assert
    expect(engine.panel().tabs.map(tab => tab.id)).toEqual(['tab-1', 'tab-2'])
    expect(engine.store.get('session:session-a')).toEqual(KEPT)
  })

  test('two sessions that keep at the same time both have their tabs', async ($, on) => {
    // Arrange
    const engine = world(on, { 'session:session-b': KEPT })
    await start($)
    await typeCommand($)

    // Act
    await engine.clock.advance(1000)

    // Assert
    expect(engine.store.get('session:session-b')).toEqual(KEPT)
  })
})
