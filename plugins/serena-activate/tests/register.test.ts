import { describe, expect, mock, test } from 'claude-code/testing'

// What the engine stamps on every prompt.compose besides the tool names each test spells out
const ENGINE_COMPOSE_FIELDS = {
  model: 'claude-opus-5-5',
  promptModel: 'claude-opus-5-5',
  surfaces: ['terminal'],
  outputStyle: null,
  traits: [],
} as const

describe('register', () => {
  test('inside a git project the system prompt ends with the Serena briefing and its manual', async ($, on) => {
    // Arrange
    mock.clock(on)
    const serverCalls: { server: string; tool: string }[] = []
    const toastTexts: string[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.list', () => ({
      value: [
        { name: 'Bash', description: 'Runs a command', mcp: false },
        { name: 'mcp__serena__initial_instructions', description: 'Answers the manual', mcp: true },
        { name: 'mcp__serena__find_symbol', description: 'Finds symbols', mcp: true },
      ],
    }))
    on('mcp.call', (_, e) => {
      serverCalls.push({ server: e.server, tool: e.tool })
      return { value: { content: [{ type: 'text', text: '<serena>\nUse find_symbol.\n</serena>\n' }], isError: false } }
    })
    on('ui.toast', (_, e) => {
      toastTexts.push(e.text)
      return { value: undefined }
    })
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/Users/me/work/app/src', surface: 'terminal', isInteractive: true })

    // Act
    const composed = await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: ['Bash', 'mcp__serena__find_symbol'] })

    // Assert
    expect(composed.sections).toEqual([
      { id: 'intro', text: 'You are Claude Code.', scope: 'shared' },
      {
        id: 'serena-activate:briefing',
        text:
          '# Serena\n\n' +
          "Serena's MCP server activated the project at `/Users/me/work/app` when this session started, from the working directory. Nothing needs activating: there is no `activate_project` step to take.\n" +
          "The Serena Instructions Manual follows, so there is no need to call `initial_instructions`. Use Serena's symbolic tools for code navigation and editing as it describes.\n\n" +
          '<serena>\nUse find_symbol.\n</serena>',
        scope: 'session',
      },
    ])
    expect(serverCalls).toEqual([{ server: 'serena', tool: 'initial_instructions' }])
    expect(toastTexts).toEqual(['Serena ✓ app'])
  })

  test('with the lsp-serena plugin the system prompt ends with the manual of its Serena server', async ($, on) => {
    // Arrange
    mock.clock(on)
    const serverCalls: { server: string; tool: string }[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.list', () => ({
      value: [
        { name: 'mcp__plugin_lsp-serena_serena__initial_instructions', description: 'Answers the manual', mcp: true },
        { name: 'mcp__plugin_lsp-serena_serena__rename_symbol', description: 'Renames a symbol', mcp: true },
      ],
    }))
    on('mcp.call', (_, e) => {
      serverCalls.push({ server: e.server, tool: e.tool })
      return { value: { content: [{ type: 'text', text: '<serena>Use rename_symbol.</serena>' }], isError: false } }
    })
    on('ui.toast', () => ({ value: undefined }))
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const composed = await $.prompt.compose({
      ...ENGINE_COMPOSE_FIELDS,
      tools: ['mcp__plugin_lsp-serena_serena__rename_symbol'],
    })

    // Assert
    expect(composed.sections[1]?.text).toBe(
      '# Serena\n\n' +
        "Serena's MCP server activated the project at `/Users/me/work/app` when this session started, from the working directory. Nothing needs activating: there is no `activate_project` step to take.\n" +
        "The Serena Instructions Manual follows, so there is no need to call `initial_instructions`. Use Serena's symbolic tools for code navigation and editing as it describes.\n\n" +
        '<serena>Use rename_symbol.</serena>',
    )
    expect(serverCalls).toEqual([{ server: 'plugin_lsp-serena_serena', tool: 'initial_instructions' }])
  })

  test('with both a configured serena and the lsp-serena plugin the briefing is about the configured one', async ($, on) => {
    // Arrange
    mock.clock(on)
    const askedServers: string[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.list', () => ({
      value: [
        { name: 'mcp__plugin_lsp-serena_serena__initial_instructions', description: 'Answers the manual', mcp: true },
        { name: 'mcp__serena__initial_instructions', description: 'Answers the manual', mcp: true },
      ],
    }))
    on('mcp.call', (_, e) => {
      askedServers.push(e.server)
      return { value: { content: [{ type: 'text', text: '<serena>manual</serena>' }], isError: false } }
    })
    on('ui.toast', () => ({ value: undefined }))
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const composed = await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: [] })

    // Assert
    expect(askedServers).toEqual(['serena'])
    expect(composed.sections.map(section => section.id)).toEqual(['intro', 'serena-activate:briefing'])
  })

  test('later turns of a session send the same manual without asking Serena again', async ($, on) => {
    // Arrange
    mock.clock(on)
    let answerCount = 0
    const toastTexts: string[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.list', () => ({
      value: [{ name: 'mcp__serena__initial_instructions', description: 'Answers the manual', mcp: true }],
    }))
    // Serena writes a new session id into each manual it answers
    on('mcp.call', () => {
      answerCount += 1
      return { value: { content: [{ type: 'text', text: `<serena>session ${answerCount}</serena>` }], isError: false } }
    })
    on('ui.toast', (_, e) => {
      toastTexts.push(e.text)
      return { value: undefined }
    })
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: [] })

    // Act
    const composedLater = await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: [] })

    // Assert
    expect(composedLater.sections[1]?.text.endsWith('<serena>session 1</serena>')).toBe(true)
    expect(toastTexts).toEqual(['Serena ✓ app'])
  })

  test('outside any project the system prompt stays as the engine composed it', async ($, on) => {
    // Arrange
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', () => ({ value: false }))
    on('tool.list', () => ({ value: [{ name: 'mcp__serena__find_symbol', description: 'Finds symbols', mcp: true }] }))
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/private/tmp', surface: 'terminal', isInteractive: true })

    // Act
    const composed = await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: ['Bash', 'mcp__serena__find_symbol'] })

    // Assert
    expect(composed.sections).toEqual([{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }])
  })

  test('without a Serena MCP server the system prompt gets no Serena section', async ($, on) => {
    // Arrange
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.list', () => ({ value: [{ name: 'Bash', description: 'Runs a command', mcp: false }] }))
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const composed = await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: ['Bash'] })

    // Assert
    expect(composed.sections).toEqual([{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }])
  })

  test('Serena tools behind ToolSearch still get the briefing, found through the session tool list', async ($, on) => {
    // Arrange
    mock.clock(on)
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.list', () => ({
      value: [
        { name: 'Bash', description: 'Runs a command', mcp: false },
        { name: 'mcp__serena__initial_instructions', description: 'Answers the manual', mcp: true },
      ],
    }))
    on('mcp.call', () => ({ value: { content: [{ type: 'text', text: '<serena>manual</serena>' }], isError: false } }))
    on('ui.toast', () => ({ value: undefined }))
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const composed = await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: ['Bash', 'ToolSearch'] })

    // Assert
    expect(composed.sections.map(section => section.id)).toEqual(['intro', 'serena-activate:briefing'])
  })

  test('when Serena answers with an error a toast says so and Claude is told to call initial_instructions', async ($, on) => {
    // Arrange
    mock.clock(on)
    const toastTexts: string[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.list', () => ({
      value: [{ name: 'mcp__plugin_lsp-serena_serena__initial_instructions', description: 'Answers the manual', mcp: true }],
    }))
    on('mcp.call', () => ({ value: { content: [{ type: 'text', text: 'language server crashed\nTraceback (most recent call last):' }], isError: true } }))
    on('ui.toast', (_, e) => {
      toastTexts.push(e.text)
      return { value: undefined }
    })
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const composed = await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: [] })

    // Assert
    expect(composed.sections[1]).toEqual({
      id: 'serena-activate:briefing',
      text:
        '# Serena\n\n' +
        "Serena's MCP server activated the project at `/Users/me/work/app` when this session started, from the working directory. Nothing needs activating: there is no `activate_project` step to take.\n" +
        "Serena's manual could not be read (language server crashed): call `mcp__plugin_lsp-serena_serena__initial_instructions` before using Serena's tools.",
      scope: 'session',
    })
    expect(toastTexts).toEqual(['serena-activate: language server crashed'])
  })

  test('when the Serena server goes away during the call the prompt is still sent, with the reason in a toast', async ($, on) => {
    // Arrange
    mock.clock(on)
    const toastTexts: string[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.list', () => ({
      value: [{ name: 'mcp__serena__initial_instructions', description: 'Answers the manual', mcp: true }],
    }))
    // A refusal rejects the mod's $.mcp.call, as a closed connection does
    on('mcp.call', () => ({ deny: 'connection closed' }))
    on('ui.toast', (_, e) => {
      toastTexts.push(e.text)
      return { value: undefined }
    })
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const composed = await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: [] })

    // Assert
    expect(composed.sections.map(section => section.id)).toEqual(['intro', 'serena-activate:briefing'])
    expect(toastTexts).toHaveLength(1)
    expect(toastTexts[0]).toContain('connection closed')
  })

  test('a Serena server that never answers holds the first prompt for 5 seconds, no longer', async ($, on) => {
    // Arrange
    const clock = mock.clock(on)
    const toastTexts: string[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.list', () => ({
      value: [{ name: 'mcp__serena__initial_instructions', description: 'Answers the manual', mcp: true }],
    }))
    on('mcp.call', () => new Promise(() => {}))
    on('ui.toast', (_, e) => {
      toastTexts.push(e.text)
      return { value: undefined }
    })
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const composing = $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: [] })
    await clock.settle()
    await clock.advance(5_000)
    const composed = await composing

    // Assert
    expect(composed.sections.map(section => section.id)).toEqual(['intro', 'serena-activate:briefing'])
    expect(toastTexts).toEqual(['serena-activate: the Serena server did not answer within 5 seconds'])
  })

  test('a Serena server that never answers holds only the first prompt, not every later one', async ($, on) => {
    // Arrange
    const clock = mock.clock(on)
    let callCount = 0
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.list', () => ({
      value: [{ name: 'mcp__serena__initial_instructions', description: 'Answers the manual', mcp: true }],
    }))
    on('mcp.call', () => {
      callCount += 1
      return new Promise(() => {})
    })
    on('ui.toast', () => ({ value: undefined }))
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    const composingFirst = $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: [] })
    await clock.settle()
    await clock.advance(5_000)
    const composedFirst = await composingFirst

    // Act: the clock stands still, so a second wait would never end
    const composedLater = await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: [] })

    // Assert
    expect(composedFirst.sections[1]?.text).toBe(
      '# Serena\n\n' +
        "Serena's MCP server activated the project at `/Users/me/work/app` when this session started, from the working directory. Nothing needs activating: there is no `activate_project` step to take.\n" +
        "Serena's manual could not be read (the Serena server did not answer within 5 seconds): call `mcp__serena__initial_instructions` before using Serena's tools.",
    )
    expect(composedLater.sections[1]?.text).toBe(
      '# Serena\n\n' +
        "Serena's MCP server activated the project at `/Users/me/work/app` when this session started, from the working directory. Nothing needs activating: there is no `activate_project` step to take.\n" +
        "Serena's manual could not be read (the Serena server did not answer within 5 seconds): call `mcp__serena__initial_instructions` before using Serena's tools.",
    )
    expect(callCount).toBe(1)
  })

  test('a Serena server without initial_instructions is not asked, and Claude is not sent to call it', async ($, on) => {
    // Arrange
    let isServerAsked = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.list', () => ({ value: [{ name: 'mcp__serena__find_symbol', description: 'Finds symbols', mcp: true }] }))
    on('mcp.call', () => {
      isServerAsked = true
      return { value: { content: [], isError: false } }
    })
    on('ui.toast', () => ({ value: undefined }))
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const composed = await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: [] })

    // Assert
    expect(composed.sections[1]?.text).toBe(
      '# Serena\n\n' +
        "Serena's MCP server activated the project at `/Users/me/work/app` when this session started, from the working directory. Nothing needs activating: there is no `activate_project` step to take.\n" +
        "Serena's manual could not be read (the Serena server does not offer initial_instructions). Use Serena's symbolic tools for code navigation and editing as their descriptions say.",
    )
    expect(isServerAsked).toBe(false)
  })

  test('Serena run without --project-from-cwd: Claude is told to activate the project first', async ($, on) => {
    // Arrange
    mock.clock(on)
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.serena/project.yml' }))
    on('tool.list', () => ({
      value: [
        { name: 'mcp__serena__activate_project', description: 'Activates a project', mcp: true },
        { name: 'mcp__serena__initial_instructions', description: 'Answers the manual', mcp: true },
      ],
    }))
    on('mcp.call', () => ({ value: { content: [{ type: 'text', text: '<serena>manual</serena>' }], isError: false } }))
    on('ui.toast', () => ({ value: undefined }))
    on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const composed = await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: ['mcp__serena__activate_project'] })

    // Assert
    expect(composed.sections[1]?.text).toBe(
      '# Serena\n\n' +
        "Serena's MCP server runs without `--project-from-cwd`, so no project is active yet: call `mcp__serena__activate_project` with `/Users/me/work/app` before any other Serena tool.\n" +
        "The Serena Instructions Manual follows, so there is no need to call `initial_instructions`. Use Serena's symbolic tools for code navigation and editing as it describes.\n\n" +
        '<serena>manual</serena>',
    )
  })

  test('inside a project Serena tools move out from behind ToolSearch', async ($, on) => {
    // Arrange
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.describe', (_, e) => ({ tool: e.tool, description: e.description, isDeferred: true }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const described = await $.tool.describe({
      tool: 'mcp__serena__find_symbol',
      description: 'Finds symbols',
      isDeferred: true,
      provider: { plugin: 'mcp:serena', tier: 'user' },
    })

    // Assert
    expect(described.isDeferred).toBe(false)
  })

  test('outside any project Serena tools stay behind ToolSearch', async ($, on) => {
    // Arrange
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', () => ({ value: false }))
    on('tool.describe', (_, e) => ({ tool: e.tool, description: e.description, isDeferred: true }))
    await $.session.start({ cwd: '/private/tmp', surface: 'terminal', isInteractive: true })

    // Act
    const described = await $.tool.describe({
      tool: 'mcp__serena__find_symbol',
      description: 'Finds symbols',
      isDeferred: true,
      provider: { plugin: 'mcp:serena', tier: 'user' },
    })

    // Assert
    expect(described.isDeferred).toBe(true)
  })

  test('the tools of the lsp-serena plugin move out from behind ToolSearch, another plugin server keeps its place', async ($, on) => {
    // Arrange
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
    on('tool.describe', (_, e) => ({ tool: e.tool, description: e.description, isDeferred: true }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const describedSerenaTool = await $.tool.describe({
      tool: 'mcp__plugin_lsp-serena_serena__rename_symbol',
      description: 'Renames a symbol',
      isDeferred: true,
      provider: { plugin: 'mcp:plugin:lsp-serena:serena', tier: 'user' },
    })
    const describedOtherTool = await $.tool.describe({
      tool: 'mcp__plugin_claude-platform_docs__search_docs',
      description: 'Searches the docs',
      isDeferred: true,
      provider: { plugin: 'mcp:plugin:claude-platform:docs', tier: 'user' },
    })

    // Assert
    expect(describedSerenaTool.isDeferred).toBe(false)
    expect(describedOtherTool.isDeferred).toBe(true)
  })

  test(
    'with loadTools off Serena tools stay behind ToolSearch and Claude is told how to load them',
    { options: { loadTools: false } },
    async ($, on) => {
      // Arrange
      mock.clock(on)
      on('session.start', (_, e) => ({ cwd: e.cwd }))
      on('fs.exists', (_, e) => ({ value: e.path === '/Users/me/work/app/.git' }))
      on('tool.list', () => ({
        value: [{ name: 'mcp__plugin_lsp-serena_serena__initial_instructions', description: 'Answers the manual', mcp: true }],
      }))
      on('mcp.call', () => ({ value: { content: [{ type: 'text', text: '<serena>manual</serena>' }], isError: false } }))
      on('ui.toast', () => ({ value: undefined }))
      on('tool.describe', (_, e) => ({ tool: e.tool, description: e.description, isDeferred: true }))
      on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' }] }))
      await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

      // Act
      const described = await $.tool.describe({
        tool: 'mcp__plugin_lsp-serena_serena__find_symbol',
        description: 'Finds symbols',
        isDeferred: true,
        provider: { plugin: 'mcp:plugin:lsp-serena:serena', tier: 'user' },
      })
      const composed = await $.prompt.compose({ ...ENGINE_COMPOSE_FIELDS, tools: ['ToolSearch'] })

      // Assert
      expect(described.isDeferred).toBe(true)
      expect(composed.sections[1]?.text).toBe(
        '# Serena\n\n' +
          "Serena's MCP server activated the project at `/Users/me/work/app` when this session started, from the working directory. Nothing needs activating: there is no `activate_project` step to take.\n" +
          "Serena's tools are behind ToolSearch: load the ones you need (for example `select:mcp__plugin_lsp-serena_serena__find_symbol,mcp__plugin_lsp-serena_serena__get_symbols_overview`) before code navigation.\n" +
          "The Serena Instructions Manual follows, so there is no need to call `initial_instructions`. Use Serena's symbolic tools for code navigation and editing as it describes.\n\n" +
          '<serena>manual</serena>',
      )
    },
  )
})
