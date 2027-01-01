import { mock } from 'claude-code/testing'
import type { MockClock, TestBody } from 'claude-code/testing'

import type { Panel } from '../types'

export type Engine = Parameters<TestBody>[0]
export type On = Parameters<TestBody>[1]

/** What the tests set up and read of the engine beneath the mod. */
export type World = {
  /** Everything the mod asked the engine to do, in order, such as `open dock` and `fill my draft`. */
  calls: string[]
  /** The ground each opening of the pane asked for. */
  grounds: unknown[]
  /** Runs when a kept session is read to see how old it is; another terminal can write meanwhile. */
  afterStoreRead: (key: string) => void
  /** What `$.store` holds. */
  store: Map<string, unknown>
  /** Whether `$.store` refuses each write, as while another session holds it. Over 4 MiB in all it always does. */
  isStoreHeld: boolean
  /** Whether Claude Code has the pane, which outlives `/clear`. */
  isPaneOpen: boolean
  /** What a key goes to: the main prompt, or the pane with the key of one of its elements. */
  keysGoTo: { site: 'prompt' } | { site: 'pane'; element: string | null }
  /** The draft in the main prompt; `isBlocked` while a question to the person is open, `fillMs` how long it takes a text. */
  prompt: { text: string; isBlocked: boolean; fillMs: number }
  /** `next` is the id a swapped conversation gets. */
  session: { id: string; next: string; surfaces: string[] }
  clock: MockClock
  /** Whether `$.store` cannot be read. */
  isStoreUnreadable: boolean
  /** How many more writes are refused, as while a slow drawing is still on its way. */
  refusedWrites: number
  /** The newest value of each key in `$.state`. */
  state: Map<string, unknown>
  panel: () => Panel
  /** Another terminal keeps its session. */
  keepElsewhere: (key: string, value: unknown) => void
}

/**
 * Stands for the engine beneath the mod. Every test of the panel calls it first, because nothing answers the mod's calls
 * otherwise.
 *
 * @param on - The test's own hooks, which sit beneath the mod.
 * @param kept - What the store holds from earlier sessions.
 * @returns What the test changes and reads.
 */
export function world(on: On, kept: Record<string, unknown> = {}): World {
  const made: World = {
    calls: [],
    grounds: [],
    afterStoreRead: () => {},
    store: new Map(Object.entries(kept)),
    isStoreHeld: false,
    isStoreUnreadable: false,
    isPaneOpen: false,
    keysGoTo: { site: 'prompt' },
    prompt: { text: '', isBlocked: false, fillMs: 0 },
    session: { id: 'session-a', next: 'session-a', surfaces: ['terminal'] },
    clock: mock.clock(on, { now: 1_800_000_000_000 }),
    refusedWrites: 0,
    state: new Map(),
    panel: () => made.state.get('panel') as Panel,
    keepElsewhere: (key, value) => {
      versions.set(key, versionOf(key) + 1)
      made.store.set(key, value)
    },
  }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.surfaces' as never, (() => ({ value: made.session.surfaces })) as never)
  on('session.id' as never, (() => ({ value: made.session.id })) as never)
  on('session.load', () => {
    // The kit swaps no conversation and takes no other answer from a test; the mod goes by the id, which changes as in a session
    made.session.id = made.session.next
    return { skip: 'the test kit has one conversation' }
  })
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.state', (_, e) => ({ status: e.status }) as never)
  on('command.register', (_, e) => {
    made.calls.push(`register /${e.name}`)
    return { value: { command: e.name } }
  })
  on('ui.panes' as never, (() => ({ value: made.isPaneOpen ? [{ id: 'sidepanel', title: 'Side panel', isShown: true, isFocused: false, isPlaced: true }] : [] })) as never)
  on('ui.open', (_, e) => {
    made.isPaneOpen = true
    made.grounds.push(e.backgroundColor)
    if (e.focus === true) made.keysGoTo = { site: 'pane', element: null }
    else made.calls.push(`open ${e.placement ?? 'dock'}`)
    return { value: { isPlaced: true } }
  })
  on('ui.focus', { plugin: '*' }, (_, e) => {
    // Claude Code moves the keys within a pane that has them, and into no other
    if (made.keysGoTo.site === 'prompt') return { deny: 'the pane does not hold the keyboard' }
    made.keysGoTo = { site: 'pane', element: e.element ?? null }
    return {}
  })
  on('ui.close', (() => {
    made.isPaneOpen = false
    made.calls.push('close')
    return { value: undefined }
  }) as never)
  on('prompt.read' as never, (() => ({ value: { text: made.prompt.text, cursor: made.prompt.text.length } })) as never)
  on('prompt.fill', async (_, e) => {
    if (made.prompt.fillMs > 0) await made.clock.sleep(made.prompt.fillMs)
    // The box takes nothing under a dialog
    if (made.prompt.isBlocked) return { isFilled: false, reason: 'a dialog is open' } as never
    made.calls.push(`fill ${e.text}`)
    made.prompt.text = e.text
    return { isFilled: true, text: e.text, cursor: e.text.length } as never
  })
  /** How often each key was written, which is its version. */
  const versions = new Map<string, number>()
  const versionOf = (key: string) => versions.get(key) ?? (made.store.has(key) ? 1 : 0)
  on('store.get' as never, ((_: unknown, e: { key: string; isVersioned?: true }) => {
    if (made.isStoreUnreadable) return { deny: 'another session holds the store' }
    const value = made.store.get(e.key)
    if (e.isVersioned !== true) return { value }
    const read = { value, version: versionOf(e.key) }
    made.afterStoreRead(e.key)
    return read
  }) as never)
  on('store.set' as never, ((_: unknown, e: { key: string; value: unknown }) => {
    if (made.isStoreHeld) return { deny: 'another session holds the store' }
    const all = new Map([...made.store, [e.key, e.value]])
    if (JSON.stringify(Object.fromEntries(all)).length > 4 * 1024 * 1024) return { deny: 'the store is over 4 MiB' }
    versions.set(e.key, versionOf(e.key) + 1)
    made.store.set(e.key, JSON.parse(JSON.stringify(e.value)))
    return { value: { isSet: true, version: 1 } }
  }) as never)
  on('store.delete' as never, ((_: unknown, e: { key: string; ifVersion?: number }) => {
    if (e.ifVersion !== undefined && e.ifVersion !== versionOf(e.key)) return { value: { isDeleted: false, version: versionOf(e.key) } }
    made.store.delete(e.key)
    return { value: { isDeleted: true, version: 0 } }
  }) as never)
  on('store.keys' as never, (() => ({ value: [...made.store.keys()] })) as never)
  // The kit keeps `$.state` itself and draws again what read it
  on('state.set', async (_, e, next) => {
    if (made.refusedWrites > 0) {
      made.refusedWrites -= 1
      return { deny: 'it was made while ui.render is being dispatched, and drawing is pure' } as never
    }
    const written = await next(e)
    made.state.set(e.key, e.value)
    return written
  })
  return made
}

/** The panel as a terminal seats it: 58 columns beside a chat of 132, or the whole window. */
export const mountPanel = ($: Engine, { columns = 58, rows = 45, placement = 'dock', isFullscreen = true }: { columns?: number; rows?: number; placement?: 'dock' | 'full'; isFullscreen?: boolean } = {}) =>
  $.ui.mount({
    plugin: 'sidepanel',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'sidepanel',
    viewport: { columns: 132, rows: 47, isFullscreen },
    props: { title: 'Side panel', isFocused: false, bodyColumns: columns, placement, scroll: { offset: 0, bodyRows: rows }, view: {} },
  } as never)

/** The labels at the right of the row under the prompt, where the button stands. */
export const mountButton = ($: Engine, { isFullscreen = true }: { isFullscreen?: boolean } = {}) =>
  $.ui.mount({ plugin: 'sidepanel', surface: 'terminal', component: 'SessionMode', requestId: 'session-mode', viewport: { columns: 132, rows: 47, isFullscreen }, props: { modes: ['focus'] } } as never)

/** Types `/sidepanel` in a terminal. */
export const typeCommand = ($: Engine, isFullscreen = true) =>
  $.command.run({ command: 'sidepanel', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen, columns: 132 } } as never)

/** Starts a session, as Claude Code does before the first prompt. */
export const start = ($: Engine, surface: 'terminal' | null = 'terminal') => $.session.start({ cwd: '/work/app', surface, isInteractive: surface !== null })
