import { describe, expect, test } from 'claude-code/testing'

import { findChangedWords } from '../hooks/changes/layout/findChangedWords'
import { findComments } from '../hooks/changes/layout/findComments'
import { keepPlace } from '../hooks/changes/layout/keepPlace'
import { layoutFile } from '../hooks/changes/layout/layoutFile'
import type { DiffRow } from '../hooks/changes/layout/layoutFile'
import { layoutScope } from '../hooks/changes/layout/layoutScope'
import type { ScopeInput } from '../hooks/changes/layout/layoutScope'
import { layoutTree } from '../hooks/changes/layout/layoutTree'
import type { TreeRow } from '../hooks/changes/layout/layoutTree'
import { scopeInput } from '../hooks/changes/layout/scopeInput'
import { layoutWidth } from '../hooks/changes/layout/layoutWidth'
import { splitLine } from '../hooks/changes/layout/splitLine'
import { NOTHING_OPENED } from '../hooks/changes/lineMemory'
import type { LineMemory } from '../hooks/changes/lineMemory'
import type { ChangedFile, DiffLine } from '../hooks/changes/types'
import { FIRST_VIEW } from '../hooks/changes/viewState'
import { cellsOf } from '../hooks/utils/cellsOf'
import type { ChangesView } from '../types'
import { changed, diffOf, hunk } from './changesWorld'

/** Goes through widths one after the other, as a dragged border does, and writes the layout at each. */
function drag(widths: readonly number[], chosen: Partial<ChangesView> = {}): string[] {
  let view: ChangesView = { ...FIRST_VIEW, ...chosen }
  return widths.map(columns => {
    view = { ...view, layout: layoutWidth(columns, view) }
    return `${columns} ${view.layout.isWide ? 'wide' : 'narrow'} ${view.layout.isSplit ? 'split' : 'unified'}`
  })
}

describe('the layout by width', () => {
  test('with the tree hidden a split diff begins at 84 columns and ends under 80, so the border does not flicker', () => {
    // Act, Assert
    expect(drag([57, 58, 79, 80, 83, 84, 132, 84, 83, 80, 79, 83], { isTreeShown: false })).toEqual([
      '57 narrow unified',
      '58 narrow unified',
      '79 narrow unified',
      '80 narrow unified',
      '83 narrow unified',
      '84 wide split',
      '132 wide split',
      '84 wide split',
      '83 wide split',
      '80 wide split',
      '79 narrow unified',
      '83 narrow unified',
    ])
  })

  test('beside the tree the diff is split once it has 84 columns itself, and until it has less than 80', () => {
    // Act, Assert
    expect(drag([84, 111, 112, 108, 107, 111, 80, 79])).toEqual([
      '84 wide unified',
      '111 wide unified',
      '112 wide split',
      '108 wide split',
      '107 wide unified',
      '111 wide unified',
      '80 wide unified',
      '79 narrow unified',
    ])
  })

  test('a style picked by hand stays picked: Unified at any width, Split as soon as there is room', () => {
    // Act, Assert
    expect(drag([132, 200], { style: 'unified', isTreeShown: false })).toEqual(['132 wide unified', '200 wide unified'])
    expect(drag([58, 84], { style: 'split', isTreeShown: false })).toEqual(['58 narrow unified', '84 wide split'])
  })
})

describe('the scope row', () => {
  const INPUT: ScopeInput = {
    label: 'Branch',
    counts: { added: 499, removed: 226 },
    branches: { branch: 'main', base: 'origin/main' },
    files: { before: '13', name: '', after: '' },
    isWide: false,
  }

  /** Writes the row as it is drawn. */
  const rowAt = (columns: number) => {
    const { branch, base, pullRequest, files, isStyleShown, isCollapseShown } = layoutScope(columns, INPUT)
    const left = `Branch⌄ +499 -226${base === null ? '' : ` ${branch === null ? '' : `${branch} → `}${base}⌄`}`
    return `${left} ⟳${isStyleShown ? ' ◧' : ''}${isCollapseShown ? ' ≡' : ''} ▥ ${files}${pullRequest === null ? '' : ` [ ${pullRequest} ]`}`
  }

  test('things go in the order of the spec, and the entry, the counts, ⟳ and ▥ stay', () => {
    // Act, Assert
    expect([83, 68, 67, 61, 60, 58, 48, 47, 43, 42, 41, 40, 39, 34, 24].map(columns => `${columns} ${rowAt(columns)}`)).toEqual([
      '83 Branch⌄ +499 -226 main → origin/main⌄ ⟳ ◧ ≡ ▥ 13 [ Open PR ]',
      '68 Branch⌄ +499 -226 main → origin/main⌄ ⟳ ◧ ≡ ▥ 13 [ Open PR ]',
      '67 Branch⌄ +499 -226 origin/main⌄ ⟳ ◧ ≡ ▥ 13 [ Open PR ]',
      '61 Branch⌄ +499 -226 origin/main⌄ ⟳ ◧ ≡ ▥ 13 [ Open PR ]',
      '60 Branch⌄ +499 -226 origin/main⌄ ⟳ ◧ ≡ ▥ 13 [ PR ]',
      '58 Branch⌄ +499 -226 origin/main⌄ ⟳ ◧ ≡ ▥ 13 [ PR ]',
      '48 Branch⌄ +499 -226 origin/main⌄ ⟳ ◧ ≡ ▥ 13 [ PR ]',
      '47 Branch⌄ +499 -226 origin/ma…⌄ ⟳ ◧ ≡ ▥ 13 [ PR ]',
      '43 Branch⌄ +499 -226 origi…⌄ ⟳ ◧ ≡ ▥ 13 [ PR ]',
      '42 Branch⌄ +499 -226 origin…⌄ ⟳ ≡ ▥ 13 [ PR ]',
      '41 Branch⌄ +499 -226 origi…⌄ ⟳ ≡ ▥ 13 [ PR ]',
      '40 Branch⌄ +499 -226 origin…⌄ ⟳ ▥ 13 [ PR ]',
      '39 Branch⌄ +499 -226 origi…⌄ ⟳ ▥ 13 [ PR ]',
      '34 Branch⌄ +499 -226 ⟳ ▥ 13 [ PR ]',
      '24 Branch⌄ +499 -226 ⟳ ▥ 13',
    ])
  })
})

describe('what `▥` names', () => {
  test('5,000 files that change at once are looked up once each, so the drawing is not held up', () => {
    // Arrange: counts how often a path of the changed files is looked at
    const files = Array.from({ length: 5000 }, (_, index) => changed(`src/file-${index}.ts`, []))
    let looks = 0
    const changedNow = new Proxy(files.map(({ path }) => path), { get: (paths, name) => ((looks += 1), Reflect.get(paths, name)) })

    // Act
    const { files: words } = scopeInput('branch', diffOf(files), changedNow, false)

    // Assert
    expect(words).toEqual({ before: '5000 files changed', name: '', after: '' })
    expect(looks).toBeLessThan(20_000)
  })
})

/** Writes rows as text: the numbers of both sides and the text of a line, or the arrows and the count of a bar. */
function textsOf(rows: readonly DiffRow[]): string[] {
  return rows.map(row => {
    if (row.kind === 'bar') return `${row.bar} ${row.to - row.from + 1}`
    if (row.kind === 'line') return `${row.side.line.old ?? '.'} ${row.side.line.new ?? '.'} ${row.side.line.text}`
    if (row.kind === 'pair') return [row.left, row.right].map(side => (side === null ? '////' : `${side.line.old ?? side.line.new} ${side.line.text}`)).join(' | ')
    return row.kind
  })
}

describe('the bars of unmodified lines', () => {
  const FILE = changed('a.rs', [hunk(27, 27, [' a', '+b'], 'fn first() {'), hunk(48, 49, [' c', '-d']), hunk(120, 120, [' e', '+f'])], { lineCount: 165 })
  const rowsWith = (memory: Partial<LineMemory>) => layoutFile(FILE, { isSplit: false, columns: 58, isCollapsed: false, isLargeShown: false, memory: { ...NOTHING_OPENED, ...memory } })
  const opened = (...numbers: number[]) => new Map(numbers.map(old => [old, { kind: 'same', old, new: old + 1, text: `line ${old}` } satisfies DiffLine]))

  test('⌃ above the first code, ↕ for a gap of up to 20 lines, both arrows for a longer one, ⌄ at the end', () => {
    // Act, Assert
    expect(textsOf(rowsWith({}))).toEqual(['header', 'up 26', '27 27 a', '. 28 b', 'gap 20', '48 49 c', '49 . d', 'both 70', '120 120 e', '. 121 f', 'down 44'])
  })

  test('opened lines stand in their gap with a smaller bar beside them, and no bar is left when all are open', () => {
    // Act
    const part = textsOf(rowsWith({ opened: opened(28, 29) }))
    const all = textsOf(rowsWith({ opened: opened(...Array.from({ length: 20 }, (_, index) => 28 + index)) }))

    // Assert
    expect(part.slice(3, 8)).toEqual(['. 28 b', '28 29 line 28', '29 30 line 29', 'gap 18', '48 49 c'])
    expect(all.filter(row => row.startsWith('gap'))).toEqual([])
  })

  test('the line of the enclosing function stands alone between two bars, and nowhere else', () => {
    // Arrange
    const first = FILE.body.kind === 'hunks' ? FILE.body.hunks[0] : undefined
    const contextAt = (number: number): Partial<LineMemory> =>
      first === undefined ? {} : { contexts: new Map([[first, { kind: 'same', old: number, new: number, text: 'fn first() {' }]]) }

    // Assert
    expect(textsOf(rowsWith(contextAt(20))).slice(0, 5)).toEqual(['header', 'up 19', '20 20 fn first() {', 'gap 6', '27 27 a'])
    // Right above the code there is no second bar it could stand over
    expect(textsOf(rowsWith(contextAt(26))).slice(0, 3)).toEqual(['header', 'up 26', '27 27 a'])
  })
})

describe('two lines that stand for each other', () => {
  test('a changed word begins with its letter and not with the mark on it, which could not be drawn alone', () => {
    // Arrange: an overline on a letter, a Hindi word, a Japanese letter with its mark apart
    const removed = 'let z = नमस्ते か'
    const added = 'let z\u0305 = नमस्कार か\u3099'

    // Act
    const words = findChangedWords(removed, added).added.map(({ start, end }) => added.slice(start, end))

    // Assert
    expect(words).toEqual(['z\u0305', 'नमस्कार か\u3099'])
  })

  test('only the words that differ count as changed, and a single character between two of them counts with them', () => {
    // Act, Assert
    expect(findChangedWords('.item(&item(app, "About Signage"))', '.item(&item(app, "Laststance.io"))')).toEqual({
      removed: [{ start: 18, end: 31 }],
      added: [{ start: 18, end: 31 }],
    })
  })

  test('a changed Japanese letter is marked alone, since the language has no blanks between words', () => {
    // Act, Assert
    expect(findChangedWords('これは古い説明です。', 'これは新しい説明です。')).toEqual({ removed: [{ start: 3, end: 4 }], added: [{ start: 3, end: 5 }] })
  })

  test('two long lines without a word in common are marked whole and do not hold up the panel', () => {
    // Arrange
    const long = (word: string) => Array.from({ length: 2000 }, (_, index) => `${word}${index}`).join(' ')

    // Act
    const { removed } = findChangedWords(long('a'), long('b'))

    // Assert
    expect(removed).toEqual([{ start: 0, end: long('a').length }])
  })
})

describe('lines inside a block comment', () => {
  test('a file whose ending is a word of JavaScript, such as a.constructor, is drawn like any other', () => {
    // Arrange
    const lines: DiffLine[] = [{ kind: 'added', old: null, new: 1, text: 'return undefined' }]

    // Act
    const found = findComments('a.constructor', lines)

    // Assert
    expect([...found]).toEqual([])
  })

  const inside = (path: string, lines: readonly string[]) => [...findComments(path, hunk(1, 1, lines).lines)].map(line => line.text)

  test('a comment that began above the first line ends where its end stands', () => {
    // Act, Assert
    expect(inside('a.ts', ['  * the end of a comment', '  */', ' const a = 1'])).toEqual([' * the end of a comment', ' */'])
  })

  test('the signs inside a text, a pattern and a line comment begin and end none', () => {
    // Act, Assert
    expect(inside('a.ts', [" const all = 'src/*'", ' // see src/*', ' text.replace(/ */g, "")', ' const b = 2'])).toEqual([])
  })

  test('each side of the diff is read by itself', () => {
    // Act, Assert
    expect(inside('a.ts', ['-/* old', '-   text */', '+const a = 1', ' const b = 2'])).toEqual(['   text */'])
  })

  test('a language without them has none', () => {
    // Act, Assert
    expect(inside('a.sh', [' ls src/*', ' echo done'])).toEqual([])
  })
})

describe('the line that stays at the top', () => {
  const rowsOfLines = (lines: readonly string[], isSplit = false) =>
    layoutFile(changed('a.ts', [hunk(1, 1, lines)]), { isSplit, columns: 100, isCollapsed: false, isLargeShown: false, memory: NOTHING_OPENED })
  const topText = (rows: readonly DiffRow[], top: number) => textsOf(rows.slice(top + 1, top + 2))[0]

  test('among equal lines it is the one with the same lines around it, also in a new file where all numbers moved', () => {
    // Arrange
    const body = (name: string) => [`+function ${name}() {`, '+  return 1', '+}', '+']
    const before = rowsOfLines(['a', 'b', 'c', 'd'].flatMap(body))
    const after = rowsOfLines(['new1', 'new2', 'a', 'b', 'c', 'd'].flatMap(body))
    const top = before.findIndex(row => row.kind === 'line' && row.side.line.text === 'function c() {') + 1

    // Act
    const kept = keepPlace(before, top, after)

    // Assert
    expect(topText(before, top)).toBe('. 11 }')
    expect(topText(after, kept)).toBe('. 19 }')
  })

  test('the same lines are found again when the diff changes from unified to split', () => {
    // Arrange
    const lines = [' a', '-b', '-c', '+d', '+e', ' f', ' g']
    const unified = rowsOfLines(lines)
    const split = rowsOfLines(lines, true)

    // Act
    const kept = keepPlace(unified, 5, split)

    // Assert
    expect(topText(unified, 5)).toBe('4 4 f')
    expect(topText(split, kept)).toBe('4 f | 4 f')
  })
})

describe('All files', () => {
  /** Writes rows as text, a blank for each folder around them; a file that did not change has a dot. */
  const write = (rows: readonly TreeRow[]) =>
    rows.map(row => {
      if (row.kind === 'section') return `${row.isOpen ? '⌄' : '›'} ${row.id}`
      if (row.kind === 'folder') return `${' '.repeat(row.depth)}${row.isOpen ? '⌄' : '›'} ${row.name}`
      return `${' '.repeat(row.depth)}${row.kind === 'words' ? row.text : `${row.file?.state ?? '.'} ${row.name}`}`
    })
  const files: ChangedFile[] = [changed('src/a.ts', [])]
  const folders = new Map([
    ['', [{ name: '.github', isFolder: true }, { name: 'src', isFolder: true }, { name: 'README.md', isFolder: false }]],
    ['src', [{ name: 'a.ts', isFolder: false }, { name: 'b.ts', isFolder: false }]],
  ])

  test('it lists the whole folder, a folder when it is opened, and tells changed files from others', () => {
    // Arrange
    const view = { ...FIRST_VIEW, isChangedOpen: false, isAllOpen: true, openFolders: ['src', '.github'] }

    // Act
    const rows = layoutTree({ files, view, folders, known: null })

    // Assert
    expect(write(rows)).toEqual(['› changed', '⌄ all', ' ⌄ .github', '  Loading…', ' ⌄ src', '  M a.ts', '  . b.ts', ' . README.md'])
  })

  test('the filter looks through every file Git knows while it is open, and through the changed ones only while it is closed', () => {
    // Arrange
    const known = { paths: ['.github/a.yml', 'README.md', 'src/a.ts', 'src/b.ts'], isCut: false }
    const view = { ...FIRST_VIEW, filter: 'src/', isAllOpen: true }

    // Act
    const open = layoutTree({ files, view, folders, known })
    const closed = layoutTree({ files, view: { ...view, isAllOpen: false }, folders, known })

    // Assert
    expect(write(open)).toEqual(['⌄ changed', ' ⌄ src', '  M a.ts', '⌄ all', ' ⌄ src', '  M a.ts', '  . b.ts'])
    expect(write(closed)).toEqual(['⌄ changed', ' ⌄ src', '  M a.ts'])
  })
})

test('a wrapped line with emoji loses no character, and none of its rows is wider than the panel', () => {
  // Arrange
  const text = '✅ ok ⚠\ufe0f 構成 1\ufe0f\u20e3 👨\u200d👩\u200d👧 '.repeat(6)

  // Act
  const pieces = splitLine(text, 9).map(({ start, end }) => text.slice(start, end))

  // Assert
  expect(pieces.join('')).toBe(text)
  expect(Math.max(...pieces.map(cellsOf))).toBe(9)
  expect(pieces.filter(piece => /^[\u200d\ufe0f\u20e3]/u.test(piece))).toEqual([])
})
