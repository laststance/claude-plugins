/**
 * Escapes the characters of a text that mean something in a regular expression, so that the text matches only itself.
 *
 * Called by {@link findScriptWrite} to put a variable's name, which may hold `$`, into a pattern.
 *
 * @param text - Any text.
 * @returns The text with a backslash in front of each character a pattern reads as syntax.
 * @example
 * escapeRegExp('$path') // => "\\$path"
 * escapeRegExp('todos.md') // => "todos\\.md"
 */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
