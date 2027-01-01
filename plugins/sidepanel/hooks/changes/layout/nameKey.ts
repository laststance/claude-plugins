import { visibleName } from './visibleName'

/**
 * Names a file or a folder in the key of an element. Claude Code refuses a drawing with one key twice, and two names can look the
 * same: a line feed is drawn as `␊`, which a name can also hold.
 *
 * @param path - The path as Git or the disk tells it.
 * @returns The path, or for one with characters that are drawn otherwise its JSON text, which has none of them.
 * @example
 * nameKey('a.ts') // => 'a.ts'
 * nameKey('a\nb.ts') // => '"a\\nb.ts"'
 */
export const nameKey = (path: string) => (visibleName(path) === path ? path : JSON.stringify(path))
