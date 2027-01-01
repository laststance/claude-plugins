import type { Elements, EngineInterface, RenderChildren, ThemeKey } from 'claude-code'

import type { ChangesView } from '../../../types'
import { cellsOf } from '../../utils/cellsOf'
import { cutToCells } from '../../utils/cutToCells'
import { goToFile } from '../goToFile'
import { fileTag } from '../layout/fileTag'
import type { TreeRow } from '../layout/layoutTree'
import { nameKey } from '../layout/nameKey'
import { visibleName } from '../layout/visibleName'
import type { ChangedFile, FileState } from '../types'
import { changeView } from '../viewState'

/** The cells of a file's name that stay in a narrow tree; a shorter name stays whole. */
const LEAST_NAME = 8

/** The cells of a file's row beside its name: the tag, the letter, and the blanks after the tag and the name. */
const AROUND_NAME = 5

/** The colour of a file's name and letter by its state. */
const STATE_COLOURS: Record<FileState, ThemeKey> = { A: 'success', D: 'error', M: 'suggestion', R: 'suggestion', U: 'warning' }

/** Opens or closes one of the two parts of the tree. */
async function toggleSection($: EngineInterface, id: 'changed' | 'all'): Promise<void> {
  await changeView($, view => (id === 'changed' ? { ...view, isChangedOpen: !view.isChangedOpen } : { ...view, isAllOpen: !view.isAllOpen }))
}

/** Opens or closes a folder. Those of `Changed files` start open, those of `All files` closed. */
async function toggleFolder($: EngineInterface, { section, path }: Extract<TreeRow, { kind: 'folder' }>): Promise<void> {
  const key = section === 'changed' ? 'closedFolders' : 'openFolders'
  await changeView($, view => ({ ...view, [key]: view[key].includes(path) ? view[key].filter(other => other !== path) : [...view[key], path] }))
}

/** What the tree is drawn with. */
type TreeDrawing = {
  rows: readonly TreeRow[]
  /** The first row that shows, and how many do. */
  top: number
  height: number
  columns: number
  /** The cells each folder moves its files to the right. */
  step: number
  marked: ChangesView['markedFile']
  /** Whether the rows are what the filter found. All of that is open, so there is nothing to open or to close. */
  isFiltered: boolean
}

/**
 * Draws the rows of the file tree that fit. Each row that a press does something on is a button over its whole width.
 *
 * @param $ - The engine interface of the presses.
 * @param elements - The terminal's elements.
 * @param tree - The rows and the room.
 * @returns One element for each row, `tree.columns` wide.
 */
export function drawTree($: EngineInterface, { Box, Button, Text }: Elements['terminal'], { rows, top, height, columns, step, marked, isFiltered }: TreeDrawing) {
  // Folders deeper than this stand below each other, or no name would be left
  const indentOf = (depth: number) => ' '.repeat(Math.min(depth * step, Math.max(0, columns - AROUND_NAME - LEAST_NAME)))
  const pressable = (key: string, press: () => Promise<void>, isMarked: boolean, label: RenderChildren) => (
    <Box key={`row ${key}`} height={1} width={columns} backgroundColor={isMarked ? 'userMessageBackground' : undefined} hover={{ backgroundColor: 'userMessageBackground' }}>
      <Button key={key} plain hover={{ inverse: false }} onPress={press}>
        {label}
      </Button>
    </Box>
  )
  const opening = (key: string, press: () => Promise<void>, label: string) => {
    const text = <Text color="text">{fill(label, columns)}</Text>
    return isFiltered ? text : pressable(key, press, false, text)
  }
  return rows.slice(top, top + height).map(row => {
    switch (row.kind) {
      case 'section': {
        const label = `${row.isOpen ? '⌄' : '›'} ${row.id === 'changed' ? 'Changed files' : 'All files'}`
        return opening(`tree ${row.id}`, () => toggleSection($, row.id), label)
      }
      case 'folder': {
        const label = `${indentOf(row.depth)}${row.isOpen ? '⌄' : '›'} ${visibleName(row.name)}`
        return opening(`tree ${row.section} ${nameKey(row.path)}/`, () => toggleFolder($, row), label)
      }
      case 'file': {
        const { file, path } = row
        if (file === null) return <Text color="inactive">{fill(`${indentOf(row.depth)}${fileTag(path).letters} ${visibleName(row.name)}`, columns)}</Text>
        return pressable(`tree ${row.section} ${nameKey(path)}`, () => goToFile($, path), path === marked, drawChangedFile(Text, file, visibleName(row.name), indentOf(row.depth), columns))
      }
      case 'words':
        return <Text color="inactive">{fill(`${indentOf(row.depth)}${row.text}`, columns)}</Text>
    }
  })
}

/** Draws a changed file's row: tag, name, counts and letter. A long name loses its middle, and the counts go before too much of it. */
function drawChangedFile(Text: Elements['terminal']['Text'], file: ChangedFile, name: string, indent: string, columns: number) {
  const tag = fileTag(file.path)
  const color = STATE_COLOURS[file.state]
  const added = file.added > 0 ? `+${file.added} ` : ''
  const removed = file.removed > 0 ? `-${file.removed} ` : ''
  const most = columns - indent.length - AROUND_NAME
  const beside = most - added.length - removed.length
  const hasCounts = beside >= Math.min(LEAST_NAME, cellsOf(name))
  const room = hasCounts ? beside : most
  return [
    <Text color={tag.color}>{`${indent}${tag.letters} `}</Text>,
    <Text color={color}>{fill(cutToCells(name, room, 'middle'), room)} </Text>,
    <Text color="success">{hasCounts ? added : ''}</Text>,
    <Text color="error">{hasCounts ? removed : ''}</Text>,
    <Text color={color}>{file.state}</Text>,
  ]
}

/** Cuts a text to a width, or fills it up with blanks, so that the row can be pressed up to its end. */
function fill(text: string, cells: number): string {
  const cut = cutToCells(text, cells)
  return cut + ' '.repeat(Math.max(0, cells - cellsOf(cut)))
}
