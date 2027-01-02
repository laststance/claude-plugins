import type { EngineInterface, ProcessRunResult, RenderElement } from 'claude-code'
import type { TestBody } from 'claude-code/testing'

import { adoptDiff } from '../hooks/changes/adoptDiff'
import { drawChanges } from '../hooks/changes/drawChanges'
import { registerChanges } from '../hooks/changes/registerChanges'
import type { ChangedFile, Diff, DiffLine, DiffStatus, Hunk } from '../hooks/changes/types'
import { FIRST_VIEW } from '../hooks/changes/viewState'
import { cellsOf } from '../hooks/utils/cellsOf'
import { charactersOf } from '../hooks/utils/charactersOf'
import { cutToCells } from '../hooks/utils/cutToCells'
import type { ChangesView, Panel } from '../types'

type Engine = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]

/** The cells Changes has. */
type Room = { columns: number; rows: number }

/**
 * Writes the lines of a hunk as a patch has them: a blank, `+` or `-` before each line, and `\` before Git's note.
 *
 * @param oldStart - The number of the first line in the old file.
 * @param newStart - The same in the new file.
 * @param patch - The lines.
 * @param context - The line of the enclosing function, as Git puts it into the hunk's header.
 * @example
 * hunk(1, 1, [' a', '-b', '+c'])
 */
export function hunk(oldStart: number, newStart: number, patch: readonly string[], context: string | null = null): Hunk {
  let old = oldStart
  let now = newStart
  const kinds = { ' ': 'same', '+': 'added', '-': 'removed', '\\': 'note' } as const
  const lines = patch.map((line): DiffLine => {
    const kind = kinds[line.charAt(0) as keyof typeof kinds]
    const hasOld = kind === 'same' || kind === 'removed'
    const hasNew = kind === 'same' || kind === 'added'
    return { kind, old: hasOld ? old++ : null, new: hasNew ? now++ : null, text: line.slice(1) }
  })
  return { oldStart, newStart, context, lines }
}

/**
 * Makes a changed file.
 *
 * @param path - Its name.
 * @param hunks - Its changes.
 * @param rest - What differs from a modified file without a known length.
 */
export function changed(path: string, hunks: Hunk[], rest: Partial<ChangedFile> = {}): ChangedFile {
  const count = (kind: DiffLine['kind']) => hunks.flatMap(({ lines }) => lines).filter(line => line.kind === kind).length
  return { path, oldPath: null, state: 'M', added: count('added'), removed: count('removed'), body: { kind: 'hunks', hunks }, lineCount: null, ...rest }
}

/** Makes a reading of `main` against `origin/main`. */
export const diffOf = (files: ChangedFile[], rest: Partial<Diff> = {}): Diff => ({
  scope: 'branch',
  // Another entry and another base are another comparison
  comparison: `${rest.scope ?? 'branch'} ${rest.base ?? ''}`,
  sides: { compared: ['0a1b2c3d4e5f60718293a4b5c6d7e8f901234567'], newSide: 'disk', env: {} },
  isBaseMissing: false,
  branch: 'main',
  base: 'origin/main',
  commit: null,
  files,
  moreUntracked: 0,
  isUntrackedCut: false,
  ...rest,
})

/**
 * Stands for the part of the engine that Changes uses: `$.state`, the clock, and the repository on disk. The test kit gives
 * these to a mod only.
 *
 * @param room - The cells of Changes.
 * @param view - What the person chose before.
 * @param disk - The files of the repository by path, for the bars of unmodified lines.
 */
export function changesWorld(room: Room, view: Partial<ChangesView> = {}, disk: Record<string, string> = {}) {
  const panel: Panel = { isOpen: true, tabs: [{ id: 'tab-1', tool: 'changes', title: 'Changes', isBusy: false }], activeId: 'tab-1', nextNumber: 2 }
  const state = new Map<string, unknown>([
    ['changes', { ...FIRST_VIEW, ...view }],
    ['panel', panel],
  ])
  let refusals = 0
  let now = 0
  let timers: { due: number; run: () => unknown }[] = []
  let filesRead = 0
  let diskHeld: Promise<void> | null = null
  let sessionId = 'session-a'
  let isCovered = false
  let root = '/repo'
  const commands: string[] = []
  const answers = new Map<string, Partial<ProcessRunResult> | Promise<Partial<ProcessRunResult>>>()
  const settle = async () => {
    for (let turn = 0; turn < 500; turn += 1) await Promise.resolve()
  }
  const $ = {
    state: {
      get: async ({ key }: { key: string }) => ({ value: state.get(key), version: 1 }),
      set: async ({ key }: { key: string }, value: unknown) => {
        if (refusals > 0) {
          refusals -= 1
          throw new Error('state.set: denied: it was made while ui.render is being dispatched')
        }
        state.set(key, value)
        return { isSet: true, version: 1 }
      },
    },
    clock: {
      after: (ms: number, run: () => unknown) => {
        const timer = { due: now + ms, run }
        timers.push(timer)
        return { cancel: () => (timers = timers.filter(other => other !== timer)) }
      },
    },
    session: { root: async () => root, id: async () => sessionId },
    ui: { panes: async () => [{ id: 'sidepanel', title: 'Side panel', isShown: !isCovered, isFocused: false, isPlaced: true }] },
    process: {
      run: async ([, command = '']: string[]) => {
        commands.push(command)
        return { exitCode: 0, stdout: `${root}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...(await answers.get(command)) }
      },
    },
    fs: {
      read: async (path: string) => {
        filesRead += 1
        await diskHeld
        return disk[path.replace('/repo/', '')] ?? ''
      },
      list: async () => [],
    },
  } as unknown as EngineInterface

  const world = {
    $,
    room,
    view: () => state.get('changes') as ChangesView,
    /** Shows another tool in the panel. */
    showSideChat: () => state.set('panel', { ...panel, tabs: panel.tabs.map(tab => ({ ...tab, tool: 'side-chat' })) }),
    /** Has the next writes fail, as Claude Code refuses those of a drawing that has not ended. */
    refuse: (writes: number) => (refusals = writes),
    /** How many of them are still to come. */
    refusals: () => refusals,
    /** Another conversation takes the place of this one, as at `/clear`. */
    swapSession: (id: string) => (sessionId = id),
    /** Lets the tab of another plugin's pane cover the panel. */
    coverPanel: () => (isCovered = true),
    /** Has Git answer a command, such as `ls-files`, with this; until then each answers the top folder. */
    answerGit: (command: string, answer: Partial<ProcessRunResult> | Promise<Partial<ProcessRunResult>>) => answers.set(command, answer),
    /** The session goes to another folder, as with `/cd`. */
    moveTo: (folder: string) => (root = folder),
    /** How often Git ran a command. */
    runsOf: (command: string) => commands.filter(other => other === command).length,
    /** Has each file that is read from disk wait for this. */
    holdDisk: (until: Promise<void>) => (diskHeld = until),
    /** How often a file was read from disk. */
    filesRead: () => filesRead,
    /** Writes a file of the repository. */
    write: (path: string, text: string) => (disk[path] = text),
    /** Lets time pass and everything that is due run. */
    advance: async (ms = 0) => {
      now += ms
      // What a timer starts can set the next one
      for (let round = 0; round < 10; round += 1) {
        const due = timers.filter(timer => timer.due <= now)
        timers = timers.filter(timer => timer.due > now)
        for (const timer of due) timer.run()
        await settle()
      }
    },
    /** Shows what Git told, or that it could not. */
    show: async (status: DiffStatus) => await adoptDiff($, status),
    /** Shows a new reading of Git. */
    read: async (diff: Diff) => {
      await adoptDiff($, { kind: 'ready', diff, isRefreshing: false, error: null })
    },
  }
  return {
    ...world,
    /** Begins without a diff: the modules remember the one of the last test, as they do between two drawings. */
    start: async () => adoptDiff($, { kind: 'loading' }),
  }
}

type World = ReturnType<typeof changesWorld>

/**
 * Raises an event in the hooks Changes adds. The kit cannot raise a key, and runs the hooks of the mod itself in a copy of its
 * own, which does not know what the test draws.
 *
 * @param world - From {@link changesWorld}.
 * @param event - Its name.
 * @param input - What the engine tells of it.
 * @returns Whether a hook took it, or it went on to Claude Code.
 */
export async function raise(world: World, event: 'ui.key' | 'ui.scroll' | 'ui.message', input: Record<string, unknown>): Promise<'taken' | 'passed'> {
  type Hook = ($: EngineInterface, e: unknown, next: () => unknown) => Promise<unknown>
  const hooks: Hook[] = []
  const on = (name: string, ...rest: [Hook] | [Record<string, unknown>, Hook]) => {
    const [matcher, hook] = rest.length === 1 ? [{}, rest[0]] : rest
    const isMatching = Object.entries(matcher).every(([field, value]) => [value].flat().includes(input[field]))
    if (name === event && isMatching) hooks.push(hook)
    return { catch: () => undefined }
  }
  registerChanges(on as unknown as Parameters<typeof registerChanges>[0])
  let isPassed = true
  for (const hook of hooks) {
    isPassed = false
    await hook(world.$, input, () => ((isPassed = true), {}))
    if (!isPassed) break
  }
  return isPassed ? 'passed' : 'taken'
}

/**
 * Draws Changes in the kit, which checks the tree as Claude Code does, and gives what a person would see.
 *
 * @param engine - The test's `$`.
 * @param on - The test's `on`.
 * @param world - From {@link changesWorld}.
 * @returns The drawing, with `screen()`: the rows as text, and `redraw()`, which a change of the state does in a session.
 */
export async function mountChanges(engine: Engine, on: On, world: World) {
  on('ui.render', { component: 'Pane', requestId: 'changes' }, async ($, e) => {
    if (e.surface !== 'terminal') throw new Error('Changes is drawn in the terminal only')
    const elements = $.ui.resolve(e)
    const clientKeys = new Set<string>()
    // The kit runs the module of a `Client` for the mod itself only; a box of the same size stands for it
    const Client = ({ key, width, height }: { key: string; width?: number | string; height?: number | string }) => {
      if (clientKeys.has(key)) throw new Error(`Client "${key}" is drawn twice; each takes its own key`)
      clientKeys.add(key)
      return <elements.Box key={key} width={width} height={height} />
    }
    return await drawChanges(world.$, { ...elements, Client } as typeof elements, world.room)
  })
  const props = { title: '', isFocused: false, isActive: true, placement: 'dock', bodyColumns: world.room.columns, scroll: { offset: 0, bodyRows: world.room.rows }, view: {} }
  const ui = await engine.ui.mount({ plugin: 'test', surface: 'terminal', component: 'Pane', requestId: 'changes', props } as never)
  const redraw = async () => {
    // A drawing finds what is missing, and what arrives is drawn again
    await ui.redraw()
    await world.advance()
    await ui.redraw()
  }
  return {
    ...ui,
    redraw,
    screen: async () => {
      await redraw()
      return screenOf(await ui.drawn(), world.room)
    },
  }
}

/**
 * Draws Changes and gives the keys of its `Client`s, which lie over the lines a click wraps. Claude Code refuses the whole
 * drawing when one stands twice. It leaves the kit out, which would take seconds for hundreds of drawings.
 *
 * @param world - From {@link changesWorld}.
 */
export async function clientKeysOf(world: World): Promise<string[]> {
  const keys: string[] = []
  const drawNothing = () => null
  const Client = ({ key }: { key: string }) => void keys.push(key)
  const elements = { Box: drawNothing, Button: drawNothing, Client, Code: drawNothing, Input: drawNothing, Text: drawNothing }
  await drawChanges(world.$, elements as unknown as Parameters<typeof drawChanges>[1], world.room)
  return keys
}

/** A node of a drawn tree, as the kit gives it. */
type Node = { type: string; props?: Record<string, unknown>; children?: unknown[] }

/**
 * Lays a drawn tree out into rows of text, as far as Changes uses boxes: rows, columns, sizes, `space-between`, margins,
 * borders, and boxes at a fixed place. Tooltips are hidden until the pointer comes, so they are left out.
 *
 * @param tree - The tree.
 * @param room - The cells of the screen.
 * @returns One text for each row, without the blanks at its end. A character two cells wide stands once.
 */
export function screenOf(tree: RenderElement, { columns, rows }: Room): string[] {
  const grid = Array.from({ length: rows }, () => Array.from({ length: columns }, () => ' '))
  paint(tree as unknown as Node, 0, 0, columns, grid)
  return grid.map(row => row.join('').trimEnd())
}

/** Reads a number out of the props of a node. */
const numberIn = (node: Node, name: string, fallback = 0) => (typeof node.props?.[name] === 'number' ? Number(node.props[name]) : fallback)

/** Lists the children that are drawn; text beside elements stays text. */
const childrenOf = (node: Node) => (node.children ?? []).flat(5).filter(child => child !== null && child !== undefined && child !== false) as (Node | string | number)[]

/** Gives the text a node shows when it is no box. */
function textIn(node: Node | string | number): string {
  if (typeof node !== 'object') return String(node)
  if (node.type === 'Code') return String(node.props?.source ?? '')
  if (node.type === 'Input') return String(node.props?.value || node.props?.placeholder || '')
  const inner = childrenOf(node).map(textIn).join('')
  if (node.type !== 'Button') return inner
  const label = inner === '' ? String(node.props?.label ?? '') : inner
  return node.props?.plain === true ? label : `[ ${label} ]`
}

const isHidden = (node: Node | string | number) => typeof node === 'object' && node.props?.display === 'none'
const isPlaced = (node: Node | string | number) => typeof node === 'object' && node.props?.position === 'absolute'

/** Counts the cells a node takes when nothing stretches it. */
function sizeOf(node: Node | string | number): { width: number; height: number } {
  if (typeof node !== 'object' || node.type !== 'Box') {
    const lines = textIn(node).split('\n')
    return { width: typeof node === 'object' && node.type === 'Client' ? numberIn(node, 'width') : Math.max(...lines.map(cellsOf)), height: lines.length }
  }
  const sizes = childrenOf(node).filter(child => !isPlaced(child)).map(sizeOf)
  const isColumn = node.props?.flexDirection === 'column'
  const add = (values: number[]) => values.reduce((total, value) => total + value, 0)
  const border = node.props?.borderStyle === undefined ? 0 : 2
  const width = isColumn ? Math.max(0, ...sizes.map(size => size.width)) : add(sizes.map(size => size.width))
  const height = isColumn ? add(sizes.map(size => size.height)) : Math.max(0, ...sizes.map(size => size.height))
  const sides = border + numberIn(node, 'paddingLeft') + 2 * numberIn(node, 'paddingX')
  return { width: numberIn(node, 'width', width + sides) + numberIn(node, 'marginLeft'), height: numberIn(node, 'height', height + border) }
}

/** Writes a text into the grid, cut at the edge as the terminal cuts it. */
function write(text: string, left: number, top: number, width: number, grid: string[][]): void {
  let at = left
  for (const character of charactersOf(cutToCells(text, width))) {
    const row = grid[top]
    if (row === undefined || at >= row.length) return
    row[at] = character
    // The second cell of a wide character holds nothing of its own
    if (cellsOf(character) === 2) row[at + 1] = ''
    at += cellsOf(character)
  }
}

/** Paints a node and what it holds. */
function paint(node: Node | string | number, left: number, top: number, room: number, grid: string[][]): void {
  if (typeof node !== 'object' || node.type !== 'Box') {
    for (const [index, line] of textIn(node).split('\n').entries()) write(line, left, top + index, room, grid)
    return
  }
  const hasBorder = node.props?.borderStyle !== undefined
  const margin = numberIn(node, 'marginLeft')
  const width = Math.min(room - margin, numberIn(node, 'width', isPlaced(node) ? sizeOf(node).width : room - margin))
  const { height } = sizeOf(node)
  if (hasBorder) {
    write(`╭${'─'.repeat(width - 2)}╮`, left + margin, top, width, grid)
    for (let row = 1; row < height - 1; row += 1) write(`│${' '.repeat(width - 2)}│`, left + margin, top + row, width, grid)
    write(`╰${'─'.repeat(width - 2)}╯`, left + margin, top + height - 1, width, grid)
  }
  const edge = hasBorder ? 1 : 0
  const inset = edge + numberIn(node, 'paddingLeft') + numberIn(node, 'paddingX')
  const inner = width - inset - edge - numberIn(node, 'paddingX')
  const children = childrenOf(node).filter(child => !isHidden(child))
  const flowing = children.filter(child => !isPlaced(child))
  const used = flowing.reduce<number>((total, child) => total + sizeOf(child).width, 0)
  const gap = node.props?.justifyContent === 'space-between' && flowing.length > 1 ? Math.max(0, (inner - used) / (flowing.length - 1)) : 0
  const isColumn = node.props?.flexDirection === 'column'
  let x = left + margin + inset
  let y = top + edge
  // In the order of the tree, since a box covers only what stands before it
  for (const child of children) {
    if (isPlaced(child)) {
      paint(child, left + margin + edge + numberIn(child as Node, 'left'), top + edge + numberIn(child as Node, 'top'), width, grid)
      continue
    }
    paint(child, x, y, isColumn ? inner : left + margin + inset + inner - x, grid)
    if (isColumn) y += sizeOf(child).height
    else x += sizeOf(child).width + gap
  }
}
