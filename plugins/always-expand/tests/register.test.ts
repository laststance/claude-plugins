import { describe, expect, mock, test } from 'claude-code/testing'

describe('register', () => {
  test('/expand turns always-expanded rows on when Verbose output is off', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    const configWrites: { key: string; value: unknown }[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: false } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: false,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      configWrites.push({ key: e.key, value: e.value })
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const result = await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(configWrites).toEqual([{ key: 'verbose', value: true }])
    expect(result.text).toBe('Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.')
    expect(result.isTextDisplayOnly).toBe(true)
  })

  test('/expand folds rows again when Verbose output is on', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    const configWrites: { key: string; value: unknown }[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: true } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: true,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      configWrites.push({ key: e.key, value: e.value })
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const result = await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(configWrites).toEqual([{ key: 'verbose', value: false }])
    expect(result.text).toBe('Always expand: off. Long output folds again (ctrl+o to expand).')
  })

  test('a refused change says why instead of failing silently', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: false } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: false,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: true,
        },
      ],
    }))
    on('config.set', () => ({ deny: 'set by your organization' }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const result = await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(result.text).toBe('Could not turn always-expand on: set by your organization')
  })

  test('turning the mod off folds the rows /expand had unfolded', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  // Every reason a session ends for, but `unload`
  for (const reason of ['prompt_input_exit', 'clear', 'resume', 'logout', 'other'] as const) {
    test(`a session that ends (${reason}) keeps rows unfolded for the next one`, async ($, on) => {
      // Arrange
      mock.clock(on)
      mock.store(on)
      // What settings.json holds, and what this session draws by: its own copy, read as it starts
      let saved = false
      let row = false
      on('session.start', (_, e) => ({ cwd: e.cwd }))
      on('session.end', (_, e) => ({ sessionId: e.sessionId }))
      on('command.register', (_, e) => ({ value: { command: e.name } }))
      on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
      on('config.list', () => ({
        value: [
          {
            key: 'verbose',
            label: 'Verbose output',
            kind: 'boolean',
            value: row,
            provider: { plugin: 'engine', tier: 'core' },
            isLocked: false,
          },
        ],
      }))
      on('config.set', (_, e) => {
        saved = e.value === true
        row = saved
        return { value: e.value }
      })
      await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
      await $.command.run({
        command: 'expand',
        args: '',
        origin: { kind: 'composer' },
        presentation: { isFullscreen: false, columns: 120 },
      })

      // Act
      await $.session.end({ reason, sessionId: 'session-1', resume: { id: 'session-1' } })

      // Assert
      expect([saved, row]).toEqual([true, true])
    })
  }

  test('turning the mod off leaves Verbose output on when the person turned it on without /expand', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    const configWrites: unknown[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      configWrites.push(e.value)
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    saved = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(configWrites).toEqual([])
  })

  test('turning the mod off leaves Verbose output on when the person chose it in /config after /expand', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('turning the mod off leaves Verbose output on when the person turned it off in /config after /expand, and on again by hand', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await $.config.set({
      key: 'verbose',
      value: false,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })
    // By hand in settings.json, where this mod cannot see it and which no open session draws by
    saved = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, false])
  })

  // Value: protects=Verbose output chosen from a phone or the web after /expand stays on when the mod is turned off;
  // fails_when=the config.set hook stops treating the bridge origin as the person, so the turn-off folds their choice;
  // why_new=the other /config change tested comes from the terminal composer, never the Remote Control bridge;
  // seam=none; no_claim=the kit stands in for the Remote Control bridge and cannot show who is on the phone
  test('turning the mod off leaves Verbose output on when the person chose it from a phone or the web after /expand', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'bridge' },
    })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  // Value: protects=a /config change to another row after /expand does not make the mod forget it unfolded the rows;
  // fails_when=the config.set hook stops narrowing to the verbose row, so any /config change clears the record;
  // why_new=the other /config changes tested are to the verbose row, so a hook matching every row passes;
  // seam=none; no_claim=the kit stands in for the engine's config.set dispatch and the plugin store
  test('turning the mod off still folds the rows after the person changed another /config row', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      if (e.key === 'verbose') {
        saved = e.value === true
        row = saved
      }
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await $.config.set({
      key: 'theme',
      value: 'dark',
      previous: 'light',
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('turning the mod off still folds the rows after a /config change that was refused', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isLocked = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      if (isLocked) return { deny: 'set by your organization' }
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isLocked = true
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })
    isLocked = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('turning the mod off still folds the rows after another mod wrote the same setting', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'plugin', name: 'another-mod' },
    })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('turning the mod off leaves Verbose output alone once /expand has folded the rows again', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // Verbose output comes back on where this mod cannot see it, for one by hand in settings.json
    saved = true
    row = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('a refused /expand leaves nothing for turning the mod off to undo', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    const configWrites: unknown[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      configWrites.push(e.value)
      return { deny: 'set by your organization' }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    saved = true
    row = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(configWrites).toEqual([true])
  })

  // Value: protects=rows that /expand could not fold again are still folded when the mod is turned off;
  // fails_when=a refused fold drops the record, so nothing folds the rows any more;
  // why_new=the other refused /expand tested is the one that turns rows on;
  // seam=none; no_claim=the kit stands in for the managed setting and the plugin store
  test('a refused fold leaves the rows for turning the mod off to fold', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isLocked = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      if (isLocked) return { deny: 'set by your organization' }
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isLocked = true
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isLocked = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('a refused fold does not make the person\'s own Verbose output something to undo', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isLocked = true
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      if (isLocked) return { deny: 'set by your organization' }
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    saved = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isLocked = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('turning the mod off in a session that draws its rows folded still turns the saved setting off', async ($, on) => {
    // Arrange
    mock.clock(on)
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // /expand runs in another session: this one was open before, and its own copy of the setting never changes
    record = true
    saved = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(saved).toBe(false)
  })

  test('a session that started with rows unfolded by /expand folds them even after another session undid the setting', async ($, on) => {
    // Arrange
    mock.clock(on)
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    // /expand ran in an earlier session
    record = true
    saved = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // The mod is turned off in that session first: the setting is off and the record gone, these rows still unfolded
    record = undefined
    saved = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('a session whose rows /expand unfolded folds them even after another session undid the setting', async ($, on) => {
    // Arrange
    mock.clock(on)
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    record = undefined
    saved = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('turning the mod off leaves Verbose output on when the person chose it in another session after /expand', async ($, on) => {
    // Arrange
    mock.clock(on)
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // /config in another session: the record is gone, and the setting is saved as on by the person
    record = undefined

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('turning the mod off a second time leaves Verbose output alone', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })
    // Turned on where this mod cannot see it, for one by hand in settings.json
    saved = true
    row = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-2', resume: { id: 'session-2' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('rows that could not be folded when the mod was turned off are folded the next time it is turned off', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isLocked = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      if (isLocked) return { deny: 'set by your organization' }
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isLocked = true
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })
    isLocked = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-2', resume: { id: 'session-2' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('/expand leaves rows folded when it cannot record what turning the mod off has to undo', async ($, on) => {
    // Arrange
    mock.clock(on)
    on('store.get', () => ({ value: undefined }))
    on('store.set', () => {
      throw new Error('the store is locked')
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    const configWrites: unknown[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      configWrites.push(e.value)
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    on('command.run', () => ({ text: 'Unknown command' }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(configWrites).toEqual([])
  })

  test('/expand says so when another mod keeps rows folded, and leaves nothing to undo', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    const configWrites: unknown[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      configWrites.push(e.value)
      saved = false
      row = false
      return { value: false }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const result = await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(result.text).toBe('Could not turn always-expand on: another mod keeps Verbose output off.')
    expect(configWrites).toEqual([true])
  })

  test('/expand says so when another mod keeps rows unfolded, and turning the mod off still tries to fold them', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    const configWrites: unknown[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      configWrites.push(e.value)
      saved = true
      row = true
      return { value: true }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    const result = await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(result.text).toBe('Could not turn always-expand off: another mod keeps Verbose output on.')
    expect(configWrites).toEqual([true, false, false])
  })

  test('a session whose rows the person unfolded keeps them unfolded, even when another session folds the saved setting', async ($, on) => {
    // Arrange
    mock.clock(on)
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    // Verbose output is the person's own as this session starts
    saved = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // /expand folds it in another session
    saved = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(row).toBe(true)
  })

  test('a session whose rows the person chose in /config keeps them unfolded, even when another session folds the saved setting', async ($, on) => {
    // Arrange
    mock.clock(on)
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })
    // /expand folds it in another session
    saved = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(row).toBe(true)
  })

  test('a refused /expand keeps what /expand left to undo in another session', async ($, on) => {
    // Arrange
    mock.clock(on)
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isLocked = true
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      if (isLocked) return { deny: 'set by your organization' }
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // /expand ran in another session; this one was open before, and draws its rows folded
    record = true
    saved = true
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isLocked = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(saved).toBe(false)
  })

  test('rows another mod kept unfolded when the mod was turned off are folded the next time it is turned off', async ($, on) => {
    // Arrange
    mock.clock(on)
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isKeptOn = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = isKeptOn || e.value === true
      row = saved
      return { value: saved }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isKeptOn = true
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })
    isKeptOn = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-2', resume: { id: 'session-2' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('a store that cannot be read does not take /expand away', async ($, on) => {
    // Arrange
    mock.clock(on)
    const registered: string[] = []
    on('store.get', () => {
      throw new Error('the store cannot be read')
    })
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => {
      registered.push(e.name)
      return { value: { command: e.name } }
    })

    // Act
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Assert
    expect(registered).toEqual(['expand'])
  })

  test('/expand folds rows even when the store cannot be read', async ($, on) => {
    // Arrange
    mock.clock(on)
    on('store.get', () => {
      throw new Error('the store cannot be read')
    })
    on('store.delete', () => ({ value: undefined }))
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    saved = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const result = await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(result.text).toBe('Always expand: off. Long output folds again (ctrl+o to expand).')
    expect([saved, row]).toEqual([false, false])
  })

  test('turning the mod off leaves Verbose output on when the person had turned it on in another session before /expand ran in this one', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // /config in another session: this one was open before, and still draws its rows folded
    saved = true
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('/expand unfolds rows in this session even when the person had turned Verbose output on in another one', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    saved = true

    // Act
    const result = await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(result.text).toBe('Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.')
    expect(row).toBe(true)
  })

  test('a /config change that another mod overrode leaves the rows for turning the mod off to fold', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isKeptOn = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = isKeptOn || e.value === true
      row = saved
      return { value: saved }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isKeptOn = true
    await $.config.set({
      key: 'verbose',
      value: false,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })
    isKeptOn = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('a store that cannot be read as the mod is turned off leaves the rows for the next time to fold', async ($, on) => {
    // Arrange
    mock.clock(on)
    // A store that works, until it breaks
    let isBroken = false
    let record: unknown
    on('store.get', () => {
      if (isBroken) throw new Error('the store cannot be read')
      return { value: record }
    })
    on('store.set', (_, e) => {
      if (isBroken) throw new Error('the store cannot be written')
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      if (isBroken) throw new Error('the store cannot be written')
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    isBroken = true
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })
    const unreadable = [saved, row]
    isBroken = false
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(unreadable).toEqual([true, true])
    expect([saved, row]).toEqual([false, false])
  })

  test('/expand that folds the rows says so even when its record cannot be deleted', async ($, on) => {
    // Arrange
    mock.clock(on)
    // A store that works, until it breaks
    let isBroken = false
    let record: unknown
    on('store.get', () => {
      if (isBroken) throw new Error('the store cannot be read')
      return { value: record }
    })
    on('store.set', (_, e) => {
      if (isBroken) throw new Error('the store cannot be written')
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      if (isBroken) throw new Error('the store cannot be written')
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isBroken = true

    // Act
    const result = await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(result.text).toBe('Always expand: off. Long output folds again (ctrl+o to expand).')
    expect([saved, row]).toEqual([false, false])
  })

  test('/expand says that it could not change anything when the store cannot be written', async ($, on) => {
    // Arrange
    mock.clock(on)
    // A store that works, until it breaks
    let isBroken = false
    let record: unknown
    on('store.get', () => {
      if (isBroken) throw new Error('the store cannot be read')
      return { value: record }
    })
    on('store.set', (_, e) => {
      if (isBroken) throw new Error('the store cannot be written')
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      if (isBroken) throw new Error('the store cannot be written')
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    isBroken = true

    // Act
    const result = await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(result.text).toBe("Could not turn always-expand on or off: Claude Code could not read or write its settings or the mod's store.")
    expect([saved, row]).toEqual([false, false])
  })

  test('/expand whose change fails says why, and leaves nothing for turning the mod off to undo', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    let isBroken = true
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      if (isBroken) throw new Error('the settings cannot be written')
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const result = await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isBroken = false
    // Verbose output is turned on where this mod cannot see it, for one by hand in settings.json
    saved = true
    row = true
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(result.text).toMatch(/^Could not turn always-expand on: /)
    expect([saved, row]).toEqual([true, true])
  })

  // How long before the turn-off another session folded the rows, and the time it saved: this very instant, a moment, and the
  // longest this session's copy of the settings lags
  //
  // Value: protects=a fold saved this very instant, or 1.5 s earlier (the longest the settings copy lags), still counts at turn-off;
  // fails_when=the trust window starts after 0 ms or ends before 1.5 s, so a lagging copy passes the fold off as the person's;
  // why_new=the window tests use folds of 300 and 500 ms, so a window of 600 ms, or one that skips the same instant, passes;
  // seam=none; no_claim=the lag is a stale copy of the settings; the kit has no watcher with the real 1 to 1.5 s delay
  for (const { foldAgeMs, foldedAt } of [
    { foldAgeMs: 0, foldedAt: 1_764_590_400_000 },
    { foldAgeMs: 300, foldedAt: 1_764_590_399_700 },
    { foldAgeMs: 1_500, foldedAt: 1_764_590_398_500 },
  ] as const) {
    test(`a session that lets the mod go ${foldAgeMs} ms after another one folded the rows folds its own, though its copy of the settings still says on`, async ($, on) => {
      // Arrange
      mock.clock(on, { now: 1_764_590_400_000 })
      // The record as every session sees it
      let record: unknown
      on('store.get', () => ({ value: record }))
      on('store.set', (_, e) => {
        record = e.value
        return { value: undefined }
      })
      on('store.delete', () => {
        record = undefined
        return { value: undefined }
      })
      // What settings.json holds; this session's copy of it, which shows another session's write 1 to 1.5 s late; and what
      // this session draws by, read as it starts
      let saved = false
      let cached = false
      let row = false
      on('session.start', (_, e) => ({ cwd: e.cwd }))
      on('session.end', (_, e) => ({ sessionId: e.sessionId }))
      on('command.register', (_, e) => ({ value: { command: e.name } }))
      on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? cached : !cached } }))
      on('config.list', () => ({
        value: [
          {
            key: 'verbose',
            label: 'Verbose output',
            kind: 'boolean',
            value: row,
            provider: { plugin: 'engine', tier: 'core' },
            isLocked: false,
          },
        ],
      }))
      on('config.set', (_, e) => {
        saved = e.value === true
        cached = saved
        row = saved
        return { value: e.value }
      })
      // /expand ran in an earlier session
      record = true
      saved = true
      cached = true
      row = true
      await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
      // Another session let the mod go just before and saved the setting as off, which this session's copy does not show yet
      record = { foldedAt }
      saved = false

      // Act
      await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

      // Assert
      expect([saved, row]).toEqual([false, false])
    })
  }

  test('turning the mod off leaves Verbose output on when the person turned it on more than a few seconds after another session folded the rows', async ($, on) => {
    // Arrange
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds; this session's copy of it, which shows another session's write 1 to 1.5 s late; and what
    // this session draws by, read as it starts
    let saved = false
    let cached = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? cached : !cached } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      cached = saved
      row = saved
      return { value: e.value }
    })
    // /expand ran in an earlier session
    record = true
    saved = true
    cached = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // Another session let the mod go, and six seconds later the person turned Verbose output on in a session without it
    record = { foldedAt: 1_764_590_400_000 }
    await clock.advance(6_000)

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('turning the mod off leaves Verbose output on when the fold another session saved is dated after now, as after the clock was set back', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds; this session's copy of it, which shows another session's write 1 to 1.5 s late; and what
    // this session draws by, read as it starts
    let saved = false
    let cached = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? cached : !cached } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      cached = saved
      row = saved
      return { value: e.value }
    })
    // /expand ran in an earlier session
    record = true
    saved = true
    cached = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // Another session let the mod go one minute ahead of this clock; the person has turned Verbose output on since
    record = { foldedAt: 1_764_590_460_000 }

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('/expand just after another session folded the rows records what turning the mod off has to undo', async ($, on) => {
    // Arrange
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds; this session's copy of it, which shows another session's write 1 to 1.5 s late; and what
    // this session draws by, read as it starts
    let saved = false
    let cached = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? cached : !cached } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      cached = saved
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // /expand in another session turned Verbose output on long ago, and folded the rows again 500 ms ago: the setting is
    // saved as off, which this session's copy does not show yet
    record = { foldedAt: 1_764_590_399_500 }
    cached = true
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // The mod is turned off a while later
    await clock.advance(60_000)

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('/expand twice over Verbose output the person turned on leaves it theirs when the mod is turned off', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    // The person turned Verbose output on in /config
    saved = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // /expand folds the rows
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // /expand unfolds them again
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('turning the mod off folds the rows /expand turned on, off and on again', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // /expand turns the rows on
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // /expand folds them
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // /expand turns them on again
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('turning the mod off leaves Verbose output on when /expand folded the person\'s own in two sessions and unfolded it again', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    // The person turned Verbose output on in /config
    saved = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // /expand in another session folded it a minute ago; this session still draws its rows unfolded
    record = { foldedAt: 1_764_590_340_000, isPersons: true }
    saved = false
    // /expand folds this session's rows
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // /expand unfolds them again
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('a refused /expand keeps what /expand left to undo in another session, though this session has not read that write yet', async ($, on) => {
    // Arrange
    mock.clock(on)
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds; this session's copy of it, which shows another session's write 1 to 1.5 s late; and what
    // this session draws by, read as it starts
    let saved = false
    let cached = false
    let row = false
    let isLocked = true
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? cached : !cached } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      if (isLocked) return { deny: 'set by your organization' }
      saved = e.value === true
      cached = saved
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // /expand in another session a moment ago: recorded and saved as on, which this session's copy does not show yet
    record = true
    saved = true
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isLocked = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('turning the mod off says in the transcript when Verbose output stays on', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    const transcriptLines: string[] = []
    on('ui.log', (_, e) => {
      transcriptLines.push(e.text)
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isLocked = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      if (isLocked) return { deny: 'set by your organization' }
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isLocked = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(transcriptLines).toEqual([
      'always-expand could not fold the rows /expand unfolded (set by your organization). Turn Verbose output off in /config to fold them.',
    ])
    expect([saved, row]).toEqual([true, true])
  })

  test('turning the mod off says in the transcript why Verbose output stays on when the settings cannot be written', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    const transcriptLines: string[] = []
    on('ui.log', (_, e) => {
      transcriptLines.push(e.text)
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isBroken = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      if (isBroken) throw new Error('the settings cannot be written')
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isBroken = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(transcriptLines).toHaveLength(1)
    // The reason is the engine's own words for the failed write
    expect(transcriptLines[0]).toMatch(
      /^always-expand could not fold the rows \/expand unfolded \(.+\)\. Turn Verbose output off in \/config to fold them\.$/,
    )
    expect([saved, row]).toEqual([true, true])
  })

  test('/expand that gives the person\'s Verbose output back says it is on, though the store cannot be written', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    // /expand folded Verbose output the person had turned on in /config, a minute ago
    const record = { foldedAt: 1_764_590_340_000, isPersons: true }
    on('store.get', () => ({ value: record }))
    on('store.set', () => {
      throw new Error('the store cannot be written')
    })
    on('store.delete', () => {
      throw new Error('the store cannot be written')
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const result = await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(result.text).toBe('Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.')
    expect([saved, row]).toEqual([true, true])
  })

  test('turning the mod off folds the rows /expand unfolded over a stored record this version cannot read', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    // What another version of the mod left in the store, in a shape this one does not know
    let record: unknown = { foldedAt: '2026-12-01T12:00:00.000Z', isPersons: true }
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('a session letting the mod go keeps what lets /expand in another session give the person\'s Verbose output back', async ($, on) => {
    // Arrange
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // The person turned Verbose output on in /config in another session; this one still draws its rows folded
    saved = true
    // /expand unfolds this session's rows
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // /expand in the other session folded the person's Verbose output, a minute before the mod is turned off here
    record = { foldedAt: 1_764_590_400_000, isPersons: true }
    saved = false
    await clock.advance(60_000)

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(record).toEqual({ foldedAt: 1_764_590_400_000, isPersons: true })
    expect([saved, row]).toEqual([false, false])
  })

  // Value: protects=turning the mod off in a session that started after /expand folded the rows writes nothing and says nothing;
  // fails_when=a fold record at session start counts as unfolded rows, so the turn-off saves Verbose output off again;
  // why_new=no test starts a session on a fold record and then turns the mod off; those that start on a record use /expand's true;
  // seam=none; no_claim=the kit stands in for the engine's settings and the plugin store, not for a real session start
  test('turning the mod off in a session that started after /expand folded the rows leaves Verbose output alone', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    // /expand folded the rows a minute ago, in an earlier session
    let record: unknown = { foldedAt: 1_764_590_340_000 }
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    const transcriptLines: string[] = []
    on('ui.log', (_, e) => {
      transcriptLines.push(e.text)
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    const configWrites: unknown[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      configWrites.push(e.value)
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(configWrites).toEqual([])
    expect(transcriptLines).toEqual([])
  })

  // Value: protects=/expand run just after the mod was turned off is still undone when it is turned off again;
  // fails_when=the turn-off deletes its fold record or saves a wrong time, so a lagging copy passes the rows off as the person's;
  // why_new=the lagging-copy tests write the fold record by hand, so a turn-off that saves none, or a wrong one, still passes;
  // seam=none; no_claim=one mod instance plays both sessions; the settings lag of 1 to 1.5 s is stood in by a stale copy
  test('/expand right after the mod was turned off is still undone when it is turned off again', async ($, on) => {
    // Arrange
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    // The record as every session sees it
    let record: unknown
    on('store.get', () => ({ value: record }))
    on('store.set', (_, e) => {
      record = e.value
      return { value: undefined }
    })
    on('store.delete', () => {
      record = undefined
      return { value: undefined }
    })
    // What settings.json holds; this session's copy of it, which shows another session's write 1 to 1.5 s late; and what
    // this session draws by, read as it starts
    let saved = false
    let cached = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? cached : !cached } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      cached = saved
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // /expand unfolds the rows
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // The mod is turned off: the rows fold, and the fold is saved
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })
    // Another session's copy of the settings still shows what they were before that write, 500 ms on
    cached = true
    await clock.advance(500)
    // /expand in that session unfolds its rows
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // The mod is turned off there a minute later
    await clock.advance(60_000)

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-2', resume: { id: 'session-2' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  // Value: protects=turning the mod off says in the transcript, and why, when another mod keeps Verbose output on;
  // fails_when=the kept-on ending logs no line, or a line without the reason, so the rows stay unfolded without a word;
  // why_new=the transcript lines tested are for a refused or a failed write; the kept-on cases only check the writes;
  // seam=none; no_claim=the kit stands in for the other mod and the transcript, not for how the engine shows the line
  test('turning the mod off says in the transcript when another mod keeps Verbose output on', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    const transcriptLines: string[] = []
    on('ui.log', (_, e) => {
      transcriptLines.push(e.text)
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isKeptOn = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      // Another mod answers with a value of its own
      saved = isKeptOn || e.value === true
      row = saved
      return { value: saved }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isKeptOn = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(transcriptLines).toEqual([
      'always-expand could not fold the rows /expand unfolded (another mod keeps Verbose output on). Turn Verbose output off in /config to fold them.',
    ])
    expect([saved, row]).toEqual([true, true])
  })

  // Value: protects=the engine still sees a session's start and its end when the mod handles them;
  // fails_when=the session.start or session.end hook answers for the engine instead of handing its event on to it;
  // why_new=no test checks that the engine's session.start and session.end handlers run; the tests only read the mod's own writes;
  // seam=none; no_claim=the kit's stand-ins play the engine; its real start and teardown, and their order, are not shown
  test('the engine still sees a session start and the unload when the mod handles them', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    const engineEvents: string[] = []
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => {
      engineEvents.push('session.start')
      return { cwd: e.cwd }
    })
    on('session.end', (_, e) => {
      engineEvents.push(`session.end ${e.sessionId}`)
      return { sessionId: e.sessionId }
    })
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: row,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(engineEvents).toEqual(['session.start', 'session.end session-1'])
  })
})
