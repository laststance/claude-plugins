import { describe, expect, mock, test } from 'claude-code/testing'

describe('register', () => {
  test('/expand turns always-expanded rows on when Verbose output is off', async ($, on) => {
    // Arrange
    mock.store(on)
    const configWrites: { key: string; value: unknown }[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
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
    mock.store(on)
    const configWrites: { key: string; value: unknown }[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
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
    mock.store(on)
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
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
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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

  test('leaving Claude Code keeps rows unfolded for the next session', async ($, on) => {
    // Arrange
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    await $.session.end({ reason: 'prompt_input_exit', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('turning the mod off leaves Verbose output on when the person turned it on without /expand', async ($, on) => {
    // Arrange
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    const configWrites: unknown[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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

  // Value: protects=Verbose output chosen from a phone or the web after /expand stays on when the mod is turned off;
  // fails_when=the config.set hook stops treating the bridge origin as the person, so the turn-off folds their choice;
  // why_new=the other /config change tested comes from the terminal composer, never the Remote Control bridge;
  // seam=none; no_claim=the kit stands in for the Remote Control bridge and cannot show who is on the phone
  test('turning the mod off leaves Verbose output on when the person chose it from a phone or the web after /expand', async ($, on) => {
    // Arrange
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isLocked = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    const configWrites: unknown[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isLocked = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isLocked = true
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    const store = new Map<string, unknown>()
    on('store.get', (_, e) => ({ value: store.get(e.key) }))
    on('store.set', (_, e) => {
      store.set(e.key, e.value)
      return { value: undefined }
    })
    on('store.delete', (_, e) => {
      store.delete(e.key)
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    store.set('expandedByMod', true)
    saved = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(saved).toBe(false)
  })

  test('a session that started with rows unfolded by /expand folds them even after another session undid the setting', async ($, on) => {
    // Arrange
    const store = new Map<string, unknown>()
    on('store.get', (_, e) => ({ value: store.get(e.key) }))
    on('store.set', (_, e) => {
      store.set(e.key, e.value)
      return { value: undefined }
    })
    on('store.delete', (_, e) => {
      store.delete(e.key)
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    store.set('expandedByMod', true)
    saved = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // The mod is turned off in that session first: the setting is off and the record gone, these rows still unfolded
    store.clear()
    saved = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('a session whose rows /expand unfolded folds them even after another session undid the setting', async ($, on) => {
    // Arrange
    const store = new Map<string, unknown>()
    on('store.get', (_, e) => ({ value: store.get(e.key) }))
    on('store.set', (_, e) => {
      store.set(e.key, e.value)
      return { value: undefined }
    })
    on('store.delete', (_, e) => {
      store.delete(e.key)
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    store.clear()
    saved = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('turning the mod off leaves Verbose output on when the person chose it in another session after /expand', async ($, on) => {
    // Arrange
    const store = new Map<string, unknown>()
    on('store.get', (_, e) => ({ value: store.get(e.key) }))
    on('store.set', (_, e) => {
      store.set(e.key, e.value)
      return { value: undefined }
    })
    on('store.delete', (_, e) => {
      store.delete(e.key)
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    store.clear()

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('turning the mod off a second time leaves Verbose output alone', async ($, on) => {
    // Arrange
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isLocked = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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

  test('rows folded in /config while the mod was off leave nothing to undo when it is on again', async ($, on) => {
    // Arrange
    const store = new Map<string, unknown>()
    on('store.get', (_, e) => ({ value: store.get(e.key) }))
    on('store.set', (_, e) => {
      store.set(e.key, e.value)
      return { value: undefined }
    })
    on('store.delete', (_, e) => {
      store.delete(e.key)
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    // /expand ran earlier; the mod was turned off with no session open, and Verbose output turned off in /config
    store.set('expandedByMod', true)
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // The person turns it on again, where this mod cannot see it
    saved = true
    row = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('/expand works in a session that could not read what an earlier one left behind', async ($, on) => {
    // Arrange
    on('store.get', () => {
      throw new Error('the store cannot be read')
    })
    on('store.set', () => ({ value: undefined }))
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    expect(saved).toBe(true)
  })

  test('/expand leaves rows folded when it cannot record what turning the mod off has to undo', async ($, on) => {
    // Arrange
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
    on('settings.read', () => ({ value: { verbose: saved } }))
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

  test('/expand keeps its record when a session that starts meanwhile drops it', async ($, on) => {
    // Arrange
    const store = new Map<string, unknown>()
    on('store.get', (_, e) => ({ value: store.get(e.key) }))
    on('store.set', (_, e) => {
      store.set(e.key, e.value)
      return { value: undefined }
    })
    on('store.delete', (_, e) => {
      store.delete(e.key)
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
      // A session starts between the record and the change: it sees the record without its setting
      store.delete('expandedByMod')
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
    // The mod is turned off in a session that draws its rows folded and knows the record alone
    row = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(saved).toBe(false)
  })

  test('/expand says so when another mod keeps rows folded, and leaves nothing to undo', async ($, on) => {
    // Arrange
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    const configWrites: unknown[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
    mock.store(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    const configWrites: unknown[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
})
