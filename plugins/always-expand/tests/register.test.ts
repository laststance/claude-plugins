import type { On } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'

/**
 * Answers `$.store` from the one record that every session of the test shares, kept with a version as the engine keeps a
 * plugin's own, so a conditional write lands or misses as it does there.
 *
 * Unlike `mock.store`, the test reads and writes the record itself, as another session would: each write of the test
 * takes a new version. `isBroken` makes every call on the store fail, as a store that cannot be read or written does;
 * `isReadBroken` fails the reads alone, as a store that cannot be read but can still be written does.
 *
 * @param on - The test's `on`.
 * @param initial - What the store holds at the start (nothing when not given).
 * @returns The record, its version, the two switches, and `setIfUnchanged`, the conditional write of another session.
 */
function mockSharedStore(on: On, initial?: unknown) {
  let record: unknown = initial
  // A key that holds something stands at a version above 0, which is only the version of a key never written
  let version = initial === undefined ? 0 : 1
  let isBroken = false
  let isReadBroken = false
  on('store.get', (_, e) => {
    // A store file that cannot be parsed makes the engine refuse the read with the reason
    if (isBroken || isReadBroken) return { deny: 'the store file is malformed: unexpected token at position 12' }
    return e.isVersioned ? { value: record, version } : { value: record }
  })
  on('store.set', (_, e) => {
    if (isBroken) throw new Error('the store cannot be written')
    // A conditional write lands only while the key stands at the version it was read at
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    record = e.value
    version += 1
    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version } }
  })
  on('store.delete', (_, e) => {
    if (isBroken) throw new Error('the store cannot be written')
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isDeleted: false, version } }
    record = undefined
    version += 1
    return { value: e.ifVersion === undefined ? undefined : { isDeleted: true, version } }
  })
  return {
    get record() {
      return record
    },
    set record(next: unknown) {
      record = next
      version += 1
    },
    get version() {
      return version
    },
    set isBroken(next: boolean) {
      isBroken = next
    },
    set isReadBroken(next: boolean) {
      isReadBroken = next
    },
    /** What another session's conditional write does: lands only while the key stands at the version it read. */
    setIfUnchanged(next: unknown, ifVersion: number) {
      if (ifVersion !== version) return false
      record = next
      version += 1
      return true
    },
  }
}

/**
 * Answers the engine's side of Verbose output for a test: the `verbose` row of `/config`, the setting saved in
 * `settings.json`, and what a write of the row does to both.
 *
 * A write answers at once, as `$.config.set` does, and saves the value only while `canSave` holds, as Claude Code does
 * when `settings.json` cannot be written (it says nothing then). `refusal` makes every write answer a deny, as a managed
 * setting does. `onWrite` runs when a write arrives, before it answers: what another session does in the same moment.
 *
 * @param on - The test's `on`.
 * @param initial - What `settings.json` holds (`isSaved`) and what the session draws by (`isRow`), its own copy, read as it starts.
 * @returns The saved setting and the row, and the switches `canSave`, `refusal` and `onWrite`.
 */
function mockVerboseSetting(on: On, initial: { isSaved: boolean; isRow: boolean }) {
  let saved = initial.isSaved
  let row = initial.isRow
  let canSave = true
  let refusal: string | undefined
  let onWrite: (() => void) | undefined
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
    onWrite?.()
    if (refusal !== undefined) return { deny: refusal }
    row = e.value === true
    if (canSave) saved = row
    return { value: e.value }
  })
  return {
    get saved() {
      return saved
    },
    /** What another session's write does to settings.json, which this session's row does not show. */
    set saved(next: boolean) {
      saved = next
    },
    get row() {
      return row
    },
    set canSave(next: boolean) {
      canSave = next
    },
    set refusal(next: string | undefined) {
      refusal = next
    },
    set onWrite(next: (() => void) | undefined) {
      onWrite = next
    },
  }
}

describe('register', () => {
  test('/expand turns always-expanded rows on when Verbose output is off', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })

    // Act
    const result = await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(configWrites).toEqual([{ key: 'verbose', value: true }])
    expect(transcriptLines.at(-1)).toBe('Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.')
    // Either one would put `/expand` in the next request
    expect(result.text).toBeUndefined()
    expect(result.context).toBeUndefined()
  })

  test('/expand folds rows again when Verbose output is on', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    mock.store(on)
    const configWrites: { key: string; value: unknown }[] = []
    // What settings.json holds: Claude Code writes the fold, which /expand reads back
    let saved = true
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: saved } }))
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
      saved = e.value === true
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(configWrites).toEqual([{ key: 'verbose', value: false }])
    expect(transcriptLines.at(-1)).toBe('Always expand: off. Long output folds again (ctrl+o to expand).')
  })

  test('a refused change says why instead of failing silently', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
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
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Could not turn always-expand on: set by your organization')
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
      // Not interactive: the start does not turn the rows on by itself
      await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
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
    const store = mockSharedStore(on)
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
    store.record = true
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
    const store = mockSharedStore(on)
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
    store.record = true
    saved = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // The mod is turned off in that session first: the setting is off and the record gone, these rows still unfolded
    store.record = undefined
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
    const store = mockSharedStore(on)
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
    store.record = undefined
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
    const store = mockSharedStore(on)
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // /config in another session: the record is gone, and the setting is saved as on by the person
    store.record = undefined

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
    on('store.get', () => ({ value: undefined, version: 0 }))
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
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Could not turn always-expand on: another mod keeps Verbose output off.')
    expect(configWrites).toEqual([true])
  })

  test('/expand says so when another mod keeps rows unfolded, and turning the mod off still tries to fold them', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(transcriptLines).toEqual([
      'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.',
      'Could not turn always-expand off: another mod keeps Verbose output on.',
      'always-expand could not fold the rows /expand unfolded (another mod keeps Verbose output on). Turn Verbose output off in /config to fold them.',
    ])
    expect(configWrites).toEqual([true, false, false])
  })

  test('a session whose rows the person unfolded keeps them unfolded, even when another session folds the saved setting', async ($, on) => {
    // Arrange
    mock.clock(on)
    // The record as every session sees it
    const store = mockSharedStore(on)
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
    const store = mockSharedStore(on)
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
    const store = mockSharedStore(on)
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
    store.record = true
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
    const store = mockSharedStore(on)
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
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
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
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Always expand: off. Long output folds again (ctrl+o to expand).')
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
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
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    saved = true

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.')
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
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
    const store = mockSharedStore(on)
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    store.isBroken = true
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })
    const unreadable = [saved, row]
    store.isBroken = false
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(unreadable).toEqual([true, true])
    expect([saved, row]).toEqual([false, false])
  })

  test('/expand that folds the rows says so even when its record cannot be deleted', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    // A store that works, until it breaks
    const store = mockSharedStore(on)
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    store.isBroken = true

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Always expand: off. Long output folds again (ctrl+o to expand).')
    expect([saved, row]).toEqual([false, false])
  })

  test('/expand says it could not turn rows on, and changes nothing, when the store cannot be written', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    // A store that works, until it breaks
    const store = mockSharedStore(on)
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    store.isBroken = true

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toMatch(/^Could not turn always-expand on: /)
    expect([saved, row]).toEqual([false, false])
  })

  test('/expand whose change fails says why, and leaves nothing for turning the mod off to undo', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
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
    await $.command.run({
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
    expect(transcriptLines.at(-1)).toMatch(/^Could not turn always-expand on: /)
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
      const store = mockSharedStore(on)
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
      store.record = true
      saved = true
      cached = true
      row = true
      await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
      // Another session let the mod go just before and saved the setting as off, which this session's copy does not show yet
      store.record = { foldedAt }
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
    const store = mockSharedStore(on)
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
    store.record = true
    saved = true
    cached = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // Another session let the mod go, and six seconds later the person turned Verbose output on in a session without it
    store.record = { foldedAt: 1_764_590_400_000 }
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
    const store = mockSharedStore(on)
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
    store.record = true
    saved = true
    cached = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // Another session let the mod go one minute ahead of this clock; the person has turned Verbose output on since
    store.record = { foldedAt: 1_764_590_460_000 }

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
  })

  test('/expand just after another session folded the rows records what turning the mod off has to undo', async ($, on) => {
    // Arrange
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    // The record as every session sees it
    const store = mockSharedStore(on)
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
    store.record = { foldedAt: 1_764_590_399_500 }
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
    const store = mockSharedStore(on)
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
    store.record = { foldedAt: 1_764_590_340_000, isPersons: true }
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
    const store = mockSharedStore(on)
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
    store.record = true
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
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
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
      'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.',
      'always-expand could not fold the rows /expand unfolded (set by your organization). Turn Verbose output off in /config to fold them.',
    ])
    expect([saved, row]).toEqual([true, true])
  })

  test('turning the mod off says in the transcript why Verbose output stays on when the settings cannot be written', async ($, on) => {
    // Arrange
    mock.clock(on)
    mock.store(on)
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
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
    expect(transcriptLines).toHaveLength(2)
    expect(transcriptLines[0]).toBe('Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.')
    // The reason is the engine's own words for the failed write
    expect(transcriptLines[1]).toMatch(
      /^always-expand could not fold the rows \/expand unfolded \(.+\)\. Turn Verbose output off in \/config to fold them\.$/,
    )
    expect([saved, row]).toEqual([true, true])
  })

  test('/expand that gives the person\'s Verbose output back says it is on, though the store cannot be written', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on, { now: 1_764_590_400_000 })
    // /expand folded Verbose output the person had turned on in /config, a minute ago
    const record = { foldedAt: 1_764_590_340_000, isPersons: true }
    on('store.get', () => ({ value: record, version: 1 }))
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
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.')
    expect([saved, row]).toEqual([true, true])
  })

  test('turning the mod off folds the rows /expand unfolded over a stored record this version cannot read', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    // What another version of the mod left in the store, in a shape this one does not know
    const store = mockSharedStore(on, { foldedAt: '2026-12-01T12:00:00.000Z', isPersons: true })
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
    const store = mockSharedStore(on)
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
    store.record = { foldedAt: 1_764_590_400_000, isPersons: true }
    saved = false
    await clock.advance(60_000)

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(store.record).toEqual({ foldedAt: 1_764_590_400_000, isPersons: true })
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
    const store = mockSharedStore(on, { foldedAt: 1_764_590_340_000 })
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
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
  // fails_when=the turn-off deletes its fold record, saves a wrong time or a wrong flag, so a lagging copy passes the rows off as the person's;
  // why_new=the lagging-copy tests write the fold record by hand, so a turn-off that deletes it, dates it wrong or flags it as the person's still passes (one that saves no fold at all is caught by 'turning the mod off a second time leaves Verbose output alone');
  // seam=none; no_claim=one mod instance plays both sessions; the settings lag of 1 to 1.5 s is stood in by a stale copy
  test('/expand right after the mod was turned off is still undone when it is turned off again', async ($, on) => {
    // Arrange
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    // The record as every session sees it
    const store = mockSharedStore(on)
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
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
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
      'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.',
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

  // Sessions acting within milliseconds of each other: a record is saved only while no other session has saved one since it
  // was read, and a record another session saved stays.

  test('a refused /expand keeps the record that another session saved while it was refused', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    const store = mockSharedStore(on)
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
    on('config.set', () => {
      // /expand in another session records that it turned Verbose output on, while this change is being refused
      store.record = true
      return { deny: 'set by your organization' }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Could not turn always-expand on: set by your organization')
    expect(store.record).toBe(true)
  })

  test('an /expand that folds the rows keeps the record of an /expand another session ran meanwhile, so turning the mod off still undoes it', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    // /expand ran in an earlier session; this one started with its rows unfolded
    const store = mockSharedStore(on, true)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = true
    // This session's copy of settings.json, which shows another session's write 1 to 1.5 s late
    let cached = true
    let row = true
    let isOtherSessionPending = true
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
      // /expand in another session turns Verbose output on right after this fold, and records it: this session's copy of the
      // settings does not show it yet
      if (isOtherSessionPending && !saved) {
        isOtherSessionPending = false
        store.record = true
        saved = true
      }
      return { value: e.value }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // /expand folds this session's rows
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    const recordAfterFold = store.record

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(recordAfterFold).toBe(true)
    expect(saved).toBe(false)
  })

  test('an /expand that turns rows on over the record of another /expand saves it again, so a fold that read it before cannot replace it', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    // /expand ran in another session, which saved Verbose output as on and recorded it
    const store = mockSharedStore(on, true)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = true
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
    // A fold in another session reads the record before this session's /expand runs
    const versionTheFoldRead = store.version

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    const isFoldSaved = store.setIfUnchanged({ foldedAt: 1_764_590_400_000 }, versionTheFoldRead)

    // Assert
    expect(isFoldSaved).toBe(false)
    expect(store.record).toBe(true)
  })

  test('a session that lets the mod go keeps the fold record that another session saved first', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    // /expand ran in this session, which recorded it
    const store = mockSharedStore(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let isOtherSessionPending = false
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
      // Another session lets the mod go at the same moment: it saves Verbose output as off, and its fold record, first
      if (isOtherSessionPending) {
        isOtherSessionPending = false
        store.record = { foldedAt: 1_764_590_399_900 }
      }
      return { value: e.value }
    })
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    isOtherSessionPending = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(store.record).toEqual({ foldedAt: 1_764_590_399_900 })
    expect([saved, row]).toEqual([false, false])
  })

  test('/expand records again, and goes on, when another session saved the record while it was reading', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    const store = mockSharedStore(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let hasOtherSessionSaved = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => {
      // /expand in another session saves its record while this one is still deciding
      if (!hasOtherSessionSaved) {
        hasOtherSessionSaved = true
        store.record = true
      }
      return { value: { verbose: e.source === 'user' ? saved : !saved } }
    })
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.')
    expect(store.record).toBe(true)
    expect([saved, row]).toEqual([true, true])
  })

  test('/expand says so, and changes nothing, when other sessions keep saving the record before it can', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    const store = mockSharedStore(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    const configWrites: unknown[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => {
      // Another session saves its record each time this one is about to
      store.record = true
      return { value: { verbose: e.source === 'user' ? saved : !saved } }
    })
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Could not turn always-expand on: another session keeps changing what the mod saved. Run /expand again.')
    expect(configWrites).toEqual([])
  })

  test('/expand turns rows on over the record of another /expand even when the store cannot be written', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    // /expand ran in another session, which recorded it; this session can read the store but not write it
    on('store.get', () => ({ value: true, version: 1 }))
    on('store.set', () => {
      throw new Error('the store cannot be written')
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = true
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

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.')
    expect([saved, row]).toEqual([true, true])
  })

  // A choice the person makes in /config is saved in the store, where every session reads it at once, instead of read from
  // the copy of the settings that shows another session's write 1 to 1.5 s late.

  for (const { isOn, savedRecord } of [
    { isOn: true, savedRecord: { personsOnAt: 1_764_590_400_000 } },
    { isOn: false, savedRecord: { foldedAt: 1_764_590_400_000 } },
  ] as const) {
    test(`a choice of Verbose output ${isOn ? 'on' : 'off'} in /config is saved in the store for the other sessions to read`, async ($, on) => {
      // Arrange
      mock.clock(on, { now: 1_764_590_400_000 })
      // /expand ran earlier and recorded that it turned Verbose output on
      const store = mockSharedStore(on, true)
      // What settings.json holds, and what this session draws by: its own copy, read as it starts
      let saved = true
      let row = true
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

      // Act
      await $.config.set({
        key: 'verbose',
        value: isOn,
        previous: !isOn,
        provider: { plugin: 'engine', tier: 'core' },
        origin: { kind: 'composer' },
      })

      // Assert
      expect(store.record).toEqual(savedRecord)
    })
  }

  test('/expand does not claim Verbose output that the person turned on in another session a moment ago', async ($, on) => {
    // Arrange
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    // The person turned Verbose output on in /config in another session 500 ms ago, which that session recorded
    const store = mockSharedStore(on, { personsOnAt: 1_764_590_399_500 })
    // What settings.json holds; this session's copy of it, which shows another session's write 1 to 1.5 s late; and what
    // this session draws by, read as it starts
    let saved = true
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
    // /expand unfolds this session's rows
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
    expect([saved, row]).toEqual([true, true])
    expect(store.record).toEqual({ personsOnAt: 1_764_590_399_500 })
  })

  test('turning the mod off a moment after /expand gave the person\'s Verbose output back leaves it on, though the settings copy is late', async ($, on) => {
    // Arrange
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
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
    // The person turned Verbose output on in /config
    saved = true
    cached = true
    row = true
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // /expand folds the rows
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // /expand gives them back
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // Another session's copy of the settings still shows the fold, 300 ms on
    cached = false
    await clock.advance(300)

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([true, true])
    expect(store.record).toEqual({ personsOnAt: 1_764_590_400_000 })
  })

  test('turning the mod off leaves Verbose output on when the person chose it in /config while the store could not be written', async ($, on) => {
    // Arrange
    mock.clock(on)
    const store = mockSharedStore(on)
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    // /expand turns the rows on and records it
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // The person chooses Verbose output in /config, and the store cannot keep the choice
    store.isBroken = true
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })
    store.isBroken = false

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(store.record).toBe(true)
    expect([saved, row]).toEqual([true, true])
  })

  test('turning the mod off folds the rows /expand unfolded after the person chose Verbose output on, and then off, in /config', async ($, on) => {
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
    // The person chooses Verbose output on, then off, in /config
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: false,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })
    await $.config.set({
      key: 'verbose',
      value: false,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })
    // /expand turns the rows on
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

  // A reload of the mod runs session.start again, in a session whose rows are as they were: the mark that they were unfolded by
  // /expand is set from the record and from the row the session draws, not from the record alone.

  test('turning the mod off folds the rows of a session that reloaded the mod after another session had folded the setting', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    // /expand folded the setting in another session a minute ago
    const store = mockSharedStore(on, { foldedAt: 1_764_590_340_000 })
    // What settings.json holds, and what this session draws by: its own copy, which still has the rows unfolded
    let saved = false
    let row = true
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
    // The mod is reloaded in this session
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
    expect(store.record).toEqual({ foldedAt: 1_764_590_340_000 })
  })

  test('a session that reloaded the mod keeps the rows the person unfolded, though another session folded the setting', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    // /expand folded the person's own Verbose output in another session a minute ago
    mockSharedStore(on, { foldedAt: 1_764_590_340_000, isPersons: true })
    // What settings.json holds, and what this session draws by: its own copy, which still has the rows unfolded
    let saved = false
    let row = true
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
    // The mod is reloaded in this session
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, true])
  })

  test('a session starts and registers /expand even when it cannot read its Verbose output row', async ($, on) => {
    // Arrange
    mock.clock(on)
    mockSharedStore(on)
    const registered: string[] = []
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

  // Failures the mod cannot see: a save that Claude Code does not make, and a store or settings that fail.

  test('turning the mod off says so, and keeps its record, when Claude Code does not save the fold, and folds the setting the next time', async ($, on) => {
    // Arrange
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let canSave = true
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
      // Claude Code answers before it writes settings.json, and says nothing when the write fails
      row = e.value === true
      if (canSave) saved = row
      return { value: e.value }
    })
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    canSave = false

    // Act
    const turningOff = $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })
    await clock.settle()
    await clock.advance(1_000)
    await turningOff
    const unsaved = { transcriptLines: [...transcriptLines], record: store.record, saved, row }
    canSave = true
    await $.session.end({ reason: 'unload', sessionId: 'session-2', resume: { id: 'session-2' } })

    // Assert
    expect(unsaved).toEqual({
      transcriptLines: [
        'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.',
        'always-expand could not fold the rows /expand unfolded (the saved setting did not read back as off). Turn Verbose output off in /config to fold them.',
      ],
      record: true,
      saved: true,
      row: false,
    })
    // The second turn-off came a second after the first, which the test moved the clock on to let the first one wait
    expect(store.record).toEqual({ foldedAt: 1_764_590_401_000 })
    expect([saved, row]).toEqual([false, false])
  })

  test('turning the mod off folds what /expand in another session turned on after the person chose Verbose output on here', async ($, on) => {
    // Arrange
    mock.clock(on)
    const store = mockSharedStore(on)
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
    // The person chooses Verbose output on in /config in this session, and the store keeps the choice
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: false,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })
    // The person turned it off in another session and ran /expand there, which saved it as on and recorded it
    store.record = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([saved, row]).toEqual([false, false])
  })

  test('turning the mod off records its fold when the saved setting reads back as off a few polls after Claude Code answered', async ($, on) => {
    // Arrange
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let hasFoldBeenAnswered = false
    let readsAfterFold = 0
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => {
      if (e.source !== 'user') return { value: { verbose: !saved } }
      if (!hasFoldBeenAnswered) return { value: { verbose: saved } }
      // Claude Code answered before it wrote settings.json: the first read after the fold fails, the second still shows
      // Verbose output on, the third shows it off
      readsAfterFold += 1
      if (readsAfterFold === 1) return { deny: 'settings.json is being rewritten' }
      return { value: { verbose: readsAfterFold === 2 } }
    })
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
      if (e.value === false) hasFoldBeenAnswered = true
      return { value: e.value }
    })
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    const turningOff = $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })
    await clock.settle()
    await clock.advance(1_000)
    await turningOff

    // Assert
    // Only `/expand` spoke: turning the mod off folded the rows
    expect(transcriptLines).toEqual(['Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.'])
    // Two polls of 50 ms passed before the third read showed the fold
    expect(store.record).toEqual({ foldedAt: 1_764_590_400_100 })
    expect([saved, row]).toEqual([false, false])
  })

  test('/expand records what turning the mod off has to undo even when the store cannot be read, as long as it can be written', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    const store = mockSharedStore(on)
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    store.isReadBroken = true

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.')
    expect(store.record).toBe(true)
    expect([saved, row]).toEqual([true, true])
  })

  test('a refused /expand takes back the record it made even when the store cannot be read, as long as it can be written', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    const store = mockSharedStore(on)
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
    on('config.set', () => ({ deny: 'set by your organization' }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    store.isReadBroken = true

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Could not turn always-expand on: set by your organization')
    expect(store.record).toBeUndefined()
  })

  test('/expand names the reason the store gives when it cannot save the record', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    on('store.get', () => ({ value: undefined, version: 0 }))
    on('store.set', () => ({ deny: 'the store file is malformed: unexpected token at position 12' }))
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

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toMatch(/^Could not turn always-expand on: /)
    expect(transcriptLines.at(-1)).toContain('the store file is malformed: unexpected token at position 12')
    expect([saved, row]).toEqual([false, false])
  })

  test('/expand names the reason when it cannot read the Verbose output row', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    mockSharedStore(on)
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('config.list', () => ({ deny: 'the settings menu is not ready' }))
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toMatch(/^Could not turn always-expand on or off: /)
    expect(transcriptLines.at(-1)).toContain('the settings menu is not ready')
  })

  test('/expand goes on when the saved setting cannot be read, as it does when the store cannot be read', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    const store = mockSharedStore(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ deny: 'settings.json is malformed' }))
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
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.')
    expect(store.record).toBe(true)
    expect([saved, row]).toEqual([true, true])
  })

  // What /expand does when Claude Code does not save its fold, and what turning the mod off says when the store cannot be read.

  test('/expand says the fold was not saved, and keeps the record turning the mod off undoes, when Claude Code cannot write settings.json', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    setting.canSave = false

    // Act
    const folding = $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await clock.settle()
    await clock.advance(1_000)
    await folding

    // Assert
    expect(transcriptLines.at(-1)).toBe(
      'Always expand: off in this session only. Claude Code did not save it: the saved Verbose output still reads on, so new sessions draw rows in full. Turn Verbose output off in /config.',
    )
    expect(store.record).toBe(true)
    expect([setting.saved, setting.row]).toEqual([true, false])
  })

  test('turning the mod off says in the transcript that Verbose output stays on after an /expand whose fold was not saved, and folds it the next time', async ($, on) => {
    // Arrange
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    setting.canSave = false
    const folding = $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await clock.settle()
    await clock.advance(1_000)
    await folding

    // Act
    const turningOff = $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })
    await clock.settle()
    await clock.advance(1_000)
    await turningOff
    const unsaved = { transcriptLines: [...transcriptLines], record: store.record, saved: setting.saved }
    setting.canSave = true
    await $.session.end({ reason: 'unload', sessionId: 'session-2', resume: { id: 'session-2' } })

    // Assert
    expect(unsaved).toEqual({
      transcriptLines: [
        'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.',
        'Always expand: off in this session only. Claude Code did not save it: the saved Verbose output still reads on, so new sessions draw rows in full. Turn Verbose output off in /config.',
        'always-expand could not fold the rows /expand unfolded (the saved setting did not read back as off). Turn Verbose output off in /config to fold them.',
      ],
      record: true,
      saved: true,
    })
    expect(setting.saved).toBe(false)
  })

  test('/expand folding the person\'s own Verbose output says the fold was not saved, and records no fold', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    // The person turned Verbose output on themselves: nothing is recorded
    const store = mockSharedStore(on)
    const setting = mockVerboseSetting(on, { isSaved: true, isRow: true })
    setting.canSave = false
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const folding = $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await clock.settle()
    await clock.advance(1_000)
    await folding

    // Assert
    expect(transcriptLines.at(-1)).toBe(
      'Always expand: off in this session only. Claude Code did not save it: the saved Verbose output still reads on, so new sessions draw rows in full. Turn Verbose output off in /config.',
    )
    expect(store.record).toBeUndefined()
    expect([setting.saved, setting.row]).toEqual([true, false])
  })

  test('/expand records its fold once the saved setting reads back as off a few polls after Claude Code answered', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let hasFoldBeenAnswered = false
    let readsAfterFold = 0
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => {
      if (e.source !== 'user') return { value: { verbose: !saved } }
      if (!hasFoldBeenAnswered) return { value: { verbose: saved } }
      // Claude Code answered before it wrote settings.json: the first two reads after the fold still show Verbose output on
      readsAfterFold += 1
      return { value: { verbose: readsAfterFold <= 2 } }
    })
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
      if (e.value === false) hasFoldBeenAnswered = true
      return { value: e.value }
    })
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Act
    const folding = $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    await clock.settle()
    await clock.advance(1_000)
    await folding

    // Assert
    expect(transcriptLines.at(-1)).toBe('Always expand: off. Long output folds again (ctrl+o to expand).')
    // Two polls of 50 ms passed before the third read showed the fold
    expect(store.record).toEqual({ foldedAt: 1_764_590_400_100 })
  })

  test('turning the mod off says in the transcript to turn Verbose output off in /config when the store cannot be read', async ($, on) => {
    // Arrange
    mock.clock(on)
    const store = mockSharedStore(on)
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    store.isBroken = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(transcriptLines).toEqual([
      'Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.',
      'always-expand could not read what /expand saved (always-expand: $.store.get: the store file is malformed: unexpected token at position 12), so it left Verbose output on. If /expand turned it on, turn Verbose output off in /config to fold the rows.',
    ])
    expect([setting.saved, setting.row]).toEqual([true, true])
  })

  test('turning the mod off says nothing when the store cannot be read and Verbose output is saved as off', async ($, on) => {
    // Arrange
    mock.clock(on)
    const store = mockSharedStore(on)
    store.isBroken = true
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(transcriptLines).toEqual([])
    expect([setting.saved, setting.row]).toEqual([false, false])
  })

  test('turning the mod off tells the person to turn Verbose output off in /config when neither the store nor the saved setting can be read', async ($, on) => {
    // Arrange
    mock.clock(on)
    const store = mockSharedStore(on)
    store.isBroken = true
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ deny: 'settings.json is malformed' }))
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
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(transcriptLines).toEqual([
      'always-expand could not read what /expand saved (always-expand: $.store.get: the store file is malformed: unexpected token at position 12), so it left Verbose output on. If /expand turned it on, turn Verbose output off in /config to fold the rows.',
    ])
  })

  // The record by action matrix: what the store holds after each action, from each kind of record it can hold. The cells
  // with the record `true` are in the tests above.

  test('/expand folding rows that another session folded saves a new fold record without the mark of the person\'s own', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on, { now: 1_764_590_400_000 })
    // Another session folded the setting a minute ago; this session started before that and still draws in full
    const store = mockSharedStore(on, { foldedAt: 1_764_590_340_000 })
    mockVerboseSetting(on, { isSaved: false, isRow: true })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Always expand: off. Long output folds again (ctrl+o to expand).')
    expect(store.record).toEqual({ foldedAt: 1_764_590_400_000 })
  })

  test('/expand folding the Verbose output that the person turned on earlier saves a fold record marked as the person\'s own', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on, { now: 1_764_590_400_000 })
    // The person turned Verbose output on in /config a minute ago, which that session recorded
    const store = mockSharedStore(on, { personsOnAt: 1_764_590_340_000 })
    const setting = mockVerboseSetting(on, { isSaved: true, isRow: true })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Always expand: off. Long output folds again (ctrl+o to expand).')
    expect(store.record).toEqual({ foldedAt: 1_764_590_400_000, isPersons: true })
    expect([setting.saved, setting.row]).toEqual([false, false])
  })

  test('a refused /expand puts back the fold record it replaced', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on, { foldedAt: 1_764_590_340_000 })
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    setting.refusal = 'set by your organization'
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Could not turn always-expand on: set by your organization')
    expect(store.record).toEqual({ foldedAt: 1_764_590_340_000 })
  })

  test('a refused /expand over a fold record of the person\'s own Verbose output records nothing', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on, { foldedAt: 1_764_590_340_000, isPersons: true })
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    setting.refusal = 'set by your organization'
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Could not turn always-expand on: set by your organization')
    expect(store.record).toEqual({ foldedAt: 1_764_590_340_000, isPersons: true })
    // The record was not written and taken back: the key still stands at the version it was seeded with
    expect(store.version).toBe(1)
  })

  test('a refused /expand puts back the record of the person\'s own Verbose output being on', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on, { now: 1_764_590_400_000 })
    // The person turned Verbose output on a minute ago, and it has been turned off by hand since, which the mod does not see
    const store = mockSharedStore(on, { personsOnAt: 1_764_590_340_000 })
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    setting.refusal = 'set by your organization'
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Could not turn always-expand on: set by your organization')
    expect(store.record).toEqual({ personsOnAt: 1_764_590_340_000 })
  })

  test('a choice of Verbose output on in /config replaces a fold record with the person\'s own on', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on, { foldedAt: 1_764_590_340_000 })
    mockVerboseSetting(on, { isSaved: false, isRow: false })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: false,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })

    // Assert
    expect(store.record).toEqual({ personsOnAt: 1_764_590_400_000 })
  })

  test('a choice of Verbose output on in /config replaces the fold record of the person\'s own Verbose output', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on, { foldedAt: 1_764_590_340_000, isPersons: true })
    mockVerboseSetting(on, { isSaved: false, isRow: false })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: false,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })

    // Assert
    expect(store.record).toEqual({ personsOnAt: 1_764_590_400_000 })
  })

  test('a choice of Verbose output on in /config saves a new time over the person\'s own on', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on, { personsOnAt: 1_764_590_340_000 })
    mockVerboseSetting(on, { isSaved: false, isRow: false })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: false,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })

    // Assert
    expect(store.record).toEqual({ personsOnAt: 1_764_590_400_000 })
  })

  test('a choice of Verbose output on in /config is saved as the person\'s own when nothing is recorded', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    mockVerboseSetting(on, { isSaved: false, isRow: false })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: false,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })

    // Assert
    expect(store.record).toEqual({ personsOnAt: 1_764_590_400_000 })
  })

  test('a choice of Verbose output off in /config saves a new time over a fold record', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on, { foldedAt: 1_764_590_340_000 })
    mockVerboseSetting(on, { isSaved: true, isRow: true })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.config.set({
      key: 'verbose',
      value: false,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })

    // Assert
    expect(store.record).toEqual({ foldedAt: 1_764_590_400_000 })
  })

  test('a choice of Verbose output off in /config drops the mark of the person\'s own from the fold record', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on, { foldedAt: 1_764_590_340_000, isPersons: true })
    mockVerboseSetting(on, { isSaved: true, isRow: true })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.config.set({
      key: 'verbose',
      value: false,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })

    // Assert
    expect(store.record).toEqual({ foldedAt: 1_764_590_400_000 })
  })

  test('a choice of Verbose output off in /config is saved as a fold when nothing is recorded', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    mockVerboseSetting(on, { isSaved: true, isRow: true })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.config.set({
      key: 'verbose',
      value: false,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })

    // Assert
    expect(store.record).toEqual({ foldedAt: 1_764_590_400_000 })
  })

  test('a session that starts over the record of the person\'s own Verbose output keeps the record, and leaves the rows alone when the mod is turned off', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    // The person turned Verbose output on a minute ago, and another session has folded the setting since
    const store = mockSharedStore(on, { personsOnAt: 1_764_590_340_000 })
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: true })

    // Act
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    const recordAtStart = store.record
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(recordAtStart).toEqual({ personsOnAt: 1_764_590_340_000 })
    // The rows are the person's: nothing was written to the setting to fold them
    expect([setting.saved, setting.row]).toEqual([false, true])
    expect(store.record).toEqual({ personsOnAt: 1_764_590_340_000 })
  })

  // The writes of /expand and of a refused /expand are held to the version they read, so a record that another session saved
  // meanwhile stays.

  test('/expand giving the person\'s Verbose output back keeps the record that another session saved meanwhile', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on, { now: 1_764_590_400_000 })
    // /expand folded the person's own Verbose output earlier
    const store = mockSharedStore(on, { foldedAt: 1_764_590_340_000, isPersons: true })
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    // The person chooses Verbose output on in another session while this change is made
    setting.onWrite = () => {
      store.record = { personsOnAt: 1_764_590_399_000 }
    }
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Always expand: on. Tool output and thinking are shown in full, as ctrl+o shows them.')
    expect(store.record).toEqual({ personsOnAt: 1_764_590_399_000 })
  })

  test('a refused /expand leaves the record that another session saved while it was refused, over the fold record it replaced', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on, { foldedAt: 1_764_590_340_000 })
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    setting.refusal = 'set by your organization'
    // /expand in another session records that it turned Verbose output on, while this change is being refused
    setting.onWrite = () => {
      store.record = true
    }
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Could not turn always-expand on: set by your organization')
    expect(store.record).toBe(true)
  })

  test('a refused /expand still says why when the store cannot take back the record it made', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mock.clock(on)
    const store = mockSharedStore(on)
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    setting.refusal = 'set by your organization'
    // The store fails after /expand recorded and before it takes the record back
    setting.onWrite = () => {
      store.isBroken = true
    }
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe('Could not turn always-expand on: set by your organization')
    expect(store.record).toBe(true)
  })

  // What the person's own choices and the engine's messages do to the record and to the transcript line.

  test('a choice of Verbose output off in /config that Claude Code did not save keeps the record turning the mod off undoes', async ($, on) => {
    // Arrange
    const clock = mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // settings.json cannot be written when the person turns Verbose output off in /config
    setting.canSave = false

    // Act
    const choosing = $.config.set({
      key: 'verbose',
      value: false,
      previous: true,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })
    await clock.settle()
    await clock.advance(1_000)
    await choosing
    const recordAfterChoice = store.record
    setting.canSave = true
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(recordAfterChoice).toBe(true)
    expect(setting.saved).toBe(false)
  })

  test('/expand still says the fold was not saved when the clock cannot sleep', async ($, on) => {
    // Arrange
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    on('clock.now', () => ({ value: 1_764_590_400_000 }))
    on('clock.sleep', () => ({ deny: 'the clock is stopped' }))
    const store = mockSharedStore(on)
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    // Not interactive: the start does not turn the rows on by itself
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    setting.canSave = false

    // Act
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(transcriptLines.at(-1)).toBe(
      'Always expand: off in this session only. Claude Code did not save it: the saved Verbose output still reads on, so new sessions draw rows in full. Turn Verbose output off in /config.',
    )
    expect(store.record).toBe(true)
  })

  test('turning the mod off quotes the reason a store gives on one line, cut at 300 characters', async ($, on) => {
    // Arrange
    mock.clock(on)
    // The store file is quoted in its own parse error, with a newline and an escape code in it
    on('store.get', () => ({ deny: `bad\nline\u001b[31m${'x'.repeat(400)}` }))
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })
    mockVerboseSetting(on, { isSaved: true, isRow: true })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(transcriptLines).toEqual([
      `always-expand could not read what /expand saved (always-expand: $.store.get: bad line [31m${'x'.repeat(259)}…), so it left Verbose output on. If /expand turned it on, turn Verbose output off in /config to fold the rows.`,
    ])
  })

  test('turning the mod off folds what /expand turned on after the person chose Verbose output on while the store could not be written and then ran /expand', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    // The person chooses Verbose output on in /config while the store cannot be written: this session keeps a note of it
    store.isBroken = true
    await $.config.set({
      key: 'verbose',
      value: true,
      previous: false,
      provider: { plugin: 'engine', tier: 'core' },
      origin: { kind: 'composer' },
    })
    store.isBroken = false
    // /expand folds the rows, which gives the choice up
    await $.command.run({
      command: 'expand',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
    // /expand in another session turns Verbose output on and records it
    store.record = true
    setting.saved = true

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(setting.saved).toBe(false)
  })

  // The first interactive session that loads the mod, with nothing recorded yet, turns rows on as /expand does and says so.
  // Any record, a session nobody types in, or Verbose output already on leaves everything as it is.

  test('the first interactive session that loads the mod turns always-expanded rows on and says how to fold them', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })

    // Act
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Assert
    expect([setting.saved, setting.row]).toEqual([true, true])
    expect(store.record).toBe(true)
    expect(transcriptLines).toEqual([
      'Turned Verbose output on, so tool output and thinking are shown in full. Run /expand to fold them.',
    ])
  })

  test('a session started by claude -p or the SDK leaves rows folded and says nothing', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })

    // Act
    await $.session.start({ cwd: '/Users/me/work/app', surface: null, isInteractive: false })

    // Assert
    expect([setting.saved, setting.row]).toEqual([false, false])
    expect(store.record).toBe(undefined)
    expect(transcriptLines).toEqual([])
  })

  test('a session that starts after /expand folded the rows leaves them folded and says nothing', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on, { foldedAt: 1_764_590_340_000 })
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })

    // Act
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Assert
    expect([setting.saved, setting.row]).toEqual([false, false])
    expect(store.record).toEqual({ foldedAt: 1_764_590_340_000 })
    expect(transcriptLines).toEqual([])
  })

  test('the first session over Verbose output the person turned on writes nothing, so turning the mod off leaves it theirs', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    const setting = mockVerboseSetting(on, { isSaved: true, isRow: true })
    let configWriteCount = 0
    setting.onWrite = () => {
      configWriteCount += 1
    }
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })

    // Act
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect(configWriteCount).toBe(0)
    expect(store.record).toBe(undefined)
    expect([setting.saved, setting.row]).toEqual([true, true])
    expect(transcriptLines).toEqual([])
  })

  test('turning the mod off folds the rows the first session turned on by itself', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    mockSharedStore(on)
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.session.end({ reason: 'unload', sessionId: 'session-1', resume: { id: 'session-1' } })

    // Assert
    expect([setting.saved, setting.row]).toEqual([false, false])
  })

  test('the first session says why it could not turn rows on, and records nothing', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    setting.refusal = 'set by your organization'
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })

    // Act
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Assert
    expect(transcriptLines).toEqual(['Could not turn always-expand on: set by your organization'])
    expect([setting.saved, setting.row]).toEqual([false, false])
    expect(store.record).toBe(undefined)
  })

  test('the first session keeps a fold that another session recorded after this one read the store, and says nothing', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    // What settings.json holds, and what this session draws by: its own copy, read as it starts
    let saved = false
    let row = false
    let hasOtherSessionFolded = false
    const configWrites: unknown[] = []
    const transcriptLines: string[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', (_, e) => ({ value: { verbose: e.source === 'user' ? saved : !saved } }))
    on('config.list', () => {
      // The person turns Verbose output off in /config in another session, which records the fold: after this session read
      // the store, before it writes
      if (!hasOtherSessionFolded) {
        hasOtherSessionFolded = true
        store.record = { foldedAt: 1_764_590_399_900 }
      }
      return {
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
      }
    })
    on('config.set', (_, e) => {
      configWrites.push(e.value)
      saved = e.value === true
      row = saved
      return { value: e.value }
    })
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })

    // Act
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Assert
    expect(store.record).toEqual({ foldedAt: 1_764_590_399_900 })
    expect(configWrites).toEqual([])
    expect([saved, row]).toEqual([false, false])
    expect(transcriptLines).toEqual([])
  })

  test('the first session turns nothing on, and says nothing, when it cannot read what the mod saved though it could write it', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    store.isReadBroken = true
    const setting = mockVerboseSetting(on, { isSaved: false, isRow: false })
    const transcriptLines: string[] = []
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })

    // Act
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Assert
    expect(store.record).toBe(undefined)
    expect([setting.saved, setting.row]).toEqual([false, false])
    expect(transcriptLines).toEqual([])
  })

  test('the first session turns nothing on, and says nothing, when it cannot read its Verbose output row', async ($, on) => {
    // Arrange
    mock.clock(on, { now: 1_764_590_400_000 })
    const store = mockSharedStore(on)
    const configWrites: unknown[] = []
    const transcriptLines: string[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('settings.read', () => ({ value: { verbose: false } }))
    on('config.list', () => ({ deny: 'the settings menu is not ready' }))
    on('config.set', (_, e) => {
      configWrites.push(e.value)
      return { value: e.value }
    })
    on('ui.log', (_, event) => {
      transcriptLines.push(event.text)
      return { value: undefined }
    })

    // Act
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Assert
    expect(store.record).toBe(undefined)
    expect(configWrites).toEqual([])
    expect(transcriptLines).toEqual([])
  })
})
