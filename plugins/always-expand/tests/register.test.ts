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
    let isVerbose = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: isVerbose,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      isVerbose = e.value === true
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
    expect(isVerbose).toBe(false)
  })

  test('leaving Claude Code keeps rows unfolded for the next session', async ($, on) => {
    // Arrange
    mock.store(on)
    let isVerbose = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: isVerbose,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      isVerbose = e.value === true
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
    expect(isVerbose).toBe(true)
  })

  test('turning the mod off leaves Verbose output on when the person turned it on without /expand', async ($, on) => {
    // Arrange
    mock.store(on)
    const configWrites: { key: string; value: unknown }[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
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
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(configWrites).toEqual([])
  })

  test('turning the mod off leaves Verbose output on when the person chose it in /config after /expand', async ($, on) => {
    // Arrange
    mock.store(on)
    let isVerbose = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: isVerbose,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      isVerbose = e.value === true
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
    expect(isVerbose).toBe(true)
  })

  test('turning the mod off leaves Verbose output alone once /expand has folded the rows again', async ($, on) => {
    // Arrange
    mock.store(on)
    let isVerbose = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: isVerbose,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      isVerbose = e.value === true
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
    isVerbose = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(isVerbose).toBe(true)
  })

  test('a refused /expand leaves nothing for turning the mod off to undo', async ($, on) => {
    // Arrange
    mock.store(on)
    const configWrites: { key: string; value: unknown }[] = []
    let isVerbose = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: isVerbose,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      configWrites.push({ key: e.key, value: e.value })
      return { deny: 'set by your organization' }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isVerbose = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(configWrites).toEqual([{ key: 'verbose', value: true }])
  })

  test('turning the mod off writes nothing when the rows are folded already', async ($, on) => {
    // Arrange
    mock.store(on)
    let isVerbose = false
    const configWrites: { key: string; value: unknown }[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: isVerbose,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      configWrites.push({ key: e.key, value: e.value })
      isVerbose = e.value === true
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // Folded where this mod cannot see it, for one by hand in settings.json
    isVerbose = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(configWrites).toEqual([{ key: 'verbose', value: true }])
  })

  test('turning the mod off a second time leaves Verbose output alone', async ($, on) => {
    // Arrange
    mock.store(on)
    let isVerbose = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: isVerbose,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked: false,
        },
      ],
    }))
    on('config.set', (_, e) => {
      isVerbose = e.value === true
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
    isVerbose = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-2', resume: { id: 'session-2' } })

    // Assert
    expect(isVerbose).toBe(true)
  })

  test('rows that could not be folded when the mod was turned off are folded the next time it is turned off', async ($, on) => {
    // Arrange
    mock.store(on)
    let isVerbose = false
    let isLocked = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('config.list', () => ({
      value: [
        {
          key: 'verbose',
          label: 'Verbose output',
          kind: 'boolean',
          value: isVerbose,
          provider: { plugin: 'engine', tier: 'core' },
          isLocked,
        },
      ],
    }))
    on('config.set', (_, e) => {
      if (isLocked) return { deny: 'set by your organization' }
      isVerbose = e.value === true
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
    expect(isVerbose).toBe(false)
  })

  test('/expand leaves rows folded when it cannot record what turning the mod off has to undo', async ($, on) => {
    // Arrange
    const configWrites: { key: string; value: unknown }[] = []
    on('store.set', () => {
      throw new Error('the store is locked')
    })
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
})
