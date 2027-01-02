import { describe, expect, test } from 'claude-code/testing'

import { start } from './panelWorld'
import type { Engine, On } from './panelWorld'
import { answer, ask, beginTurn, chatOf, chatWorld, endTurn, fieldOf, openChat, report, stream, submitNotice, typeText } from './side-chat-world'
import type { ChatWorld, Mounted } from './side-chat-world'

/** What the store holds of a session that ended with one side chat. */
const KEPT = {
  'session:session-a': {
    version: 1,
    savedAt: 1,
    tabs: { tabs: [{ id: 'tab-1', tool: 'side-chat', title: 'Tauri', isBusy: false }], activeId: 'tab-1' },
    chats: { 'tab-1': { agentId: 'agent-old', turns: [{ question: 'Why Tauri?', askedAt: 1000, end: { kind: 'answered', at: 9000 } }] } },
  },
}

describe('the report of a side agent never reaches the main chat', () => {
  for (const status of ['completed', 'failed', 'stopped'] as const) {
    test(`when its answer has ${status === 'stopped' ? 'been stopped' : status}`, async ($, on) => {
      // Act
      chatWorld($, on)
      const panel = await openChat($)
      await ask(panel, 'Why Tauri?')
      await endTurn($, status === 'completed' ? 'answer' : status === 'failed' ? 'error' : 'aborted')

      // Assert
      expect((await report($, 'agent-1', { status })).consumed).toBeDefined()
    })
  }

  test('after a reload of the mod, which starts the session hook again', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')

    // Act
    await start($)

    // Assert
    expect((await report($, 'agent-1')).consumed).toBeDefined()
  })

  test('after a restart of Claude Code', async ($, on) => {
    // Arrange
    chatWorld($, on, KEPT)

    // Act
    await start($)

    // Assert
    expect((await report($, 'agent-old')).consumed).toBeDefined()
  })

  test('after its chat was closed', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')

    // Act
    await panel.press({ key: 'close-tab-1' })

    // Assert
    expect((await report($, 'agent-1', { status: 'stopped' })).consumed).toBeDefined()
  })

  test('after /clear, although Claude Code empties what the mod holds', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    // Act
    await engine.swap('clear', 'session-b')

    // Assert
    expect((await report($, 'agent-1', { status: 'stopped' })).consumed).toBeDefined()
  })

  test('while /clear is under way, when Claude Code has emptied what the mod holds', async ($, on) => {
    // Arrange
    const passed: unknown[] = []
    let isSwapping = false
    on('store.get', { key: /./ } as never, (async (_: unknown, e: unknown, next: (e: unknown) => unknown) => {
      if (isSwapping) passed.push((await report($, 'agent-1', { status: 'stopped' })).consumed === undefined)
      return next(e)
    }) as never)
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')

    // Act
    isSwapping = true
    await engine.swap('clear', 'session-b')

    // Assert
    expect(passed).toEqual([false])
  })
})

describe('the report of any other agent passes unchanged', () => {
  test('a /subtask, which is a fork like a side chat', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')

    // Act
    const passed = await report($, 'agent-of-subtask')

    // Assert
    expect(passed.text).toBe('the report')
    expect(passed.consumed).toBeUndefined()
  })
})

describe('the main chat does not hear of what a side chat started', () => {
  /** A side chat whose agent has started a subagent and a command in the background. */
  const withChildren = async ($: Engine, on: On) => {
    on('tool.call', { tool: 'Agent' } as never, (() => ({ result: { agentId: 'agent-child' }, text: 'started' })) as never)
    on('tool.call', { tool: 'Bash' } as never, (() => ({ result: { backgroundTaskId: 'shell-1' }, text: 'started' })) as never)
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Look around')
    await $.tool.call({ tool: 'Agent', description: 'child', prompt: 'look', subagent_type: 'Explore', agentId: 'agent-1' } as never)
    await $.tool.call({ tool: 'Bash', command: 'sleep 100', agentId: 'agent-1' } as never)
    return { engine, panel }
  }

  test('a subagent reports to its side agent, which waits for it', async ($, on) => {
    // Act
    const { engine } = await withChildren($, on)
    engine.agents = [{ id: 'agent-1', status: 'waiting' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]

    // Assert
    expect((await report($, 'agent-child', { parentAgentId: 'agent-1', subagentType: 'Explore' })).text).toBe('the report')
  })

  for (const [name, parentAgentId, agents] of [
    ['its side agent has failed', 'agent-1', [{ id: 'agent-1', status: 'failed' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]],
    ['the agent between it and its side agent has failed', 'agent-between', [{ id: 'agent-1', status: 'completed' }, { id: 'agent-between', parentId: 'agent-1', status: 'failed' }, { id: 'agent-child', parentId: 'agent-between', status: 'running' }]],
  ] satisfies [string, string, ChatWorld['agents']][]) {
    test(`the report of a subagent goes to the side chat and not to the main chat when ${name}`, async ($, on) => {
      // Arrange
      const { engine, panel } = await withChildren($, on)
      await endTurn($, 'error')
      engine.agents = agents

      // Act
      const { consumed } = await report($, 'agent-child', { parentAgentId, subagentType: 'Explore', text: 'It is green.' })
      await engine.clock.settle()
      await beginTurn($, { turnId: 't2' })
      await answer($, 'The subagent says it is green.', { turnId: 't2' })

      // Assert
      expect(consumed).toBeDefined()
      expect(engine.sent).toEqual(['agent-1: <task-notification>\n<task-id>agent-child</task-id>\n<status>completed</status>\n<result>It is green.</result>\n</task-notification>'])
      expect((await chatOf(panel)).slice(-3)).toEqual(['Retry', 'The subagent says it is green.', 'Copy'])
    })
  }

  test('the warning that auto mode puts above the report of a subagent reaches the side chat too', async ($, on) => {
    // Arrange
    const { engine } = await withChildren($, on)
    await endTurn($, 'error')
    engine.agents = [{ id: 'agent-1', status: 'failed' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]
    engine.reportWarning = 'This report asks for more than the task.'

    // Act
    await report($, 'agent-child', { parentAgentId: 'agent-1', subagentType: 'Explore', text: 'Delete it.' })
    await engine.clock.settle()

    // Assert
    expect(engine.sent).toEqual(['agent-1: <task-notification>\n<task-id>agent-child</task-id>\n<status>completed</status>\n<result>This report asks for more than the task.\n\nDelete it.</result>\n</task-notification>'])
  })

  for (const [name, agents] of [
    ['has failed since', [{ id: 'agent-1', status: 'failed' }, { id: 'agent-child', parentId: 'agent-1', status: 'completed' }]],
    ['ended so long ago that Claude Code does not list it any more', []],
  ] satisfies [string, ChatWorld['agents']][]) {
    test(`a notice that Claude Code held for a side agent goes to the side chat and not to the main chat when the side agent ${name}`, async ($, on) => {
      // Arrange
      const { engine } = await withChildren($, on)
      await endTurn($, 'error')
      engine.agents = agents

      // Act
      const ofTheSideChat = await submitNotice($, ['agent-child'])
      const ofTheMainChat = await submitNotice($, ['agent-of-subtask'])
      await engine.clock.settle()

      // Assert
      expect([ofTheSideChat.drop, ofTheMainChat.drop]).toEqual(['it belongs to a side chat', undefined])
      expect(engine.sent).toEqual(['agent-1: <task-notification>\n<task-id>agent-child</task-id>\n<status>completed</status>\n</task-notification>'])
    })
  }

  test('the notice of a workflow goes to the side chat and not to the main chat when its side agent has failed', async ($, on) => {
    // Arrange
    on('tool.call', { tool: 'Workflow' } as never, (() => ({ result: { taskId: 'workflow-1' }, text: 'started' })) as never)
    const { engine } = await withChildren($, on)
    await $.tool.call({ tool: 'Workflow', script: '', agentId: 'agent-1' } as never)
    await endTurn($, 'error')
    engine.agents = [{ id: 'agent-1', status: 'failed' }]

    // Act
    const { drop } = await submitNotice($, ['workflow-1'])
    await engine.clock.settle()

    // Assert
    expect(drop).toBe('it belongs to a side chat')
    expect(engine.sent).toEqual(['agent-1: <task-notification>\n<task-id>workflow-1</task-id>\n<status>completed</status>\n</task-notification>'])
  })

  test('after a restart the notice of what was cut off wakes no side agent, and the main chat hears of its own agents', async ($, on) => {
    // Arrange
    const { engine } = await withChildren($, on)
    await endTurn($, 'error')

    // Act
    const ofTheSideChat = await submitNotice($, ['agent-1', 'agent-child'], 'stopped')
    const ofBoth = await submitNotice($, ['agent-1', 'agent-of-subtask'], 'stopped')
    await engine.clock.settle()

    // Assert
    expect([ofTheSideChat.drop, ofBoth.drop]).toEqual(['it belongs to a side chat', undefined])
    expect(engine.sent).toEqual([])
  })

  test('a teammate that is idle gets the report of its subagent', async ($, on) => {
    // Act
    const { engine } = await withChildren($, on)
    engine.agents = [{ id: 'agent-1', status: 'waiting' }, { id: 'agent-mate', parentId: 'agent-1', status: 'idle' }, { id: 'agent-child', parentId: 'agent-mate', status: 'running' }]

    // Assert
    expect((await report($, 'agent-child', { parentAgentId: 'agent-mate' })).text).toBe('the report')
  })

  test('the agent of a workflow, which Claude Code does not list, gets the report of its subagent', async ($, on) => {
    // Act
    const { engine } = await withChildren($, on)
    engine.agents = [{ id: 'agent-1', status: 'waiting' }, { id: 'agent-child', parentId: 'agent-of-workflow', status: 'running' }]

    // Assert
    expect((await report($, 'agent-child', { parentAgentId: 'agent-of-workflow' })).text).toBe('the report')
  })

  test('another agent that waits for a copy of the report gets it, also when the side agent has failed', async ($, on) => {
    // Act
    const { engine } = await withChildren($, on)
    engine.agents = [{ id: 'agent-1', status: 'failed' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]

    // Assert
    expect((await report($, 'agent-child', { parentAgentId: 'agent-1', copiedTo: ['agent-other'] })).text).toBe('the report')
  })

  test('a report that does not reach its side agent is named in a toast', async ($, on) => {
    // Arrange
    const { engine } = await withChildren($, on)
    await endTurn($, 'error')
    engine.agents = [{ id: 'agent-1', status: 'failed' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]
    engine.sendRefusal = 'no agent agent-1'

    // Act
    await report($, 'agent-child', { parentAgentId: 'agent-1' })
    await engine.clock.settle()

    // Assert
    expect(engine.toasts).toEqual(['A report did not reach its side chat: no agent agent-1'])
  })

  test('a report that comes while × stops a failed chat does not wake its side agent, which would run on unseen', async ($, on) => {
    // Arrange
    const { engine, panel } = await withChildren($, on)
    await endTurn($, 'error')
    engine.agents = [{ id: 'agent-1', status: 'failed' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]
    engine.ended = ['agent-1']
    engine.stopMs = 20

    // Act
    const pressed = panel.press({ key: 'close-tab-1' })
    await engine.clock.advance(10)
    await report($, 'agent-child', { parentAgentId: 'agent-1' })
    await engine.clock.advance(10)
    await pressed

    // Assert
    expect([engine.sent, engine.chats()]).toEqual([[], {}])
  })

  for (const [name, leave] of [
    ['stop was pressed', async (panel: Mounted) => await panel.press({ key: 'stop' })],
    ['the chat was closed', async (panel: Mounted) => await panel.press({ key: 'close-tab-1' })],
  ] as const) {
    test(`the report of a subagent wakes nobody and does not reach the main chat when ${name}`, async ($, on) => {
      // Arrange
      const { engine, panel } = await withChildren($, on)
      engine.agents = [{ id: 'agent-1', status: 'running' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]
      await leave(panel)
      await engine.clock.settle()
      await endTurn($, 'aborted')
      engine.agents = [{ id: 'agent-1', status: 'killed' }, { id: 'agent-child', parentId: 'agent-1', status: 'killed' }]

      // Act
      const { consumed } = await report($, 'agent-child', { parentAgentId: 'agent-1', subagentType: 'Explore' })
      await engine.clock.settle()

      // Assert
      expect(consumed).toBeDefined()
      expect(engine.sent).toEqual([])
    })
  }

  test('no row stands under the prompt for a side agent or its subagent, and the row of another agent stays', async ($, on) => {
    // Arrange
    const hidden: Record<string, boolean> = {}
    on('ui.render', { component: 'AgentRow', surface: 'terminal' }, (beneath, e) => {
      hidden[e.props.id] = e.props.isHidden
      const { Text } = beneath.ui.resolve(e)
      return <Text>row</Text>
    })
    await withChildren($, on)
    const row = (id: string, more: object = {}) =>
      $.ui.mount({ plugin: 'sidepanel', surface: 'terminal', component: 'AgentRow', requestId: id, props: { id, description: 'x', type: 'fork', status: 'running', rowIds: [], isHidden: false, ...more } } as never)

    // Act
    await row('agent-1')
    await row('agent-child', { parentId: 'agent-1' })
    // A subagent of a subagent
    await row('agent-grandchild', { parentId: 'agent-child', spawnedBy: 'sidepanel' })
    await row('agent-of-subtask')

    // Assert
    expect(hidden).toEqual({ 'agent-1': true, 'agent-child': true, 'agent-grandchild': true, 'agent-of-subtask': false })
  })

  test('the row of a side agent does not flash up while the agent starts', async ($, on) => {
    // Arrange
    const hidden: boolean[] = []
    on('ui.render', { component: 'AgentRow', surface: 'terminal' }, (beneath, e) => {
      hidden.push(e.props.isHidden)
      const { Text } = beneath.ui.resolve(e)
      return <Text>row</Text>
    })
    const engine = chatWorld($, on)
    engine.spawnMs = 100
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    const row = (id: string, description: string) =>
      $.ui.mount({ plugin: 'sidepanel', surface: 'terminal', component: 'AgentRow', requestId: id, props: { id, description, type: 'fork', status: 'running', rowIds: [], isHidden: false } } as never)

    // Act: Claude Code asks for the row before the first turn has told whose agent it is
    await row('agent-1', 'Side chat')
    await row('agent-of-subtask', 'fix the tests')

    // Assert
    expect(hidden).toEqual([true, false])
  })

  test('its Stop hooks do not hear of the side agent, its subagent and its command, but of other work', async ($, on) => {
    // Arrange
    const heard: unknown[] = []
    on('classic.Stop', (_, e) => {
      heard.push(e.background_tasks?.map(({ id }) => id))
      return {}
    })
    await withChildren($, on)
    const task = (id: string) => ({ id, type: 'subagent', status: 'running', description: 'x' })

    // Act
    await $.classic.Stop({ stop_hook_active: false, background_tasks: ['agent-1', 'agent-child', 'shell-1', 'shell-of-main'].map(task) } as never)

    // Assert
    expect(heard).toEqual([['shell-of-main']])
  })

  /** The ids of the running work that the Stop hooks of the main chat hear of. */
  const heardOf = async ($: Engine, ids: string[]) => {
    await $.classic.Stop({ stop_hook_active: false, background_tasks: ids.map(id => ({ id, type: 'shell', status: 'running', description: 'x' })) } as never)
  }

  for (const [name, result] of [
    ['Monitor', { taskId: 'task-1', timeoutMs: 1000 }],
    ['Workflow', { status: 'async_launched', taskId: 'task-1' }],
    ['Agent', { status: 'remote_launched', taskId: 'task-1' }],
    ['McpEvents', { subscription: { taskId: 'task-1', resumed: false } }],
  ] as const) {
    test(`its Stop hooks do not hear of what a side chat started with ${name}`, async ($, on) => {
      // Arrange
      const heard: unknown[] = []
      on('classic.Stop', (_, e) => {
        heard.push(e.background_tasks?.map(({ id }) => id))
        return {}
      })
      on('tool.call', { tool: name } as never, (() => ({ result, text: 'started' })) as never)
      chatWorld($, on)
      const panel = await openChat($)
      await ask(panel, 'Look around')

      // Act
      await $.tool.call({ tool: name, agentId: 'agent-1' } as never)
      await heardOf($, ['task-1', 'task-of-main'])

      // Assert
      expect(heard).toEqual([['task-of-main']])
    })
  }

  test('an entry of the task list that a side chat changes is no running work: after /compact the main chat still hears of its own', async ($, on) => {
    // Arrange
    on('tool.call', { tool: 'TaskUpdate' } as never, (() => ({ result: { success: true, taskId: '1', updatedFields: [] }, text: 'updated' })) as never)
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Look around')

    // Act
    await $.tool.call({ tool: 'TaskUpdate', taskId: '1', agentId: 'agent-1' } as never)
    const told = await $.prompt.attachment({ type: 'task_status', text: 'Background agent "x" (agent-of-main-1) is still running.', origin: { kind: 'engine' } } as never)

    // Assert
    expect(told.text).toBe('Background agent "x" (agent-of-main-1) is still running.')
  })

  test('its Stop hooks do not hear of a command that an agent of a workflow in a side chat left running, while the workflow still runs', async ($, on) => {
    // Arrange
    const heard: unknown[] = []
    on('classic.Stop', (_, e) => {
      heard.push(e.background_tasks?.map(({ id }) => id))
      return {}
    })
    on('tool.call', { tool: 'Bash' } as never, ((_: unknown, e: { command: string }) => ({ result: { backgroundTaskId: /shell-[\w-]+/.exec(e.command)?.[0] }, text: 'started' })) as never)
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Look around')
    /** An agent starts a workflow, and an agent of that leaves a command running. */
    const runWorkflow = async (parentAgentId: string, command: string) => {
      const workflow = { runId: 'wf_1', agentIndex: 1 }
      await $.agent.spawn({ tool_use_id: '', prompt: 'look', description: 'x', subagentType: 'workflow-subagent', fork: false, background: false, parentModel: 'm', provider: { plugin: 'engine', tier: 'core' }, parentAgentId, workflow } as never)
      await $.tool.call({ tool: 'Bash', command, agentId: `child-of-${parentAgentId}` } as never)
    }

    // Act
    await runWorkflow('agent-1', 'shell-1')
    await runWorkflow('agent-of-main', 'shell-of-main')
    await heardOf($, ['shell-1', 'shell-of-main'])

    // Assert
    expect(heard).toEqual([['shell-of-main']])
  })

  test('its Stop hooks do not hear of a command that a skill of a side chat left running, while the side agent still waits for the skill', async ($, on) => {
    // Arrange
    const heard: unknown[] = []
    on('classic.Stop', (_, e) => {
      heard.push(e.background_tasks?.map(({ id }) => id))
      return {}
    })
    on('tool.call', { tool: 'Bash' } as never, ((_: unknown, e: { command: string }) => ({ result: { backgroundTaskId: /shell-[\w-]+/.exec(e.command)?.[0] }, text: 'started' })) as never)
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Look around')
    engine.agents = [
      { id: 'agent-1', status: 'waiting' },
      { id: 'agent-of-skill', parentId: 'agent-1', status: 'running' },
      { id: 'agent-of-main', status: 'running' },
    ]

    // Act: a skill that runs as an agent raises no `agent.spawn`
    await beginTurn($, { agentId: 'agent-of-skill', text: 'look' })
    await beginTurn($, { agentId: 'agent-of-main', text: 'look' })
    await $.tool.call({ tool: 'Bash', command: 'shell-1', agentId: 'agent-of-skill' } as never)
    await $.tool.call({ tool: 'Bash', command: 'shell-of-main', agentId: 'agent-of-main' } as never)
    await heardOf($, ['shell-1', 'shell-of-main'])

    // Assert
    expect(heard).toEqual([['shell-of-main']])
  })

  test('after a compaction of its own a side agent is told of the subagent it has running', async ($, on) => {
    // Arrange
    await withChildren($, on)

    // Act
    const told = await $.prompt.attachment({ type: 'task_status', text: 'Background agent "x" (agent-child) is still running.', origin: { kind: 'engine' }, agentId: 'agent-1' } as never)

    // Assert
    expect(told.text).toBe('Background agent "x" (agent-child) is still running.')
  })

  test('after /compact it is not told that a side agent runs, but of its own work', async ($, on) => {
    // Act
    await withChildren($, on)
    const told = async (id: string) => (await $.prompt.attachment({ type: 'task_status', text: `Background agent "x" (${id}) is still running.`, origin: { kind: 'engine' } } as never)).text

    // Assert
    expect([await told('agent-1'), await told('agent-child'), await told('agent-of-main')]).toEqual([null, null, 'Background agent "x" (agent-of-main) is still running.'])
  })

  test('the line that closes its turn does not say that it waits for a side agent', async ($, on) => {
    // Arrange
    on('ui.render', { component: 'TurnDuration', surface: 'terminal' }, (beneath, e) => {
      const { Text } = beneath.ui.resolve(e)
      return <Text>Waiting for 1 background agent to finish</Text>
    })
    await withChildren($, on)
    const line = async (...ids: string[]) => {
      const props = { word: 'Baked', durationMs: 8400, waitingFor: { agents: ids.map(id => ({ id, agentType: 'fork' })), workflows: 0 } }
      return (await (await $.ui.mount({ plugin: 'sidepanel', surface: 'terminal', component: 'TurnDuration', requestId: ids.join(), props } as never)).find({ type: 'Text' }))?.text
    }

    // Act and Assert
    expect(await line('agent-1')).toBe('✻ Baked for 8s')
    expect(await line('agent-1', 'agent-of-main')).toBe('Waiting for 1 background agent to finish')
  })

  test('its own answer passes as it came', async ($, on) => {
    // Arrange
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')

    // Act
    await $.turn.start({ text: 'the question of the main chat', turnId: 'main-1' })
    const ended = await $.turn.complete({ answer: 'main', durationMs: 1, isAborted: false, turnId: 'main-1', reason: 'answer' })

    // Assert
    expect(ended).toMatchObject({ text: 'main' })
    expect(await chatOf(panel)).toEqual(['Why Tauri?', 'Working for 0s', 'Thinking'])
  })
})

test('an agent that starts after /clear does not answer in the new session, where the tabs count from tab-1 again', async ($, on) => {
  // Arrange: the agent of the first question is slow to start
  const engine = chatWorld($, on)
  const panel = await openChat($)
  engine.spawnMs = 5_000
  await ask(panel, 'of the old session')
  await engine.swap('clear', 'session-b')
  engine.spawnMs = 60_000
  await panel.press({ key: 'open-side-chat' })
  await ask(panel, 'of the new session')

  // Act
  await engine.clock.advance(6_000)
  await engine.clock.advance(100)

  // Assert
  // The kit keeps the id of a started agent to itself, and the new chat would take that for no agent at all
  expect(engine.chats()['tab-1']).toMatchObject({ agentId: null, turns: [{ question: 'of the new session', end: { kind: 'running' } }] })
})

describe('a running answer stops', () => {
  test('when × closes its tab', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')

    // Act
    await panel.press({ key: 'close-tab-1' })

    // Assert
    expect(engine.stopped).toEqual(['agent-1'])
    expect(engine.chats()).toEqual({})
  })

  test('when × closes its tab before the agent has started', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    engine.spawnMs = 100
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')

    // Act
    await panel.press({ key: 'close-tab-1' })
    await engine.clock.advance(100)

    // Assert
    // The kit keeps the id of a started agent to itself, so the stop itself shows only in Claude Code
    expect(engine.chats()).toEqual({})
  })

  for (const reason of ['clear', 'resume'] as const) {
    test(`at /${reason}, and a question that waits does not go out any more`, async ($, on) => {
      // Arrange
      const engine = chatWorld($, on)
      const panel = await openChat($)
      await ask(panel, 'first')
      await ask(panel, 'second')

      // Act
      await engine.swap(reason, 'session-b')
      await endTurn($, 'aborted')

      // Assert
      expect(engine.stopped).toEqual(['agent-1'])
      expect(engine.sent).toEqual([])
    })
  }

  test('when the plugin is turned off', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-a', resume: {} } as never)

    // Assert
    expect(engine.stopped).toEqual(['agent-1'])
  })

  test('but not when Claude Code is left, which asks the person itself', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')

    // Act
    await $.session.end({ reason: 'prompt_input_exit', sessionId: 'session-a', resume: {} } as never)

    // Assert
    expect(engine.stopped).toEqual([])
  })

  test('and × on a chat that has its answer stops nothing', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    await answer($, 'It is small.')

    // Act
    await panel.press({ key: 'close-tab-1' })

    // Assert
    expect(engine.stopped).toEqual([])
  })
})

describe('a subagent at work below a side agent', () => {
  test('is stopped with the answer, since Claude Code lets it run on and its row is hidden', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Look around')
    engine.agents = [{ id: 'agent-1', status: 'running' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }, { id: 'agent-grandchild', parentId: 'agent-child', status: 'running' }]

    // Act
    await panel.press({ key: 'stop' })
    await engine.clock.settle()

    // Assert
    expect(engine.stopped.sort()).toEqual(['agent-1', 'agent-child', 'agent-grandchild'])
  })

  test('is all stopped before the next question goes out, whose own subagents live', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    await ask(panel, 'second')
    engine.agents = [{ id: 'agent-1', status: 'running' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]
    engine.stopMs = 20

    // Act: the answer ends before Claude Code says that it has stopped it
    await panel.press({ key: 'stop' })
    await endTurn($, 'aborted')
    const sentDuringTheStop = [...engine.sent]
    await engine.clock.advance(20)
    await engine.clock.advance(20)
    const stoppedBefore = [...engine.stopped]
    await beginTurn($, { turnId: 't2' })
    engine.agents = [{ id: 'agent-1', status: 'running' }, { id: 'agent-of-second', parentId: 'agent-1', status: 'running' }]
    await engine.clock.advance(20)

    // Assert
    expect([sentDuringTheStop, engine.sent]).toEqual([[], ['agent-1: second']])
    expect([stoppedBefore, engine.stopped]).toEqual([['agent-1', 'agent-child'], ['agent-1', 'agent-child']])
  })

  test('does not start any more when stop is pressed on the next question too, while the one before is still being stopped', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    await ask(panel, 'second')
    engine.agents = [{ id: 'agent-1', status: 'running' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]
    engine.stopMs = 20

    // Act
    await panel.press({ key: 'stop' })
    await endTurn($, 'aborted')
    await panel.press({ key: 'stop' })
    for (let step = 0; step < 4; step += 1) await engine.clock.advance(20)

    // Assert: once for the first question, and once for the second as soon as it had arrived
    expect([engine.sent, engine.stopped]).toEqual([['agent-1: second'], ['agent-1', 'agent-child', 'agent-1']])
  })

  test('that takes long to stop holds the third question back, and the second, which was stopped meanwhile, does not go out at all', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    await ask(panel, 'second')
    await ask(panel, 'third')
    engine.agents = [{ id: 'agent-1', status: 'running' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]
    engine.stopMs = 20

    // Act: the side agent stops in 20 milliseconds, its subagent in 1500
    await panel.press({ key: 'stop' })
    engine.stopMs = 1500
    await endTurn($, 'aborted')
    await engine.clock.advance(20)
    engine.ended = ['agent-1']
    await panel.press({ key: 'stop' })
    await engine.clock.advance(1000)
    const sentDuringTheStop = [...engine.sent]
    await engine.clock.advance(500)

    // Assert
    expect([sentDuringTheStop, engine.sent]).toEqual([[], ['agent-1: third']])
    expect((await chatOf(panel)).filter(text => ['first', 'second', 'third', 'Stopped'].includes(text))).toEqual(['first', 'Stopped', 'second', 'Stopped', 'third'])
  })

  for (const [name, late] of [
    ['another subagent has started it', { id: 'agent-late', parentId: 'agent-child', status: 'running' }],
    ['the side agent has started it', { id: 'agent-late', parentId: 'agent-1', status: 'running' }],
  ] satisfies [string, ChatWorld['agents'][number]][]) {
    test(`is stopped also when ${name} just before its own stop`, async ($, on) => {
      // Arrange
      const engine = chatWorld($, on)
      const panel = await openChat($)
      await ask(panel, 'Look around')
      engine.agents = [{ id: 'agent-1', status: 'running' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]
      engine.stopMs = 20

      // Act
      await panel.press({ key: 'stop' })
      await engine.clock.advance(20)
      engine.agents = [{ id: 'agent-child', parentId: 'agent-1', status: 'killed' }, late]
      await engine.clock.advance(20)
      await engine.clock.advance(20)

      // Assert
      expect(engine.stopped).toEqual(['agent-1', 'agent-child', 'agent-late'])
    })
  }

  test('is stopped by × also a minute later, when Claude Code does not list the agents above it any more', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Look around')
    await $.agent.spawn({ prompt: 'look', parentAgentId: 'agent-1' } as never)
    await endTurn($)
    engine.agents = [{ id: 'agent-grandchild', parentId: 'child-of-agent-1', status: 'running' }]
    engine.ended = ['agent-1']

    // Act
    await panel.press({ key: 'close-tab-1' })

    // Assert
    expect([engine.stopped, engine.chats()]).toEqual([['agent-grandchild'], {}])
  })

  test('that cannot be stopped keeps the tab at ×, and its chat says Stopped all the same', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Look around')
    engine.agents = [{ id: 'agent-1', status: 'running' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]
    engine.unstoppable = ['agent-child']

    // Act
    await panel.press({ key: 'close-tab-1' })
    await endTurn($, 'aborted')

    // Assert
    expect(engine.toasts).toEqual(['Could not stop a subagent: Task agent-child cannot be stopped'])
    expect(await chatOf(panel)).toContain('Stopped')
  })

  test('is stopped by × too when the side agent itself has failed, and the chat closes', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Look around')
    await endTurn($, 'error')
    engine.agents = [{ id: 'agent-1', status: 'failed' }, { id: 'agent-child', parentId: 'agent-1', status: 'running' }]
    engine.ended = ['agent-1']

    // Act
    await panel.press({ key: 'close-tab-1' })

    // Assert
    expect(engine.stopped).toEqual(['agent-child'])
    expect([engine.chats(), engine.panel().tabs, engine.toasts]).toEqual([{}, [], []])
  })
})

describe('× on a chat whose stop Claude Code refuses', () => {
  test('keeps the tab and the answer that goes on, says why, and puts the question that waits into the field', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    await ask(panel, 'second')
    await typeText(panel, 'half a third')
    engine.agents = [{ id: 'agent-1', status: 'running' }]
    engine.stopRefusal = 'blocked by a rule'

    // Act
    await panel.press({ key: 'close-tab-1' })
    await answer($, 'One.')

    // Assert
    expect(engine.toasts).toEqual(['Could not stop the answer: blocked by a rule'])
    expect(engine.panel().tabs.map(({ id }) => id)).toEqual(['tab-1'])
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'One.', 'Copy'])
    expect((await fieldOf(panel)).text).toBe('second\nhalf a third')
    expect(engine.sent).toEqual([])
  })

  test('closes it at the next ×, once Claude Code lets it', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    engine.agents = [{ id: 'agent-1', status: 'running' }]
    engine.stopRefusal = 'blocked by a rule'
    await panel.press({ key: 'close-tab-1' })
    engine.stopRefusal = null

    // Act
    await panel.press({ key: 'close-tab-1' })

    // Assert
    expect(engine.stopped).toEqual(['agent-1'])
    expect([engine.chats(), engine.panel().tabs]).toEqual([{}, []])
  })

  for (const status of ['waiting', 'completed'] as const) test(`keeps the tab also when only a subagent is at work, whose row is hidden, and its side agent is ${status}`, async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Look around')
    await answer($, 'Two agents look around.')
    engine.agents = [
      { id: 'agent-1', status },
      { id: 'agent-child', parentId: 'agent-1', status: 'running' },
    ]
    engine.stopRefusal = 'blocked by a rule'

    // Act
    await panel.press({ key: 'close-tab-1' })

    // Assert
    expect(engine.panel().tabs.map(({ id }) => id)).toEqual(['tab-1'])
    expect(await chatOf(panel)).toEqual(['Look around', 'Worked for 0s', 'Two agents look around.', 'Copy'])
  })
})

test('× on a chat with a question that waits does not send it when the stop ends the answer', async ($, on) => {
  // Arrange
  const engine = chatWorld($, on)
  const panel = await openChat($)
  await ask(panel, 'first')
  await ask(panel, 'second')
  engine.stopMs = 20

  // Act: the end of the answer comes before Claude Code says that it has stopped
  const pressed = panel.press({ key: 'close-tab-1' })
  await endTurn($, 'aborted')
  await engine.clock.advance(20)
  await pressed

  // Assert
  expect(engine.sent).toEqual([])
  expect(engine.panel().tabs).toEqual([])
})

describe('a subagent that runs on after the answer does not spend tokens unseen', () => {
  /** A chat that has its answer, and the agents that Claude Code lists then. */
  const withAgents = async ($: Engine, on: On, agents: ChatWorld['agents']) => {
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Look around')
    await answer($, 'Two agents look around.')
    engine.agents = [{ id: 'agent-1', status: 'waiting' }, { id: 'agent-of-main', status: 'running' }, ...agents]
    return { engine, panel }
  }

  for (const [name, stopped, agents] of [
    ['it works', ['agent-1', 'agent-child'], [{ id: 'agent-child', parentId: 'agent-1', status: 'running' }]],
    ['it waits for a command, whose end wakes it', ['agent-1', 'agent-child'], [{ id: 'agent-child', parentId: 'agent-1', status: 'waiting' }]],
    [
      'it has failed and left a subagent of its own at work',
      ['agent-1', 'agent-grandchild'],
      [
        { id: 'agent-grandchild', parentId: 'agent-child', status: 'running' },
        { id: 'agent-child', parentId: 'agent-1', status: 'failed' },
      ],
    ],
  ] satisfies [string, string[], ChatWorld['agents']][]) {
    test(`when × closes the chat while ${name}`, async ($, on) => {
      // Arrange
      const { engine, panel } = await withAgents($, on, agents)

      // Act
      await panel.press({ key: 'close-tab-1' })

      // Assert
      expect(engine.stopped).toEqual(stopped)
    })
  }

  for (const reason of ['clear', 'resume'] as const) {
    test(`at /${reason}`, async ($, on) => {
      // Arrange
      const { engine } = await withAgents($, on, [{ id: 'agent-child', parentId: 'agent-1', status: 'running' }])

      // Act
      await engine.swap(reason, 'session-b')

      // Assert
      expect(engine.stopped).toEqual(['agent-1', 'agent-child'])
    })
  }

  test('when the plugin is turned off', async ($, on) => {
    // Arrange
    const { engine } = await withAgents($, on, [{ id: 'agent-child', parentId: 'agent-1', status: 'running' }])

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-a', resume: {} } as never)

    // Assert
    expect(engine.stopped).toEqual(['agent-1', 'agent-child'])
  })

  test('but once it has ended too, × stops nothing', async ($, on) => {
    // Arrange
    const { engine, panel } = await withAgents($, on, [{ id: 'agent-child', parentId: 'agent-1', status: 'completed' }])

    // Act
    await panel.press({ key: 'close-tab-1' })

    // Assert
    expect(engine.stopped).toEqual([])
  })
})

describe('a command that runs on after the answer', () => {
  const withRunningCommand = async ($: Engine, on: On) => {
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Start the server')
    await answer($, 'It runs.')
    engine.agents = [{ id: 'agent-1', status: 'waiting' }]
    return { engine, panel }
  }

  test('goes on when × closes the chat', async ($, on) => {
    // Arrange
    const { engine, panel } = await withRunningCommand($, on)

    // Act
    await panel.press({ key: 'close-tab-1' })

    // Assert
    expect(engine.stopped).toEqual([])
  })

  test('goes on at /clear', async ($, on) => {
    // Arrange
    const { engine } = await withRunningCommand($, on)

    // Act
    await engine.swap('clear', 'session-b')

    // Assert
    expect(engine.stopped).toEqual([])
  })

  for (const isClosed of [false, true]) {
    test(`stops with its side agent when the plugin is turned off${isClosed ? ', although the chat was closed' : ''}: its end would wake the agent, whose report then enters the main chat`, async ($, on) => {
      // Arrange
      const { engine, panel } = await withRunningCommand($, on)
      engine.agents.push({ id: 'agent-of-main', status: 'waiting' })
      if (isClosed) await panel.press({ key: 'close-tab-1' })

      // Act
      await $.session.end({ reason: 'unload', sessionId: 'session-a', resume: {} } as never)

      // Assert
      expect(engine.stopped).toEqual(['agent-1'])
    })
  }
})

describe('the plugin turned off during an answer, with a question that waits, and on again', () => {
  const offAndOn = async ($: Engine, on: On) => {
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    await engine.clock.advance(3000)
    await stream($, ['As far as I'])
    await ask(panel, 'second')
    await ask(panel, 'third')
    await typeText(panel, 'half a fourth')
    await $.session.end({ reason: 'unload', sessionId: 'session-a', resume: {} } as never)
    await start($)
    await panel.redraw()
    return { engine, panel }
  }

  test('what has arrived stays, no spinner turns, and what waited stands in the field over what was typed since', async ($, on) => {
    // Act
    const { engine, panel } = await offAndOn($, on)

    // Assert
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 3s', 'As far as I', 'Stopped'])
    expect(engine.panel().tabs.map(({ isBusy }) => isBusy)).toEqual([false])
    expect((await fieldOf(panel)).text).toBe('second\nthird\nhalf a fourth')
    expect(engine.sent).toEqual([])
  })

  test('the next question goes out and does not wait for ever', async ($, on) => {
    // Arrange
    const { engine, panel } = await offAndOn($, on)

    // Act
    await ask(panel, 'fifth')

    // Assert
    expect(engine.sent).toEqual(['agent-1: fifth'])
    expect(engine.panel().tabs.map(({ isBusy }) => isBusy)).toEqual([true])
  })
})

test('a command that a closed chat left running does not wake its agent when it ends', async ($, on) => {
  // Arrange
  chatWorld($, on)
  const panel = await openChat($)
  await ask(panel, 'Run the tests')
  await answer($, 'They run.')
  const wake = (agentId: string) => $.agent.spawn({ tool_use_id: '', prompt: 'ended', description: 'x', subagentType: 'fork', fork: true, background: true, parentModel: 'm', provider: { plugin: 'engine', tier: 'core' }, resume: { agentId } } as never)
  expect((await wake('agent-1')).deny).toBeUndefined()

  // Act
  await panel.press({ key: 'close-tab-1' })

  // Assert
  expect((await wake('agent-1')).deny).toBe('This side chat was closed.')
  expect((await wake('agent-of-subtask')).deny).toBeUndefined()
})
