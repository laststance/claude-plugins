/** What Git writes inside quotes in the head of a patch, which also turns the name's quotes on. */
const QUOTED = /["\\\u0000-\u001f\u007f]/g

/** Git's short forms; any other control character is written as three octal digits. */
const SHORT_FORMS: Record<string, string> = {
  '"': '\\"',
  '\\': '\\\\',
  '\u0007': '\\a',
  '\b': '\\b',
  '\t': '\\t',
  '\n': '\\n',
  '\v': '\\v',
  '\f': '\\f',
  '\r': '\\r',
}

/**
 * Gives the first line of a file's patch. Names come from Git's list; this line only says which patch is whose.
 *
 * @param oldPath - The name before a rename; the same as `path` otherwise.
 * @param path - The name now.
 * @returns The line as Git writes it with `core.quotePath=false`.
 * @example
 * patchHead('a b.ts', 'a b.ts') // => 'diff --git a/a b.ts b/a b.ts'
 */
export function patchHead(oldPath: string, path: string): string {
  return `diff --git ${quoteName(`a/${oldPath}`)} ${quoteName(`b/${path}`)}`
}

/** Writes a name as Git does in the head of a patch. */
function quoteName(name: string): string {
  const written = name.replace(QUOTED, character => SHORT_FORMS[character] ?? `\\${character.charCodeAt(0).toString(8).padStart(3, '0')}`)
  return written === name ? name : `"${written}"`
}
