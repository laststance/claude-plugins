import { describe, expect, test } from 'claude-code/testing'

import type { ChangedFile } from '../hooks/changes/types'
import { changed, changesWorld, diffOf, hunk, mountChanges } from './changesWorld'

/** The file on disk: 90 lines, the 40th changed, and a function that begins at line 10. */
const LINES = Array.from({ length: 90 }, (_, index) => (index === 9 ? 'fn create(app: &AppHandle) {' : index === 39 ? 'new 40' : `line ${index + 1}`))
const textOf = (lines: readonly string[]) => `${lines.join('\n')}\n`

/** The file as Git tells it. */
const fileOf = (lines: readonly string[]): ChangedFile => {
  const at = lines.indexOf('new 40')
  const around = (from: number, to: number) => lines.slice(from, to).map(line => ` ${line}`)
  return changed('a.rs', [hunk(37, at - 2, [...around(at - 3, at), '-line 40', '+new 40', ...around(at + 1, at + 4)], 'fn create(app: &AppHandle) {')], {
    lineCount: lines.length,
  })
}

/** The rows of bars, without the blanks around them. */
const barsOf = (screen: string[]) => screen.filter(row => row.includes('unmodified')).map(row => row.trim())

describe('opening unmodified lines, with the Git reader', () => {
  test('⌃ opens the 20 lines above the code, ⌄ those under it, and the line of the enclosing function stands between two bars', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 60 }, {}, { 'a.rs': textOf(LINES) })
    await world.start()
    await world.read(diffOf([fileOf(LINES)]))
    const ui = await mountChanges($, on, world)
    const first = await ui.screen()

    // Act
    await ui.press({ key: 'open up 11 a.rs' })
    const up = await ui.screen()
    await ui.press({ key: 'open 44 a.rs' })
    const down = await ui.screen()

    // Assert
    expect(barsOf(first)).toEqual(['⌃ 9 unmodified lines', '⌄  ⌃ 26 unmodified lines', '⌄ 47 unmodified lines'])
    expect(first.slice(1, 6)).toEqual([
      'RS a.rs                                              +1 -1',
      '     ⌃ 9 unmodified lines',
      '  10 fn create(app: &AppHandle) {',
      '  ⌄  ⌃ 26 unmodified lines',
      '  37 line 37',
    ])
    expect(barsOf(up)).toEqual(['⌃ 9 unmodified lines', '↕ 6 unmodified lines', '⌄ 47 unmodified lines'])
    expect(up).toContain('  17 line 17')
    expect(barsOf(down)).toEqual(['⌃ 9 unmodified lines', '↕ 6 unmodified lines', '⌄ 27 unmodified lines'])
    expect(down).toContain('  63 line 63')
  })

  test('⌄ shows the lines it opens, also when its bar is the first row under the header; ⌃ leaves the bar where it is', async ($, on) => {
    // Arrange: the bar of lines 13 to 98 stands right under the header of the file in view
    const disk = Array.from({ length: 200 }, (_, index) => `line ${index + 1}`)
    const file = changed('a.rs', [hunk(10, 10, [' line 10', '+line 11', ' line 12']), hunk(98, 99, [' line 99', '+line 100', ' line 101'])], { lineCount: 200 })
    const world = changesWorld({ columns: 58, rows: 7 }, { diffTop: 4, layout: { columns: 58, isWide: false, isSplit: false } }, { 'a.rs': textOf(disk) })
    await world.start()
    await world.read(diffOf([file]))
    const ui = await mountChanges($, on, world)
    const closed = await ui.screen()

    // Act
    await ui.press({ key: 'open up 13 a.rs' })
    const up = await ui.screen()
    await ui.press({ key: 'open down 13 a.rs' })
    const down = await ui.screen()

    // Assert
    expect(closed.slice(2, 4)).toEqual(['  ⌄  ⌃ 86 unmodified lines', '  99 line 99'])
    expect(up.slice(2, 4)).toEqual(['  ⌄  ⌃ 66 unmodified lines', '  79 line 79'])
    expect(down.slice(2, 5)).toEqual(['  12 line 12', '  13 line 13', '  14 line 14'])
  })

  test('a line that Git takes for the head of a function, but is none, is not shown alone', async ($, on) => {
    // Arrange
    const lines = LINES.map((line, index) => (index === 9 ? 'import {' : line))
    const file = fileOf(lines)
    const hunks = file.body.kind === 'hunks' ? file.body.hunks.map(each => ({ ...each, context: 'import {' })) : []
    const world = changesWorld({ columns: 58, rows: 30 }, {}, { 'a.rs': textOf(lines) })
    await world.start()

    // Act
    await world.read(diffOf([{ ...file, body: { kind: 'hunks', hunks } }]))
    const ui = await mountChanges($, on, world)

    // Assert
    expect(barsOf(await ui.screen())).toEqual(['⌃ 36 unmodified lines', '⌄ 47 unmodified lines'])
  })

  test('the line of the enclosing function shows after the next reading, when the file was newer than the first one', async ($, on) => {
    // Arrange: the new line stands under the change, so the bar above it is the same in both readings
    const longer = [...LINES, 'last']
    const world = changesWorld({ columns: 58, rows: 60 }, {}, { 'a.rs': textOf(longer) })
    await world.start()
    await world.read(diffOf([fileOf(LINES)]))
    const ui = await mountChanges($, on, world)
    const first = barsOf(await ui.screen())

    // Act
    await world.read(diffOf([fileOf(longer)]))

    // Assert
    expect(first).toEqual(['⌃ 36 unmodified lines', '⌄ 47 unmodified lines'])
    expect(barsOf(await ui.screen())).toEqual(['⌃ 9 unmodified lines', '⌄  ⌃ 26 unmodified lines', '⌄ 48 unmodified lines'])
  })

  test('a file that never is as Git tells it, such as one a filter of Git changes, is not read again for ever', async ($, on) => {
    // Arrange: each attempt has Git read again, and a reading that differs in nothing must not lead to the next
    const world = changesWorld({ columns: 58, rows: 60 }, {}, { 'lfs.rs': 'version https://git-lfs.github.com/spec/v1\n' })
    await world.start()
    const ui = await mountChanges($, on, world)
    const reads: number[] = []

    // Act
    for (let reading = 0; reading < 5; reading += 1) {
      await world.read(diffOf([{ ...fileOf(LINES), path: 'lfs.rs' }]))
      await ui.screen()
      reads.push(world.filesRead())
    }

    // Assert
    expect(reads[4]).toBe(reads[2])
    expect(reads[0]).toBeGreaterThan(0)
  })

  test('a file with several functions and opened lines is read from disk once for each reading of Git', async ($, on) => {
    // Arrange: three changes, each in a function of its own
    const disk = Array.from({ length: 150 }, (_, index) => (index % 50 === 9 ? `fn part${index}() {` : `line ${index + 1}`))
    const hunks = () =>
      [30, 80, 130].map(at => {
        const around = (from: number, to: number) => disk.slice(from - 1, to).map(line => ` ${line}`)
        return hunk(at, at, [...around(at, at + 2), `-old ${at}`, `+${disk[at + 2]}`, ...around(at + 4, at + 6)], `fn part${at - 21}() {`)
      })
    const reading = () => diffOf([changed('a.rs', hunks(), { lineCount: 150 })])
    const world = changesWorld({ columns: 58, rows: 60 }, {}, { 'a.rs': textOf(disk) })
    await world.start()
    await world.read(reading())
    const ui = await mountChanges($, on, world)
    const costs = async () => [world.filesRead(), world.runsOf('rev-parse')]

    // Act
    const first = await ui.screen()
    const afterTheFirst = await costs()
    await ui.press({ key: 'open 137 a.rs' })
    await ui.screen()
    const afterThePress = await costs()
    await world.read(reading())
    const second = await ui.screen()

    // Assert
    expect(first.filter(row => row.includes('fn part')).map(row => row.trim())).toEqual(['10 fn part9() {', '60 fn part59() {', '110 fn part109() {'])
    expect(second.filter(row => row.includes('fn part'))).toEqual(first.filter(row => row.includes('fn part')))
    expect(second).toContain(' 150 line 150')
    expect([afterTheFirst, afterThePress, await costs()]).toEqual([[1, 1], [2, 2], [3, 3]])
  })

  test('opened lines stay open when Git is read again, with their new numbers', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 60 }, {}, { 'a.rs': textOf(LINES) })
    await world.start()
    await world.read(diffOf([fileOf(LINES)]))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await ui.press({ key: 'open up 11 a.rs' })

    // Act
    const longer = ['first', ...LINES]
    world.write('a.rs', textOf(longer))
    const file = fileOf(longer)
    const hunks = file.body.kind === 'hunks' ? file.body.hunks : []
    await world.read(diffOf([{ ...file, added: 2, body: { kind: 'hunks', hunks: [hunk(1, 1, ['+first', ' line 1', ' line 2', ' line 3']), ...hunks] } }]))
    const screen = await ui.screen()

    // Assert
    expect(barsOf(screen)).toEqual(['↕ 6 unmodified lines', '↕ 6 unmodified lines', '⌄ 47 unmodified lines'])
    expect(screen).toContain('  18 line 17')
  })

  test('a file that changed since the last reading is read again first, and the lines open then', async ($, on) => {
    // Arrange
    const world = changesWorld({ columns: 58, rows: 60 }, {}, { 'a.rs': textOf(LINES) })
    await world.start()
    await world.read(diffOf([fileOf(LINES)]))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    const longer = ['first', 'second', ...LINES]
    world.write('a.rs', textOf(longer))

    // Act
    await ui.press({ key: 'open 44 a.rs' })
    const waiting = await ui.screen()
    await world.read(diffOf([fileOf(longer)]))
    const opened = await ui.screen()

    // Assert
    expect(waiting).not.toContain('  44 line 44')
    expect(opened).toContain('  46 line 44')
    expect(barsOf(opened).at(-1)).toBe('⌄ 27 unmodified lines')
  })

  test('lines opened before the file changed twice do not cost the drawing while the next reading is on its way', async ($, on) => {
    // Arrange
    const long = (name: string) => `${name} ${'word '.repeat(20)}`
    const lines = LINES.map((line, index) => (index > 15 && index < 36 ? long(line) : line))
    const world = changesWorld({ columns: 58, rows: 90 }, {}, { 'a.rs': textOf(lines) })
    await world.start()
    await world.read(diffOf([fileOf(lines)]))
    const ui = await mountChanges($, on, world)
    await ui.screen()
    await ui.press({ key: 'open up 11 a.rs' })
    await ui.screen()

    // Act: Git tells of 20 new lines, and the file has one more by then
    const added = Array.from({ length: 20 }, (_, index) => long(`added ${index + 1}`))
    const file = fileOf([...added, ...lines])
    const hunks = file.body.kind === 'hunks' ? file.body.hunks : []
    world.write('a.rs', textOf(['newer', ...added, ...lines]))
    await world.read(diffOf([{ ...file, body: { kind: 'hunks', hunks: [hunk(1, 1, [...added.map(line => `+${line}`), ' line 1', ' line 2', ' line 3']), ...hunks] } }]))
    const screen = await ui.screen()

    // Assert
    expect(screen[1]).toStartWith('RS a.rs')
    expect(screen.filter(row => row.includes('added'))).toHaveLength(20)
    expect(screen).toContain('  37 line 17 word word word word word word word word word…')
  })
})
