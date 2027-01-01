import { describe, expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import type { Plan, PlanUpdate } from '../types'

type Engine = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]

/** Stands for the engine beneath the mod, and keeps what the mod stores and registers. */
function world(on: On) {
  const state = new Map<string, unknown>()
  const tools: string[] = []
  on('tool.register', (_, e) => {
    tools.push(e.name)
    return { value: { tool: `mcp__task-list__${e.name}` } } as never
  })
  on('state.get', (_, e) => ({ value: { value: state.get(e.key) as never, version: 1 } }))
  on('state.set', (_, e) => {
    state.set(e.key, e.value)
    return { value: { isSet: true, version: 1 } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('classic.Stop', () => ({}))
  on('classic.SessionStart', () => ({}))
  on('tool.offer', () => ({ isOffered: true }))
  on('prompt.compose', () => ({ sections: [{ id: 'lean_body', text: 'engine', scope: 'shared' }] }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  return { tools, plan: () => state.get('plan') as Plan | null | undefined }
}

const send = ($: Engine, input: PlanUpdate) =>
  $.tool.call({ tool: 'mcp__task-list__update_plan', ...input } as never) as Promise<{ result?: unknown; deny?: string; isError?: true; text?: string }>

const ask = async ($: Engine, turnId: string, kind: 'composer' | 'task-notification' = 'composer') => {
  await $.prompt.submit({ text: 'do it', origin: { kind } } as never)
  await $.turn.start({ text: 'do it', turnId })
}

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

/** The mod's own rows of the band; the engine's row stands beneath them. */
const band = async ($: Engine, maxRows = 30) => {
  const ui = await $.ui.mount({
    plugin: 'task-list',
    surface: 'terminal',
    component: 'AbovePrompt',
    requestId: 'above-prompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows, bodyColumns: 80, scroll: { offset: 0, bodyRows: maxRows }, view: {} },
  } as never)
  const rows = (await ui.findAll({ type: 'Text' })).map(row => row.text)
  await ui.unmount()
  return rows.filter(row => row !== 'engine')
}

describe('the list above the prompt', () => {
  test('shows the intro, the step in progress and the steps left', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')

    // Act
    await send($, THREE)

    // Assert
    expect(await band($)).toEqual(['バグを直します。', '◐ 調べる', '◌ 直す', '◌ テストする'])
  })

  test('advance checks off the step in progress and starts the next', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, THREE)

    // Act
    await send($, { advance: true })

    // Assert
    expect(await band($)).toEqual(['バグを直します。', '✔ 調べる', '◐ 直す', '◌ テストする'])
  })

  test('done and start move steps out of order', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, THREE)

    // Act
    await send($, { done: [1, 2], start: 3 })

    // Assert
    expect(await band($)).toEqual(['バグを直します。', '✔ 調べる', '✔ 直す', '◐ テストする'])
  })

  test('a low terminal keeps the step in progress in view', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, { intro: 'i', items: ['a', 'b', 'c', 'd', 'e', 'f'].map((content, index) => ({ content, status: index < 3 ? 'completed' : index === 3 ? 'in_progress' : 'pending' })) })

    // Act
    const rows = await band($, 5)

    // Assert
    expect(rows).toEqual(['i', '  +2 above', '✔ c', '◐ d', '  +2 below'])
  })

  test('nothing is drawn before Claude sends a list', async ($, on) => {
    // Arrange
    world(on)

    // Act
    const rows = await band($)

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
    expect(await band($)).toEqual(['✔ 3 steps done'])
  })

  test('steps that are left are not shown as done', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, THREE)

    // Act
    await end($, 't1')

    // Assert
    expect(await band($)).toEqual(['バグを直します。', '◐ 調べる', '◌ 直す', '◌ テストする'])
  })

  test('the last step stays in progress while background work runs, and is done after the turn that work starts', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, { items: [{ content: 'CI を待つ', status: 'in_progress' }] })

    // Act
    await end($, 't1', 'answer', [{ id: 'b1', type: 'shell', status: 'running' }])
    const whileWaiting = await band($)
    await ask($, 't2', 'task-notification')
    await end($, 't2')

    // Assert
    expect(whileWaiting).toEqual(['◐ CI を待つ'])
    expect(await band($)).toEqual(['✔ 1 steps done'])
  })

  test('Esc leaves the list where Claude stopped', async ($, on) => {
    // Arrange
    world(on)
    await ask($, 't1')
    await send($, { items: [{ content: '直す', status: 'in_progress' }] })

    // Act
    await end($, 't1', 'aborted')

    // Assert
    expect(await band($)).toEqual(['◐ 直す'])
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
