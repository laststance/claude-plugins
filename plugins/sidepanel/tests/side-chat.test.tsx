import { describe, expect, test } from 'claude-code/testing'

import { typeCommand } from './panelWorld'
import type { Engine, On } from './panelWorld'
import { answer, ask, beginTurn, chatOf, chatWorld, endTurn, fieldOf, nameFailure, openChat, stream, typeText } from './side-chat-world'
import type { Mounted } from './side-chat-world'

describe('asking in a side chat', () => {
  test('the first question starts one agent, and its answer shows piece by piece, then whole', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    expect(await panel.find({ type: 'Text', text: 'Ask a follow-up here without interrupting the main chat' })).toBeDefined()

    // Act
    await ask(panel, 'このアプリの技術構成を教えて')

    // Assert
    expect(engine.spawned).toHaveLength(1)
    expect(engine.spawned[0]).toEndWith('\n\nこのアプリの技術構成を教えて')
    expect(await chatOf(panel)).toEqual(['このアプリの技術構成を教えて', 'Working for 0s', 'Thinking'])
    const seen: string[][] = []
    await stream($, ['Tauri 2 ', 'と Rust ', 'です。'], {}, async () => {
      await engine.clock.advance(100)
      seen.push(await chatOf(panel))
    })
    expect(seen).toEqual([
      ['このアプリの技術構成を教えて', 'Working for 0s', 'Tauri 2 '],
      ['このアプリの技術構成を教えて', 'Working for 0s', 'Tauri 2 と Rust '],
      ['このアプリの技術構成を教えて', 'Working for 0s', 'Tauri 2 と Rust です。'],
    ])
    await endTurn($)
    expect(await chatOf(panel)).toEqual(['このアプリの技術構成を教えて', 'Worked for 0s', 'Tauri 2 と Rust です。', 'Copy'])
  })

  test('a later question goes to the same agent, and the answers before it stay', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    await answer($, 'It is small.')

    // Act
    await ask(panel, 'Since when?')
    await beginTurn($)
    await answer($, 'Since 2022.')

    // Assert
    expect(engine.spawned).toHaveLength(1)
    expect(engine.sent).toEqual(['agent-1: Since when?'])
    expect(await chatOf(panel)).toEqual(['Why Tauri?', 'Worked for 0s', 'It is small.', 'Copy', 'Since when?', 'Worked for 0s', 'Since 2022.', 'Copy'])
  })

  test('the seconds count up while an answer runs, and stand still when it has ended', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')

    // Act
    for (let second = 0; second < 8; second++) await engine.clock.advance(1000)

    // Assert
    expect(await chatOf(panel)).toContain('Working for 8s')
    await answer($, 'It is small.')
    for (let second = 0; second < 60; second++) await engine.clock.advance(1000)
    await panel.redraw()
    expect(await chatOf(panel)).toContain('Worked for 8s')
  })

  test('a running tool has a line of its own, the text before it stays, and a press on the seconds lists the steps', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const seen: string[][] = []
    on('tool.call', { tool: 'Bash' } as never, (async () => {
      seen.push(await chatOf(panel))
      return { result: {}, text: 'ok' }
    }) as never)
    const panel = await openChat($)
    await ask(panel, 'Which version?')
    await stream($, ['Let me look.'])

    // Act
    await $.tool.call({ tool: 'Bash', command: 'rg -n "tauri" package.json\necho done', agentId: 'agent-1' } as never)
    await stream($, ['Version 2.'])
    await endTurn($)

    // Assert
    expect(seen).toEqual([['Which version?', 'Working for 0s ›', 'Let me look.', '▸ Bash  rg -n "tauri" package.json']])
    expect(await chatOf(panel)).toEqual(['Which version?', 'Worked for 0s ›', 'Let me look.\n\nVersion 2.', 'Copy'])
    await panel.press({ key: 'steps-0' })
    expect(await chatOf(panel)).toEqual(['Which version?', 'Worked for 0s ⌄', 'Bash rg -n "tauri" package.json', 'Let me look.\n\nVersion 2.', 'Copy'])
    expect(engine.stopped).toEqual([])
  })

  test('the tab takes the first words of the question at once, then the title from Haiku, and a spinner while the answer runs', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    engine.title = '「アプリの技術構成」\n'
    engine.titleMs = 500
    const panel = await openChat($)

    // Act
    await ask(panel, 'このアプリの技術構成を教えてください\nくわしく')

    // Assert
    expect(engine.panel().tabs[0]).toEqual({ id: 'tab-1', tool: 'side-chat', title: 'このアプリの技術構成を…', isBusy: true })
    await engine.clock.advance(500)
    await answer($, 'Tauri です。')
    expect(engine.panel().tabs[0]).toEqual({ id: 'tab-1', tool: 'side-chat', title: 'アプリの技術構成', isBusy: false })
  })

  test('a title that comes after Retry still names the tab', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    engine.titleMs = 500
    engine.spawnRefusal = 'Too many agents run.'
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    await engine.clock.advance(100)
    engine.spawnRefusal = null

    // Act
    await panel.press({ key: 'retry-0' })
    await engine.clock.advance(400)

    // Assert
    expect(engine.panel().tabs[0]?.title).toBe('Short title')
  })

  test('a title request that fails leaves the first words of the question', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    engine.title = null
    const panel = await openChat($)

    // Act
    await ask(panel, 'Why Tauri?')

    // Assert
    expect(engine.panel().tabs[0]?.title).toBe('Why Tauri?')
  })

  test('a title that comes after /clear does not name the chat that has the tab now', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    engine.titleMs = 500
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    await engine.clock.advance(300)
    await engine.swap('clear', 'session-b')
    // The pane outlives /clear, and asks again what is wanted
    await panel.redraw()
    await panel.press({ key: 'open-side-chat' })
    await ask(panel, 'Why Rust?')

    // Act: the title of the first chat comes, the one of the second does not yet
    await engine.clock.advance(300)

    // Assert
    expect(engine.panel().tabs).toEqual([{ id: 'tab-1', tool: 'side-chat', title: 'Why Rust?', isBusy: true }])
  })

  test('an answer without a word has no Copy', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')

    // Act
    await answer($, '')

    // Assert
    expect(await chatOf(panel)).toEqual(['Why Tauri?', 'Worked for 0s'])
  })

  test('Copy puts the answer on the clipboard as the Markdown it is', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    await answer($, '# Why\n\n\tIt is **small**.')

    // Act
    await panel.press({ key: 'copy-0' })

    // Assert
    expect(engine.copied).toEqual(['# Why\n\n\tIt is **small**.'])
  })

  test('an escape character in a question, an answer or a command is drawn as a symbol, so the panel does not go empty', async ($, on) => {
    // Act, Assert
    chatWorld($, on)
    on('tool.call', { tool: 'Bash' } as never, (() => ({ result: {}, text: 'ok' })) as never)
    const panel = await openChat($)
    await ask(panel, 'what is \u001b[31m')
    await $.tool.call({ tool: 'Bash', command: 'printf "\u0007"', agentId: 'agent-1' } as never)
    await answer($, 'a colour: \u001b[31m')

    await panel.press({ key: 'steps-0' })

    expect(await chatOf(panel)).toEqual(['what is ␛[31m', 'Worked for 0s ⌄', 'Bash printf "␇"', 'a colour: ␛[31m', 'Copy'])
  })

  test('the line under the field names the permission mode, the model and the effort of the last request', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    expect((await panel.findAll({ type: 'Text' })).map(({ text }) => text)).toContain('bypass permissions · Opus 5.6')

    // Act: the main chat answers
    for await (const _ of $.turn.step({ turnId: 'main-1', index: 0, model: 'claude-sonnet-5-1', effort: 'high', messageCount: 1 })) {
      // Read to its end
    }

    // Assert
    expect((await panel.findAll({ type: 'Text' })).map(({ text }) => text)).toContain('bypass permissions · Sonnet 5.1 · high')
  })
})

describe('the field', () => {
  test('a side chat that was just opened takes the keys, so that the first question does not go to the main chat', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    expect(engine.keysGoTo).toEqual({ site: 'prompt' })

    // Act
    const panel = await openChat($)

    // Assert
    expect(engine.keysGoTo).toEqual({ site: 'pane', element: (await fieldOf(panel)).key })
  })

  test('a typed letter is not given back to the field, which would undo the ones typed since', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)

    // Act
    await typeText(panel, 'Why')

    // Assert
    expect((await fieldOf(panel)).text).toBe('')
  })

  test('what was typed stands in the field again after another tab was shown, and after the panel was hidden', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await typeText(panel, 'Why')

    // Act
    await panel.press({ key: 'add' })
    await panel.press({ key: 'show-tab-1' })

    // Assert
    expect((await fieldOf(panel)).text).toBe('Why')
    await typeText(panel, 'Why Tauri')
    await typeCommand($)
    await typeCommand($)
    expect((await fieldOf(panel)).text).toBe('Why Tauri')
  })

  for (const [name, typed, shown] of [
    ['an escape character', 'what is \u001b[31m', 'what is ␛[31m'],
    ['a zero byte', 'a\u0000b', 'a␀b'],
    ['a delete character', 'a\u007fb', 'a␡b'],
  ] as const) {
    test(`${name} that was pasted does not leave the chat undrawn when its text comes back to the field`, async ($, on) => {
      // Arrange
      chatWorld($, on)
      const panel = await openChat($)
      await typeText(panel, typed)

      // Act
      await panel.press({ key: 'add' })
      await panel.press({ key: 'show-tab-1' })

      // Assert
      expect(await panel.find({ type: 'Text', text: 'This could not be drawn.' })).toBeUndefined()
      expect((await fieldOf(panel)).text).toBe(shown)
    })
  }

  /** Shows another tab and this one again, which gives the field what the mod holds as its text. */
  const comeBack = async (panel: Mounted) => {
    await panel.press({ key: 'add' })
    await panel.press({ key: 'show-tab-1' })
    return (await fieldOf(panel)).text
  }

  test('of two texts typed fast the newer one stays, also when the older one is written last', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    const { key } = await fieldOf(panel)

    // Act
    engine.slowWrite = 'chats'
    const typed = [panel.input({ key, text: 'Wh', kind: 'change' }), panel.input({ key, text: 'Why', kind: 'change' })]
    await engine.clock.advance(10)
    await Promise.all(typed)

    // Assert
    expect(await comeBack(panel)).toBe('Why')
  })

  test('a question that went out does not come back into the field, also when its last letter is written after Enter', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    const { key } = await fieldOf(panel)

    // Act
    engine.slowWrite = 'chats'
    const keys = [panel.input({ key, text: 'Why Tauri?', kind: 'change' }), panel.input({ key, text: 'Why Tauri?' })]
    await engine.clock.advance(10)
    await Promise.all(keys)

    // Assert
    expect(engine.spawned).toHaveLength(1)
    expect(await comeBack(panel)).toBe('')
  })

  test('a new chat after /clear does not show what was typed in the one before it, whose tab had the same id', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await typeText(panel, 'half a question')
    const before = await fieldOf(panel)

    // Act
    await engine.swap('clear', 'session-b')
    await panel.redraw()
    await panel.press({ key: 'open-side-chat' })

    // Assert
    expect(engine.panel().tabs.map(({ id }) => id)).toEqual(['tab-1'])
    expect((await fieldOf(panel)).text).toBe('')
    // Claude Code keeps what was typed in a field by its key, also while it is not drawn, and the kit does not
    expect((await fieldOf(panel)).key).not.toBe(before.key)
  })

  test('the field stays the same one while an answer arrives, behind another tab and in a hidden panel, so it keeps its text and the keys', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    const { key } = await fieldOf(panel)

    // Act and Assert
    await ask(panel, 'Why Tauri?')
    await answer($, 'It is small.')
    expect((await fieldOf(panel)).key).toBe(key)
    await panel.press({ key: 'add' })
    await panel.press({ key: 'show-tab-1' })
    expect((await fieldOf(panel)).key).toBe(key)
    await typeCommand($)
    await typeCommand($)
    expect((await fieldOf(panel)).key).toBe(key)
  })

  test('a tab in what was typed is still a tab after another tab was shown, since Enter sends what the field holds', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await typeText(panel, 'all:\n\tmake')

    // Act
    await panel.press({ key: 'add' })
    await panel.press({ key: 'show-tab-1' })

    // Assert
    expect((await fieldOf(panel)).text).toBe('all:\n\tmake')
  })

  test('the button sends what was typed and empties the field', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await typeText(panel, 'Why Tauri?')

    // Act
    await panel.press({ key: 'send' })
    const between = (await fieldOf(panel)).text
    await engine.clock.advance(50)

    // Assert
    expect(engine.spawned).toHaveLength(1)
    expect((await fieldOf(panel)).text).toBe('')
    // The field takes a text only when it differs from the one it was last given
    expect(between).not.toBe('')
  })

  test('blanks alone are no question', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)

    // Act
    await ask(panel, '  \n ')

    // Assert
    expect(engine.spawned).toEqual([])
    expect(engine.chats()['tab-1']?.turns).toEqual([])
  })

  test('no button of the chat stands before the field, where a new one would take the keys from it and the next question would go to the main chat', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    await answer($, 'It is small.')

    // Act
    const keys = (node: unknown): string[] => {
      const { type, props, children = [] } = (node ?? {}) as { type?: string; props?: { key?: string }; children?: unknown[] }
      return [...(type === 'Button' || type === 'Input' ? [String(props?.key)] : []), ...children.flatMap(keys)]
    }
    const order = keys(await panel.drawn())

    // Assert
    expect(order.indexOf('copy-0')).toBeGreaterThan(order.indexOf((await fieldOf(panel)).key))
  })
})

describe('how a turn ends, with a question that waits', () => {
  /** Asks a question whose answer has begun, and a second one that waits. */
  const askTwo = async ($: Parameters<typeof chatWorld>[0], on: Parameters<typeof chatWorld>[1]) => {
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    await stream($, ['As far as I'])
    await ask(panel, 'second')
    expect(await chatOf(panel)).toEqual(['first', 'Working for 0s', 'As far as I', 'second', 'Queued', '×'])
    expect(engine.sent).toEqual([])
    return { engine, panel }
  }

  test('an answer: the next question goes out', async ($, on) => {
    // Arrange
    const { engine, panel } = await askTwo($, on)

    // Act
    await endTurn($, 'answer')

    // Assert
    expect(engine.sent).toEqual(['agent-1: second'])
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'As far as I', 'Copy', 'second', 'Working for 0s', 'Thinking'])
  })

  test('stop: what has arrived stays, and the next question goes out', async ($, on) => {
    const { engine, panel } = await askTwo($, on)

    await panel.press({ key: 'stop' })
    expect(engine.stopped).toEqual(['agent-1'])
    await endTurn($, 'aborted')

    expect(engine.sent).toEqual(['agent-1: second'])
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'As far as I', 'Stopped', 'second', 'Working for 0s', 'Thinking'])
  })

  for (const order of ['before', 'after'] as const) {
    test(`an error, its reason named ${order} the end: what has arrived stays, the reason shows, and the next question waits for Retry`, async ($, on) => {
      // Arrange
      const { engine, panel } = await askTwo($, on)

      // Act
      if (order === 'before') await nameFailure($, 'API Error: 529 overloaded')
      await endTurn($, 'error')
      if (order === 'after') await nameFailure($, 'API Error: 529 overloaded')

      // Assert
      expect(engine.sent).toEqual([])
      expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'As far as I', 'Failed: API Error: 529 overloaded', 'Retry', 'second', 'Queued', '×'])
    })
  }

  test('a refusal: its explanation shows, and the next question waits', async ($, on) => {
    // Arrange
    const { engine, panel } = await askTwo($, on)

    // Act
    await endTurn($, 'refusal')

    // Assert
    expect(engine.sent).toEqual([])
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'As far as I', 'Failed: I cannot help with that.', 'Retry', 'second', 'Queued', '×'])
  })

  test('Retry after an error asks for the last answer and does not send the question twice; then the next question goes out', async ($, on) => {
    // Arrange
    const { engine, panel } = await askTwo($, on)
    await endTurn($, 'error')

    // Act
    await panel.press({ key: 'retry-0' })

    // Assert
    expect(engine.sent).toEqual(['agent-1: Answer my last question.'])
    expect(await chatOf(panel)).toEqual(['first', 'Working for 0s', 'Thinking', 'second', 'Queued', '×'])
    await beginTurn($)
    await answer($, 'The whole answer.')
    expect(engine.sent).toEqual(['agent-1: Answer my last question.', 'agent-1: second'])
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'The whole answer.', 'Copy', 'second', 'Working for 0s', 'Thinking'])
  })

  test('no agent starts: the reason shows, the next question waits, and Retry asks the first one again', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    engine.spawnRefusal = 'Too many agents run.'
    engine.spawnMs = 100
    const panel = await openChat($)
    await ask(panel, 'first')
    await ask(panel, 'second')

    // Act
    await engine.clock.advance(100)

    // Assert
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'Failed: Too many agents run.', 'Retry', 'second', 'Queued', '×'])
    engine.spawnRefusal = null
    engine.spawnMs = 0
    await panel.press({ key: 'retry-0' })
    expect(engine.spawned[1]).toEndWith('\n\nfirst')
    await answer($, 'The answer.', { agentId: 'agent-2' })
    expect(engine.sent).toEqual(['agent-2: second'])
  })

  test('a later question that does not reach the agent shows why, and Retry sends the question itself', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    await answer($, 'One.')
    engine.sendRefusal = 'No agent by that name.'

    // Act
    await ask(panel, 'second')

    // Assert
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'One.', 'Copy', 'second', 'Worked for 0s', 'Failed: No agent by that name.', 'Retry'])
    engine.sendRefusal = null
    await panel.press({ key: 'retry-1' })
    expect(engine.sent).toEqual(['agent-1: second'])
  })

  test('× takes a waiting question back into the field, over what was typed since', async ($, on) => {
    // Arrange
    const { engine, panel } = await askTwo($, on)
    await typeText(panel, 'third')

    // Act
    await panel.press({ key: 'unqueue-0' })
    await engine.clock.advance(50)

    // Assert
    expect((await fieldOf(panel)).text).toBe('second\nthird')
    await endTurn($, 'answer')
    expect(engine.sent).toEqual([])
  })

  test('× pressed just as the answer ends, which sends that question, does not take back the one after it', async ($, on) => {
    // Arrange
    const { engine, panel } = await askTwo($, on)
    await ask(panel, 'third')

    // Act
    engine.slowWrite = 'chats'
    const press = panel.press({ key: 'unqueue-0' })
    await endTurn($, 'answer')
    await engine.clock.advance(60)
    await press

    // Assert
    expect(engine.sent).toEqual(['agent-1: second'])
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'As far as I', 'Copy', 'second', 'Working for 0s', 'Thinking', 'third', 'Queued', '×'])
    expect((await fieldOf(panel)).text).toBe('')
  })

  test('stop pressed while a later question is on its way to the agent stops its answer, which does not come all the same', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    await answer($, 'One.')
    engine.sendMs = 10
    await ask(panel, 'second')

    // Act: until the question is there, Claude Code finds nothing to stop
    engine.isStoppable = false
    await panel.press({ key: 'stop' })
    engine.isStoppable = true
    await engine.clock.advance(10)
    await beginTurn($, { turnId: 't2' })

    // Assert
    expect(engine.stopped).toEqual(['agent-1'])
    await endTurn($, 'aborted', { turnId: 't2' })
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'One.', 'Copy', 'second', 'Worked for 0s', 'Stopped'])
  })

  test('stop pressed before the agent has started stops it as soon as it has', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    engine.spawnMs = 100
    const panel = await openChat($)
    await ask(panel, 'first')

    // Act
    await panel.press({ key: 'stop' })
    expect(engine.stopped).toEqual([])
    await engine.clock.advance(100)

    // Assert
    expect(engine.stopped).toEqual(['agent-1'])
  })

  test('stop on a side agent that is gone: nothing else would end its answer, so it says Stopped, and the next question goes out', async ($, on) => {
    // Arrange
    const { engine, panel } = await askTwo($, on)
    engine.isStoppable = false

    // Act
    await panel.press({ key: 'stop' })

    // Assert
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'As far as I', 'Stopped', 'second', 'Working for 0s', 'Thinking'])
    expect(engine.sent).toEqual(['agent-1: second'])
  })

  test('stop pressed just as the answer ends does not end the next question, whose answer shows', async ($, on) => {
    // Arrange
    const { engine, panel } = await askTwo($, on)
    engine.stopMs = 20
    engine.isStoppable = false

    // Act
    await panel.press({ key: 'stop' })
    await endTurn($, 'answer')
    await beginTurn($, { turnId: 't2' })
    await engine.clock.advance(20)
    await answer($, 'The second answer.', { turnId: 't2' })

    // Assert
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'As far as I', 'Copy', 'second', 'Worked for 0s', 'The second answer.', 'Copy'])
  })
})

describe('a question that needs more than a second to reach the agent, when stop was pressed', () => {
  /** The turn of a side agent for the second question. */
  const SECOND = { turnId: 't2', text: 'The coordinator sent a message while you were working:\nsecond\n\nAddress this before completing your current task.' }

  /** Asks a second question, which arrives after 3 seconds, and presses stop. A second later the chat says `Stopped`. */
  const stopOnItsWay = async ($: Engine, on: On) => {
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    await answer($, 'One.')
    engine.sendMs = 3_000
    await ask(panel, 'second')
    // Until the question is there, Claude Code finds nothing to stop
    engine.isStoppable = false
    const pressed = panel.press({ key: 'stop' })
    await engine.clock.advance(1_000)
    await pressed
    engine.isStoppable = true
    engine.stopped = []
    engine.agents = [{ id: 'agent-1', status: 'running' }]
    return { engine, panel }
  }

  // Claude Code raises the two in either order
  for (const first of ['the turn begins', 'the question is known to be there'] as const) {
    test(`does not start after Stopped: its answer is stopped as soon as the question is there and adds nothing to the chat, when ${first} first`, async ($, on) => {
      // Arrange
      const { engine, panel } = await stopOnItsWay($, on)

      // Act
      if (first !== 'the turn begins') await engine.clock.advance(2_000)
      await beginTurn($, SECOND)
      await stream($, ['As far as I'], SECOND)
      if (first === 'the turn begins') await engine.clock.advance(2_000)
      await endTurn($, 'aborted', SECOND)

      // Assert
      expect(engine.stopped).toEqual(['agent-1'])
      expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'One.', 'Copy', 'second', 'Worked for 1s', 'Stopped'])
      expect(engine.panel().tabs.map(({ isBusy }) => isBusy)).toEqual([false])
    })
  }

  test('does not stop the answer to a question that was sent since', async ($, on) => {
    // Arrange
    const { engine, panel } = await stopOnItsWay($, on)
    engine.sendMs = 0
    await ask(panel, 'third')
    await beginTurn($, { turnId: 't3' })

    // Act
    await engine.clock.advance(2_000)
    await answer($, 'Three.', { turnId: 't3' })

    // Assert
    expect(engine.stopped).toEqual([])
    expect((await chatOf(panel)).slice(-4)).toEqual(['third', 'Worked for 2s', 'Three.', 'Copy'])
  })

  test('and does not arrive at all: a question that was sent since has not failed', async ($, on) => {
    // Arrange
    const { engine, panel } = await stopOnItsWay($, on)
    engine.sendMs = 0
    await ask(panel, 'third')
    await beginTurn($, { turnId: 't3' })

    // Act
    engine.sendRefusal = 'No agent by that name.'
    await engine.clock.advance(2_000)

    // Assert
    expect((await chatOf(panel)).slice(-3)).toEqual(['third', 'Working for 2s', 'Thinking'])
  })

  test('shows its answer when Claude Code refuses to stop it, so that it does not run on unseen', async ($, on) => {
    // Arrange
    const { engine, panel } = await stopOnItsWay($, on)
    engine.stopRefusal = 'blocked by a rule'

    // Act
    await beginTurn($, SECOND)
    await engine.clock.advance(2_000)
    await answer($, 'Two.', SECOND)

    // Assert
    expect(engine.toasts).toEqual(['Could not stop the answer: blocked by a rule'])
    expect((await chatOf(panel)).slice(-5)).toEqual(['second', 'Worked for 1s', 'Stopped', 'Two.', 'Copy'])
  })

  test('shows its answer whole when the refusal comes while the answer arrives', async ($, on) => {
    // Arrange
    const { engine, panel } = await stopOnItsWay($, on)
    engine.stopRefusal = 'blocked by a rule'
    await beginTurn($, SECOND)

    // Act
    let isFirst = true
    await stream($, ['Two ', 'and more.'], SECOND, async () => {
      if (isFirst) await engine.clock.advance(2_000)
      isFirst = false
    })
    await endTurn($, 'answer', SECOND)

    // Assert
    expect((await chatOf(panel)).slice(-5)).toEqual(['second', 'Worked for 1s', 'Stopped', 'Two and more.', 'Copy'])
  })

  test('brings no chat back whose tab was closed meanwhile, also when Claude Code refuses to stop it', async ($, on) => {
    // Arrange
    const { engine, panel } = await stopOnItsWay($, on)
    engine.agents = []
    await panel.press({ key: 'close-tab-1' })
    engine.agents = [{ id: 'agent-1', status: 'running' }]
    engine.stopRefusal = 'blocked by a rule'

    // Act
    await engine.clock.advance(2_000)

    // Assert
    expect(engine.toasts).toEqual(['Could not stop the answer: blocked by a rule'])
    expect(engine.chats()).toEqual({})
  })
})

describe('the text that arrives, when its writes overtake each other', () => {
  test('an answer is kept whole, also when an earlier part of it is written last', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')

    // Act
    let isFirst = true
    await stream($, ['It is ', 'small.'], {}, async () => {
      if (!isFirst) return
      isFirst = false
      engine.slowWrite = 'live'
      await engine.clock.advance(100)
    })
    await engine.clock.advance(10)
    await endTurn($)

    // Assert
    expect(await chatOf(panel)).toEqual(['Why Tauri?', 'Worked for 0s', 'It is small.', 'Copy'])
  })

  test('the text of a stopped answer does not come into the next one, also when it is written after the stop', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    await ask(panel, 'second')

    // Act: the last write of the first answer is slow, and the stop sends the next question meanwhile
    await stream($, ['As far as I'], {}, async () => {
      engine.slowWrite = 'live'
      void endTurn($, 'aborted').then(() => engine.clock.advance(10))
    })
    const between = (await chatOf(panel)).slice(-3)
    await beginTurn($, { turnId: 't2' })
    await answer($, 'The second answer.', { turnId: 't2' })

    // Assert
    expect(between).toEqual(['second', 'Working for 0s', 'Thinking'])
    expect((await chatOf(panel)).slice(-4)).toEqual(['second', 'Worked for 0s', 'The second answer.', 'Copy'])
  })
})

describe('a stop or a Retry that Claude Code refuses', () => {
  test('a refused stop says why, the answer goes on, and the next question waits', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'one')
    await ask(panel, 'two')
    engine.agents = [{ id: 'agent-1', status: 'running' }]
    engine.stopRefusal = 'blocked by a rule'

    // Act
    await panel.press({ key: 'stop' })
    await engine.clock.advance(100)

    // Assert
    expect(engine.sent).toEqual([])
    expect(engine.toasts).toEqual(['Could not stop the answer: blocked by a rule'])
    expect(await chatOf(panel)).not.toContain('Stopped')
    // The button works again
    engine.stopRefusal = null
    await panel.press({ key: 'stop' })
    expect(engine.stopped).toEqual(['agent-1'])
  })

  test('× stops the agent also when the question to it is stuck on its way', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'one')
    await answer($, 'first')
    engine.sendMs = 30_000
    await ask(panel, 'two')

    // Act
    const closing = panel.press({ key: 'close-tab-1' })
    for (let second = 0; second < 5; second++) await engine.clock.advance(1_000)

    // Assert
    expect(engine.stopped).toEqual(['agent-1'])
    expect(engine.panel().tabs).toEqual([])
    await engine.clock.advance(30_000)
    await closing
  })

  test('a Retry that does not reach the agent, pressed again, still does not send the question twice', async ($, on) => {
    // Arrange: the agent has the question, its answer failed
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'one')
    await nameFailure($, 'API Error: 529 Overloaded')
    await endTurn($, 'error')
    engine.sendRefusal = 'the agent is busy'
    await panel.press({ key: 'retry-0' })
    await engine.clock.advance(100)

    // Act
    engine.sendRefusal = null
    await panel.press({ key: 'retry-0' })

    // Assert
    expect(engine.sent).toEqual(['agent-1: Answer my last question.'])
  })
})

describe('a turn nobody asked for', () => {
  test('a command that ends after the answer adds its text under it', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Run the tests')
    await answer($, 'They run.')

    // Act
    await beginTurn($, { text: '[SYSTEM NOTIFICATION - NOT USER INPUT]\n<task-notification>…</task-notification>', turnId: 't2' })
    await answer($, 'They are green.', { turnId: 't2' })

    // Assert
    expect(await chatOf(panel)).toEqual(['Run the tests', 'Worked for 0s', 'They run.', 'Copy', 'They are green.', 'Copy'])
  })

  test('after a failed question it does not send the one that waits, which waits for Retry', async ($, on) => {
    // Arrange: a question failed, and another one waits
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Run the tests')
    await ask(panel, 'And now?')
    await nameFailure($, 'API Error: 529 Overloaded')
    await endTurn($, 'error')

    // Act: a command the agent had left running ends
    await beginTurn($, { text: '<task-notification>…</task-notification>', turnId: 't2' })
    await answer($, 'They are green.', { turnId: 't2' })

    // Assert
    expect(engine.sent).toEqual([])
    await panel.press({ key: 'retry-0' })
    expect(engine.sent).toEqual(['agent-1: Answer my last question.'])
    await beginTurn($, { turnId: 't3' })
    await answer($, 'They ran.', { turnId: 't3' })
    expect(engine.sent).toEqual(['agent-1: Answer my last question.', 'agent-1: And now?'])
  })

  test('a question asked meanwhile waits for its end', async ($, on) => {
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Run the tests')
    await answer($, 'They run.')
    await beginTurn($, { text: '<task-notification>…</task-notification>', turnId: 't2' })

    await ask(panel, 'And now?')
    expect(engine.sent).toEqual([])
    await answer($, 'They are green.', { turnId: 't2' })

    expect(engine.sent).toEqual(['agent-1: And now?'])
  })
})

describe('several side chats', () => {
  test('two chats answer at the same time, each in its own tab', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'one')
    await panel.press({ key: 'add' })
    await panel.press({ key: 'open-side-chat' })
    await ask(panel, 'two')

    // Act
    await answer($, 'Second.', { agentId: 'agent-2' })

    // Assert
    expect(await chatOf(panel)).toEqual(['two', 'Worked for 0s', 'Second.', 'Copy'])
    expect(engine.panel().tabs.map(({ isBusy }) => isBusy)).toEqual([true, false])
    await answer($, 'First.', { agentId: 'agent-1' })
    await panel.press({ key: 'show-tab-1' })
    expect(await chatOf(panel)).toEqual(['one', 'Worked for 0s', 'First.', 'Copy'])
  })
})

describe('a chat too long to draw whole', () => {
  /** 2,000 paragraphs of 100 characters. */
  const LONG = Array.from({ length: 2000 }, (_, number) => `Paragraph ${number} `.padEnd(98, 'x')).join('\n\n')

  test('the newest part shows, and Show earlier puts the part before it in its place', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Tell me everything')

    // Act
    await answer($, LONG)
    const newest = (await chatOf(panel)).join('')

    // Assert: with room for the field under 100,000 characters
    expect(newest.length).toBeLessThanOrEqual(80_100)
    expect(newest.length).toBeGreaterThan(20_000)
    expect(newest).toContain('Paragraph 1999 ')
    expect(newest).not.toContain('Tell me everything')
    await panel.press({ key: 'earlier' })
    const before = (await chatOf(panel)).join('')
    expect(before).not.toContain('Paragraph 1999 ')
    expect(before.length).toBeLessThanOrEqual(80_100)
    while ((await panel.find({ key: 'earlier' })) !== undefined) await panel.press({ key: 'earlier' })
    expect((await chatOf(panel)).join('')).toStartWith('Tell me everything')
    // ↓ goes back to the newest part
    await panel.press({ key: 'to-end' })
    expect((await chatOf(panel)).join('')).toBe(newest)
  })

  test('every paragraph is in one of the parts', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Tell me everything')
    await answer($, LONG)

    // Act
    const parts = [(await chatOf(panel)).join('\n')]
    while ((await panel.find({ key: 'earlier' })) !== undefined) {
      await panel.press({ key: 'earlier' })
      parts.push((await chatOf(panel)).join('\n'))
    }

    // Assert
    expect(Array.from({ length: 2000 }, (_, number) => `Paragraph ${number} `).filter(words => !parts.some(part => part.includes(words)))).toEqual([])
  })

  test('a code block that is cut stays a code block on both sides', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Show me the file')

    // Act
    await answer($, `The file:\n\n\`\`\`rust\n${'let a = 1;\n'.repeat(10_000)}\`\`\`\n\nThat is all.`)

    // Assert
    const pieces = (await panel.findAll({ type: 'Markdown' })).map(({ text }) => text)
    expect(pieces).toHaveLength(2)
    expect(pieces[0]).toStartWith('```rust\nlet a = 1;')
    expect(pieces[0]).toEndWith('let a = 1;\n```')
    expect(pieces[1]).toStartWith('```rust\nlet a = 1;')
  })

  test('a code block whose first line is longer than a part is cut and drawn', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Show me the bundle')

    // Act
    await answer($, `\`\`\`${'x'.repeat(100_000)} end`)

    // Assert
    const pieces = (await panel.findAll({ type: 'Markdown' })).map(({ text }) => text)
    expect(pieces.at(-1)).toEndWith('x end')
    expect(pieces.every(text => text.length <= 40_000)).toBe(true)
  })

  test('a question of a whole pasted file leaves room for the answer and the field', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)

    // Act
    await ask(panel, 'x'.repeat(150_000))

    // Assert
    expect((await chatOf(panel))[0]).toBe(`${'x'.repeat(5000)}…`)
  })
})

describe('the place where one reads', () => {
  /** The person scrolls with the wheel. */
  const scroll = ($: Parameters<typeof chatWorld>[0], offset: number, contentRows = 100) =>
    $.ui.scroll({ component: 'Pane', requestId: 'sidepanel', offset, by: -1, bodyRows: 30, contentRows, origin: { kind: 'person' } } as never)

  test('↓ shows once one has scrolled up, and goes away at the end', async ($, on) => {
    // Arrange
    chatWorld($, on)
    on('ui.scroll', () => ({}))
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    expect(await panel.find({ key: 'to-end' })).toBeUndefined()

    // Act
    await scroll($, 40)

    // Assert
    expect(await panel.find({ key: 'to-end' })).toBeDefined()
    await scroll($, 70)
    expect(await panel.find({ key: 'to-end' })).toBeUndefined()
  })

  test('a chat that was left at a row is marked there when it shows again', async ($, on) => {
    // Arrange
    chatWorld($, on)
    on('ui.scroll', () => ({}))
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    await scroll($, 40)

    // Act
    await panel.press({ key: 'add' })
    await panel.press({ key: 'show-tab-1' })

    // Assert
    expect((await panel.find({ key: 'place-tab-1-40' }))?.props).toMatchObject({ position: 'absolute', top: 40 })
  })

  test('a part that Show earlier brought is not marked at the row of the part before, when its tab shows again', async ($, on) => {
    // Arrange
    chatWorld($, on)
    on('ui.scroll', () => ({}))
    const panel = await openChat($)
    await ask(panel, 'Tell me everything')
    await answer($, Array.from({ length: 2000 }, (_, number) => `Paragraph ${number} `.padEnd(98, 'x')).join('\n\n'))
    await scroll($, 3)

    // Act
    await panel.press({ key: 'earlier' })
    await panel.press({ key: 'add' })
    await panel.press({ key: 'show-tab-1' })

    // Assert
    expect((await chatOf(panel)).join('')).not.toContain('Paragraph 1999 ')
    expect(await panel.find({ key: 'place-tab-1-3' })).toBeUndefined()
  })

  test('the row of a chat is not taken for the one of the chat that /resume brings into a tab of the same id', async ($, on) => {
    // Arrange
    const tabs = { tabs: [{ id: 'tab-1', tool: 'side-chat', title: 'Tauri', isBusy: false }], activeId: 'tab-1' }
    const engine = chatWorld($, on, { 'session:session-b': { version: 1, savedAt: 1, tabs, chats: { 'tab-1': { agentId: 'agent-old', turns: [{ question: 'Why Rust?', askedAt: 1000, end: { kind: 'answered', at: 9000 } }] } } } })
    engine.records.set('agent-old', [])
    on('ui.scroll', () => ({}))
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    await scroll($, 40)

    // Act
    await engine.swap('resume', 'session-b')
    await panel.redraw()
    await panel.press({ key: 'add' })
    await panel.press({ key: 'show-tab-1' })

    // Assert
    expect(await chatOf(panel)).toContain('Why Rust?')
    expect(await panel.find({ key: 'place-tab-1-40' })).toBeUndefined()
  })

  test('a long answer that goes on does not push the part one reads off the page', async ($, on) => {
    // Arrange
    chatWorld($, on)
    on('ui.scroll', () => ({}))
    const panel = await openChat($)
    await ask(panel, 'Tell me everything')
    await stream($, ['The beginning. ', 'word '.repeat(7000)])
    await scroll($, 0)

    // Act
    await stream($, ['word '.repeat(40_000)])

    // Assert
    expect((await chatOf(panel)).join('')).toContain('The beginning.')
  })
})

test('a side chat works in a folder without Git and without the panel being wide', async ($, on) => {
  // Arrange
  const engine = chatWorld($, on)
  const panel = await openChat($, { columns: 24, rows: 14 })

  // Act
  await ask(panel, 'Why Tauri?')
  await answer($, 'It is small.')

  // Assert
  expect(await chatOf(panel)).toEqual(['Why Tauri?', 'Worked for 0s', 'It is small.', 'Copy'])
  expect(engine.stopped).toEqual([])
})
