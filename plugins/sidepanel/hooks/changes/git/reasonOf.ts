/**
 * Gives the words for something that failed, for `Could not read the changes:` and the toasts.
 *
 * @param error - What was thrown.
 * @returns Its message. Claude Code puts the plugin and its own call before it, which say nothing to a person, and for a file
 * its whole path, which would fill a toast before the reason comes.
 * @example
 * reasonOf(new Error('sidepanel: $.process.run(git) failed to start: ENOENT: Executable not found in $PATH: "git"'))
 * // => 'git failed to start: ENOENT: Executable not found in $PATH: "git"'
 * reasonOf(new Error('sidepanel: $.fs.read: /repo/a.js refused: the file is over the 4194304-byte limit'))
 * // => 'the file is over the 4194304-byte limit'
 */
export function reasonOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^sidepanel: \$\.fs\..*? (?:failed|refused): /s, '').replace(/^sidepanel: \$\.[\w.]+\((.*?)\) /s, '$1 ')
}
