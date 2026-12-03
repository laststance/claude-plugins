/**
 * Builds the text the model reads in place of a refused call's result: why the write is refused and what to do instead.
 *
 * Why it exists: a bare refusal sends the agent looking for another way to write the file. This one
 * names the place follow-up work goes to and how to clean up a TODOS.md that already exists. Called by the
 * `tool.call` hook of {@link register}.
 *
 * @param pluginName - This plugin's name, so the person can tell who refused.
 * @param path - The protected path the call would have written, as the call spelled it.
 * @returns The refusal, which the model reads as the error of the call.
 * @example
 * buildRefusal('disallow-todos-md', './TODOS.md')
 * // => "disallow-todos-md: refusing to write ./TODOS.md. Follow-up work is tracked in the project's issue tracker, …"
 */
export function buildRefusal(pluginName: string, path: string): string {
  return (
    `${pluginName}: refusing to write ${path}. Follow-up work is tracked in the project's issue tracker, ` +
    'never in a TODOS.md or TODO.md file. File each item as an issue instead (on GitHub: ' +
    '`gh issue create --title "..." --body "..."`) and link the pull request to it. ' +
    "If the repository already has a TODOS.md, move its open items to issues and delete the file (`git rm`); " +
    'reading, searching, deleting and renaming it away (`mv TODOS.md old.md`, with an extension: a plain word may be a directory) are still allowed.'
  )
}
