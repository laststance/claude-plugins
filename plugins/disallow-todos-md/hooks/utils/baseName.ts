/**
 * Returns the last component of a path, split on both `/` and `\` so that a Windows path reads the same on any platform.
 *
 * Called by {@link isProtectedPath} to compare names and by {@link commandNameOf} to drop a program's directory.
 *
 * @param path - A path as a tool input or a command spelled it, quotes already removed.
 * @returns
 * - The text after the last separator
 * - An empty string when the path ends in a separator (it names a directory)
 * @example
 * baseName('docs/TODOS.md') // => "TODOS.md"
 * baseName('C:\\repo\\todo.md') // => "todo.md"
 * baseName('docs/') // => ""
 */
export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? ''
}
