import { DOWNLOAD_OUTPUT_FLAGS } from '../constants'
import { isProtectedPath } from './isProtectedPath'

/**
 * Finds the protected file that `curl` or `wget` saves a download to, when it is given one.
 *
 * Why it exists: `curl -o TODOS.md URL` writes the file without a redirection. Called by {@link findShellWrite}
 * for every program, which makes any other program than the two answer `undefined`.
 *
 * @param commandName - The program, lower case.
 * @param argumentWords - The words after the program's name, quotes already removed.
 * @returns
 * - The path of the output flag (`-o`, `--output`; `-O`, `--output-document` for wget) whose file name is protected
 * - `undefined` for any other program, and when the output goes elsewhere
 * @example
 * findDownloadTarget('curl', ['-sSLo', 'TODOS.md', 'https://example.test/a']) // => "TODOS.md"
 * findDownloadTarget('wget', ['--output-document=docs/todo.md', 'https://example.test/a']) // => "docs/todo.md"
 * findDownloadTarget('curl', ['-o', 'a.md', 'https://example.test/TODOS.md']) // => undefined
 */
export function findDownloadTarget(commandName: string, argumentWords: readonly string[]): string | undefined {
  const outputFlag = DOWNLOAD_OUTPUT_FLAGS.get(commandName)
  if (outputFlag === undefined) return undefined

  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''
    let target: string | undefined

    if (word === outputFlag.longFlag) {
      // `--output FILE`
      target = argumentWords[index + 1]
    } else if (word.startsWith(`${outputFlag.longFlag}=`)) {
      // `--output=FILE`
      target = word.slice(outputFlag.longFlag.length + 1)
    } else if (!word.startsWith('--')) {
      // `-o FILE`, `-sSLo FILE` (the flag ends the cluster) and `-oFILE` (the value is attached)
      const shortFlagMatch = outputFlag.shortFlagPattern.exec(word)
      if (shortFlagMatch !== null) {
        const attachedValue = shortFlagMatch[1] ?? ''
        target = attachedValue === '' ? argumentWords[index + 1] : attachedValue
      }
    }

    if (target !== undefined && isProtectedPath(target)) return target
  }

  return undefined
}
