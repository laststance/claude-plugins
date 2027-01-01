import type { ChangesView } from '../../../types'
import type { ListFailure } from '../folderState'
import type { FolderEntry, KnownFiles } from '../git/listFiles'
import type { ChangedFile } from '../types'
import { visibleName } from './visibleName'

/** The two parts of the tree. */
export type SectionId = 'changed' | 'all'

/** One row of the tree. `depth` counts the folders around it. */
export type TreeRow =
  | { kind: 'section'; id: SectionId; isOpen: boolean }
  | { kind: 'folder'; section: SectionId; path: string; name: string; depth: number; isOpen: boolean }
  /** `file` is `null` for a file that did not change. */
  | { kind: 'file'; section: SectionId; path: string; name: string; depth: number; file: ChangedFile | null }
  | { kind: 'words'; text: string; depth: number }

/** What the tree is made from. */
export type TreeInput = {
  files: readonly ChangedFile[]
  view: Pick<ChangesView, 'filter' | 'isChangedOpen' | 'isAllOpen' | 'closedFolders' | 'openFolders'>
  /** The folders of `All files` that were read, by path; `''` is the top folder. */
  folders: ReadonlyMap<string, readonly FolderEntry[] | ListFailure>
  /** Every file Git knows, for the filter; `null` until it was read. */
  known: KnownFiles | ListFailure | null
}

/** The rows of the last time, since each step of the wheel asks for them. */
let last: { input: TreeInput; rows: readonly TreeRow[] } | undefined

/**
 * Lays the file tree out into a list of rows; the drawing takes the slice that shows.
 *
 * @param input - The changed files, what is open, and what was read of the folders.
 * @returns The rows; the same list as before when nothing in it changed.
 */
export function layoutTree(input: TreeInput): readonly TreeRow[] {
  if (last !== undefined && isSameInput(last.input, input)) return last.rows
  const filter = input.view.filter.trim().toLowerCase()
  const rows = filter === '' ? wholeTree(input) : filteredTree(input, filter)
  last = { input, rows }
  return rows
}

/** Whether the rows would be the same; the view comes out of `$.state` as a new object each time. */
function isSameInput(left: TreeInput, right: TreeInput): boolean {
  const isSameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, index) => value === b[index])
  return (
    left.files === right.files &&
    left.folders === right.folders &&
    left.known === right.known &&
    left.view.filter === right.view.filter &&
    left.view.isChangedOpen === right.view.isChangedOpen &&
    left.view.isAllOpen === right.view.isAllOpen &&
    isSameList(left.view.closedFolders, right.view.closedFolders) &&
    isSameList(left.view.openFolders, right.view.openFolders)
  )
}

/** Both parts as the person left them. */
function wholeTree({ files, view, folders }: TreeInput): TreeRow[] {
  const changed = new Map(files.map(file => [file.path, file]))
  const closed = new Set(view.closedFolders)
  return [
    { kind: 'section', id: 'changed', isOpen: view.isChangedOpen },
    ...(view.isChangedOpen ? rowsOfPaths('changed', [...changed.keys()], changed, closed) : []),
    { kind: 'section', id: 'all', isOpen: view.isAllOpen },
    ...(view.isAllOpen ? rowsOfFolder('', 1, folders, new Set(view.openFolders), changed) : []),
  ]
}

/** The files the filter finds, with all folders open; a part without any is left out. */
function filteredTree({ files, view, known }: TreeInput, filter: string): TreeRow[] {
  const changed = new Map(files.map(file => [file.path, file]))
  const isFound = (path: string) => path.toLowerCase().includes(filter)
  const found = [...changed.keys()].filter(isFound)
  const section = (id: SectionId, rows: TreeRow[]): TreeRow[] => (rows.length === 0 ? [] : [{ kind: 'section' as const, id, isOpen: true }, ...rows])
  const rows = [
    section('changed', rowsOfPaths('changed', found, changed, new Set())),
    view.isAllOpen ? section('all', knownRows(known, isFound, changed)) : [],
  ].flat()
  return rows.length === 0 ? [{ kind: 'words', text: 'No files match', depth: 0 }] : rows
}

/** Lists the files of the whole repository that the filter finds. */
function knownRows(known: TreeInput['known'], isFound: (path: string) => boolean, changed: ReadonlyMap<string, ChangedFile>): TreeRow[] {
  if (known === null || 'reason' in known) return missingRows(known, 1)
  const rows = rowsOfPaths('all', known.paths.filter(isFound), changed, new Set())
  // Above the files, since those found can go on far below the screen
  return known.isCut ? [{ kind: 'words', text: 'Not all files searched', depth: 1 }, ...rows] : rows
}

/** Gives the words in the place of a list. The reason has a row of its own: beside the diff the tree is too narrow for both. */
function missingRows(failure: ListFailure | null, depth: number): TreeRow[] {
  const words = failure === null ? ['Loading…'] : ['Could not read the files:', visibleName(failure.reason)]
  return words.map(text => ({ kind: 'words', text, depth }))
}

/** A folder while the paths are sorted into it. */
type Folder = { folders: Map<string, Folder>; files: string[] }

/** Sorts paths into folders and lists them, folders before files. */
function rowsOfPaths(section: SectionId, paths: readonly string[], changed: ReadonlyMap<string, ChangedFile>, closed: ReadonlySet<string>): TreeRow[] {
  const top: Folder = { folders: new Map(), files: [] }
  for (const path of paths) {
    const names = path.split('/')
    const name = names.pop() ?? path
    let folder = top
    for (const part of names) {
      const next = folder.folders.get(part) ?? { folders: new Map(), files: [] }
      folder.folders.set(part, next)
      folder = next
    }
    folder.files.push(name)
  }
  const rows: TreeRow[] = []
  const list = (folder: Folder, parent: string, depth: number) => {
    for (const [name, inner] of [...folder.folders].sort(([left], [right]) => (left < right ? -1 : 1))) {
      const path = `${parent}${name}`
      const isOpen = !closed.has(path)
      rows.push({ kind: 'folder', section, path, name, depth, isOpen })
      if (isOpen) list(inner, `${path}/`, depth + 1)
    }
    for (const name of folder.files.sort()) rows.push({ kind: 'file', section, path: `${parent}${name}`, name, depth, file: changed.get(`${parent}${name}`) ?? null })
  }
  list(top, '', 1)
  return rows
}

/** Lists a folder of `All files` with the open folders in it. */
function rowsOfFolder(path: string, depth: number, folders: TreeInput['folders'], open: ReadonlySet<string>, changed: ReadonlyMap<string, ChangedFile>): TreeRow[] {
  const entries = folders.get(path) ?? null
  if (entries === null || 'reason' in entries) return missingRows(entries, depth)
  return entries.flatMap(({ name, isFolder }): TreeRow[] => {
    const inner = path === '' ? name : `${path}/${name}`
    if (!isFolder) return [{ kind: 'file', section: 'all', path: inner, name, depth, file: changed.get(inner) ?? null }]
    const isOpen = open.has(inner)
    return [{ kind: 'folder', section: 'all', path: inner, name, depth, isOpen }, ...(isOpen ? rowsOfFolder(inner, depth + 1, folders, open, changed) : [])]
  })
}
