import type { ThemeKey } from 'claude-code'

/** Extensions whose first two letters would name another language, or none. */
const LETTERS: Record<string, string> = { json: 'JN', jsonc: 'JN', markdown: 'MD', htm: 'HT' }

/** The colour of a tag; the recording's icons have about these. */
const COLOURS: Record<string, ThemeKey> = { TS: 'suggestion', JS: 'warning', RS: 'claude', HT: 'claude', CS: 'suggestion', PY: 'warning', GO: 'suggestion', JN: 'warning' }

/** What stands before a file's name. */
export type FileTag = { letters: string; color: ThemeKey }

/**
 * Gives the two coloured letters that stand where the Codex app has an icon for the type of a file.
 *
 * @param path - The file.
 * @returns Two cells: the first letters of the extension, or of the name when it has none; `··` when they are no letters.
 * @example
 * fileTag('app/SettingsPage.tsx') // => { letters: 'TS', color: 'suggestion' }
 */
export function fileTag(path: string): FileTag {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  const extension = name.slice(name.lastIndexOf('.') + 1)
  const word = LETTERS[extension] ?? extension.slice(0, 2).toUpperCase()
  const letters = /^[A-Z0-9]{1,2}$/.test(word) ? word.padEnd(2) : '··'
  return { letters, color: COLOURS[letters] ?? 'inactive' }
}
