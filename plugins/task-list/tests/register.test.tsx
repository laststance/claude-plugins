import { describe, expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import type { Plan, PlanUpdate } from '../types'

type Engine = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]

/**
 * Stands for the engine beneath the mod. Every test calls it first, because nothing answers the mod's calls otherwise.
 *
 * @param on - The test's own hooks, which sit beneath the mod.
 * @returns The names of the registered tools, and `plan()`, the list the mod has stored.
 * @example
 * const { plan } = world(on)
 * plan() // => undefined until Claude sends a list
 */
function world(on: On) {
  const state = new Map<string, unknown>()
  const tools: string[] = []
  on('tool.register', (_, event) => {
    tools.push(event.name)
    return { value: { tool: `mcp__task-list__${event.name}` } } as never
  })
  on('state.get', (_, event) => ({ value: { value: state.get(event.key) as never, version: 1 } }))
  on('state.set', (_, event) => {
    state.set(event.key, event.value)
    return { value: { isSet: true, version: 1 } }
  })
  on('session.start', (_, event) => ({ cwd: event.cwd }))
  on('prompt.submit', (_, event) => ({ text: event.text }))
  on('turn.start', (_, event) => ({ turnId: event.turnId }))
  on('turn.complete', (_, event) => ({ text: event.answer }))
  on('classic.Stop', () => ({}))
  on('classic.SessionStart', () => ({}))
  on('tool.offer', () => ({ isOffered: true }))
  on('prompt.compose', () => ({ sections: [{ id: 'lean_body', text: 'engine', scope: 'shared' }] }))
  on('ui.render', ($, event) => {
    const { Text } = $.ui.resolve(event)
    return <Text>engine</Text>
  })
  return { tools, plan: () => state.get('plan') as Plan | null | undefined }
}

/**
 * Claude calls `update_plan`.
 *
 * @returns What Claude reads: a `result`, or a `deny` with the reason.
 * @example
 * await send($, { advance: true })
 */
const send = ($: Engine, input: PlanUpdate) =>
  $.tool.call({ tool: 'mcp__task-list__update_plan', ...input } as never) as Promise<{ result?: unknown; deny?: string; isError?: true; text?: string }>

/**
 * A turn begins: the prompt arrives (`prompt.submit`), then the turn starts (`turn.start`).
 *
 * @param kind - `composer` for what the person types, `task-notification` for background work that wakes Claude.
 * @example
 * await ask($, 't1')
 */
const ask = async ($: Engine, turnId: string, kind: 'composer' | 'task-notification' = 'composer') => {
  await $.prompt.submit({ text: 'do it', origin: { kind } } as never)
  await $.turn.start({ text: 'do it', turnId })
}

/**
 * The turn ends: `classic.Stop` when Claude is done by itself, then `turn.complete`.
 *
 * @param background - What still runs in the background at that moment.
 * @example
 * await end($, 't1', 'aborted') // the person pressed Esc
 */
const end = async ($: Engine, turnId: string, reason: 'answer' | 'aborted' = 'answer', background: object[] = []) => {
  // The engine raises Stop only for a turn that ends by itself
  if (reason === 'answer') await $.classic.Stop({ stop_hook_active: false, background_tasks: background } as never)
  await $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: reason === 'aborted', turnId, reason } as never)
}

const THREE: PlanUpdate = {
  intro: 'バグを直します。',
  items: [
    { content: '調べる', status: 'in_progress' },
    { content: '直す', status: 'pending' },
    { content: 'テストする', status: 'pending' },
  ],
}

/** Six steps, the fourth in progress. */
const SIX: PlanUpdate = {
  intro: 'i',
  items: ['a', 'b', 'c', 'd', 'e', 'f'].map((content, index) => ({ content, status: index < 3 ? 'completed' : index === 3 ? 'in_progress' : 'pending' })),
}

/**
 * Draws what stands above the prompt, as the terminal does. The two helpers below call it, each to read another part of the drawing.
 *
 * @param maxRows - The rows the terminal has for it.
 * @returns The drawing; the caller unmounts it.
 * @example
 * const ui = await mountAbovePrompt($)
 * (await ui.findAll({ type: 'Text' }))[0]?.text // => '◐ Fix add'
 */
const mountAbovePrompt = ($: Engine, maxRows = 30) =>
  $.ui.mount({
    plugin: 'task-list',
    surface: 'terminal',
    component: 'AbovePrompt',
    requestId: 'above-prompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows, bodyColumns: 80, scroll: { offset: 0, bodyRows: maxRows }, view: {} },
  } as never)

/**
 * Reads what stands above the prompt. Tests call it after a step moves, to see what the person sees.
 *
 * @param maxRows - The rows the terminal has for it.
 * @returns The mod's rows, without the one that stands for the engine beneath them.
 * @example
 * await rowsAbovePrompt($) // => ['✔ 3 steps done']
 */
const rowsAbovePrompt = async ($: Engine, maxRows = 30) => {
  const ui = await mountAbovePrompt($, maxRows)
  const rows = (await ui.findAll({ type: 'Text' })).map(row => row.text)
  await ui.unmount()
  return rows.filter(row => row !== 'engine')
}

/**
 * Reads the free space around the rows above the prompt. Their text does not hold it, so {@link rowsAbovePrompt} cannot show it.
 *
 * @param maxRows - The rows the terminal has for it.
 * @returns The free columns before them, and the free rows between them and what stands above.
 * @example
 * await marginsAbovePrompt($) // => { left: 2, top: 1 }
 */
const marginsAbovePrompt = async ($: Engine, maxRows = 30) => {
  const ui = await mountAbovePrompt($, maxRows)
  // The engine draws a Box of its own around the mod's
  const boxes = await ui.findAll({ type: 'Box' })
  await ui.unmount()
  const { paddingLeft: left, paddingTop: top } = boxes.at(-1)?.props ?? {}
  return { left, top }
}

describe('the list above the prompt', () => {
  test('shows the intro, the step in progress and the steps left', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')

    // Act
    await send($, THREE)

    // Assert
    expect(await rowsAbovePrompt($)).toEqual(['バグを直します。', '◐ 調べる', '◌ 直す', '◌ テストする'])
  })

  test('advance checks off the step in progress and starts the next', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, THREE)

    // Act
    await send($, { advance: true })

    // Assert
    expect(await rowsAbovePrompt($)).toEqual(['バグを直します。', '✔ 調べる', '◐ 直す', '◌ テストする'])
  })

  test('done and start move steps out of order', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, THREE)

    // Act
    await send($, { done: [1, 2], start: 3 })

    // Assert
    expect(await rowsAbovePrompt($)).toEqual(['バグを直します。', '✔ 調べる', '✔ 直す', '◐ テストする'])
  })

  test('a step that goes on in a subagent stays in progress while the next one begins', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, THREE)

    // Act
    await send($, { start: 2 })
    const sideBySide = await rowsAbovePrompt($)
    await send($, { advance: true })

    // Assert
    expect(sideBySide).toEqual(['バグを直します。', '◐ 調べる', '◐ 直す', '◌ テストする'])
    expect(await rowsAbovePrompt($)).toEqual(['バグを直します。', '◐ 調べる', '✔ 直す', '◐ テストする'])
  })

  test('a low terminal keeps the step in progress in view', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, SIX)

    // Act
    const five = await rowsAbovePrompt($, 5)
    const four = await rowsAbovePrompt($, 4)
    const three = await rowsAbovePrompt($, 3)
    const one = await rowsAbovePrompt($, 1)

    // Assert
    expect(five).toEqual(['i', '  +2 above', '✔ c', '◐ d', '  +2 below'])
    expect(four).toEqual(['i', '  +3 above', '◐ d', '  +2 below'])
    expect(three).toEqual(['◐ d'])
    expect(one).toEqual(['◐ d'])
  })

  test('a low terminal shows the step in progress, not an earlier one that was skipped', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, { intro: 'i', items: ['a', 'b', 'c', 'd', 'e', 'f'].map(content => ({ content, status: 'pending' })) })

    // Act
    await send($, { start: 5 })

    // Assert
    expect(await rowsAbovePrompt($, 5)).toEqual(['i', '  +3 above', '◌ d', '◐ e', '  +1 below'])
  })

  test('starts two columns in, under the text of the rows above it, while Claude works and when it is done', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, { items: [{ content: 'Fix add', status: 'in_progress' }] })

    // Act
    const whileWorking = await marginsAbovePrompt($)
    await end($, 't1')
    const whenDone = await marginsAbovePrompt($)

    // Assert
    expect(whileWorking.left).toBe(2)
    expect(whenDone.left).toBe(2)
  })

  test('a blank row parts it from the row above, while Claude works and when it is done', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, { items: [{ content: 'Fix add', status: 'in_progress' }] })

    // Act
    const whileWorking = await marginsAbovePrompt($)
    await end($, 't1')
    const whenDone = await marginsAbovePrompt($)

    // Assert
    expect(whileWorking.top).toBe(1)
    expect(whenDone.top).toBe(1)
  })

  test('a low terminal gives up the blank row before it gives up a step', async ($, on) => {
    // Arrange: an intro and three steps
    world(on)
    await ask($, 't1')
    await send($, THREE)

    // Act
    const five = await marginsAbovePrompt($, 5)
    const four = await marginsAbovePrompt($, 4)
    const rowsInFour = await rowsAbovePrompt($, 4)
    const three = await marginsAbovePrompt($, 3)
    await send($, { done: [1, 2, 3] })
    const doneInOne = await marginsAbovePrompt($, 1)

    // Assert
    expect(five.top).toBe(1)
    expect(four.top).toBe(0)
    expect(rowsInFour).toEqual(['バグを直します。', '◐ 調べる', '◌ 直す', '◌ テストする'])
    expect(three.top).toBe(0)
    expect(doneInOne.top).toBe(0)
  })

  test('nothing is drawn before Claude sends a list', async ($, on) => {
    // Arrange
    world(on)

    // Act
    const rows = await rowsAbovePrompt($)

    // Assert
    expect(rows).toEqual([])
  })
})

describe('when a turn ends', () => {
  test('the last step is checked off without another call', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, THREE)
    await send($, { done: [1, 2], start: 3 })

    // Act
    await end($, 't1')

    // Assert
    expect(await rowsAbovePrompt($)).toEqual(['✔ 3 steps done'])
  })

  test('steps that are left are not shown as done', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, THREE)

    // Act
    await end($, 't1')

    // Assert
    expect(await rowsAbovePrompt($)).toEqual(['バグを直します。', '◐ 調べる', '◌ 直す', '◌ テストする'])
  })

  test('the last step stays in progress while background work runs, and is done after the turn that work starts', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, { items: [{ content: 'CI を待つ', status: 'in_progress' }] })

    // Act
    await end($, 't1', 'answer', [{ id: 'b1', type: 'shell', status: 'running' }])
    const whileWaiting = await rowsAbovePrompt($)
    await ask($, 't2', 'task-notification')
    await end($, 't2')

    // Assert
    expect(whileWaiting).toEqual(['◐ CI を待つ'])
    expect(await rowsAbovePrompt($)).toEqual(['✔ 1 step done'])
  })

  test('Esc leaves the list where Claude stopped', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, { items: [{ content: '直す', status: 'in_progress' }] })

    // Act
    await end($, 't1', 'aborted')

    // Assert
    expect(await rowsAbovePrompt($)).toEqual(['◐ 直す'])
  })
})

describe('a subagent beside the main conversation', () => {
  test('all steps are done once the turn its report starts has ended', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, THREE)
    await send($, { start: 2 })
    await send($, { advance: true })

    // Act
    await end($, 't1', 'answer', [{ id: 'a1', type: 'subagent', status: 'running' }])
    await ask($, 't2', 'task-notification')
    await end($, 't2')

    // Assert
    expect(await rowsAbovePrompt($)).toEqual(['✔ 3 steps done'])
  })
})

describe('the next request', () => {
  test('takes a finished list off the screen', async ($, on) => {
    // Arrange
    const { plan } = world(on)
    await ask($, 't1')
    await send($, { items: [{ content: '直す', status: 'in_progress' }] })
    await end($, 't1')

    // Act
    await ask($, 't2')

    // Assert
    expect(plan()).toBe(null)
  })

  test('an interrupted list that Claude does not use again goes away, and is not shown as done', async ($, on) => {
    // Arrange
    const { plan } = world(on)
    await ask($, 't1')
    await send($, THREE)
    await end($, 't1', 'aborted')

    // Act
    await ask($, 't2')
    await end($, 't2')

    // Assert
    expect(plan()).toBe(null)
  })
})

describe('what Claude is told', () => {
  test('a move without a list asks for the whole plan', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')

    // Act
    const answer = await send($, { advance: true })

    // Assert
    expect(JSON.stringify(answer)).toContain('No task list stands')
  })

  test('a step number that does not exist is refused', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, THREE)

    // Act
    const answer = await send($, { start: 4 })

    // Assert
    expect(JSON.stringify(answer)).toContain('numbered 1 to 3')
  })

  test('after a compaction it reads the list as it stands', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, THREE)
    await send($, { advance: true })

    // Act
    const { additionalContext } = await $.classic.SessionStart({ source: 'compact' } as never)

    // Assert
    expect(additionalContext?.[0]).toContain('1. [completed] 調べる\n2. [in_progress] 直す\n3. [pending] テストする')
  })
})

describe('only in the terminal, only the main conversation', () => {
  test('the terminal gets the tool', async ($, on) => {
    // Arrange
    const { tools } = world(on)

    // Act
    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

    // Assert
    expect(tools).toEqual(['update_plan'])
  })

  test('Claude Desktop, which has its own list, does not', async ($, on) => {
    // Arrange
    const { tools } = world(on)

    // Act
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    const { sections } = await $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: ['desktop'], tools: ['Bash'], outputStyle: null, traits: [] })

    // Assert
    expect(tools).toEqual([])
    expect(sections.map(section => section.id)).toEqual(['lean_body'])
  })

  test('a subagent is not offered the tool', async ($, on) => {
    // Arrange
    world(on)

    // Act
    const offer = await $.tool.offer({ tool: 'mcp__task-list__update_plan', provider: { kind: 'plugin', name: 'task-list' }, for: 'list', agentId: 'a1' } as never)

    // Assert
    expect(offer.isOffered).toBe(false)
  })
})
