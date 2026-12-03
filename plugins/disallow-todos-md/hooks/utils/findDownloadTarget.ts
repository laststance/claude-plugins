import { CURL_REMOTE_NAME_FLAG, DOWNLOAD_OUTPUT_FLAGS, URL_OPERAND, URL_ORIGIN } from '../constants'
import { baseName } from './baseName'
import { isProtectedPath } from './isProtectedPath'

/**
 * Finds the protected file that `curl` or `wget` saves a download to, when it is given one or names one after the URL.
 *
 * Why it exists: `curl -o TODOS.md URL` writes the file without a redirection, and so do `curl -O URL/TODOS.md` and
 * a plain `wget URL/TODOS.md`, which save the download under the last part of the URL (without its query or fragment).
 * `wget -O -` and `curl` without `-O` print it instead. Called by {@link findShellWrite} for every program, which
 * makes any other program than the two answer `undefined`.
 *
 * @param commandName - The program, lower case.
 * @param argumentWords - The words after the program's name, quotes already removed.
 * @returns
 * - The path of the output flag (`-o`, `--output`; `-O`, `--output-document` for wget) whose file name is protected
 * - The URL that `curl -O` or `wget` would save under a protected name
 * - `undefined` for any other program, and when the output goes elsewhere
 * @example
 * findDownloadTarget('curl', ['-sSLo', 'TODOS.md', 'https://example.test/a']) // => "TODOS.md"
 * findDownloadTarget('wget', ['--output-document=docs/todo.md', 'https://example.test/a']) // => "docs/todo.md"
 * findDownloadTarget('curl', ['-O', 'https://example.test/TODOS.md?raw=1']) // => "https://example.test/TODOS.md?raw=1"
 * findDownloadTarget('wget', ['-qO-', 'https://example.test/TODOS.md']) // => undefined
 */
export function findDownloadTarget(commandName: string, argumentWords: readonly string[]): string | undefined {
  const outputFlag = DOWNLOAD_OUTPUT_FLAGS.get(commandName)
  if (outputFlag === undefined) return undefined

  let hasOutputFlag = false
  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''
    let target: string | undefined

    if (word === outputFlag.longFlag) {
      // `--output FILE`
      hasOutputFlag = true
      target = argumentWords[index + 1]
    } else if (word.startsWith(`${outputFlag.longFlag}=`)) {
      // `--output=FILE`
      hasOutputFlag = true
      target = word.slice(outputFlag.longFlag.length + 1)
    } else if (!word.startsWith('--')) {
      // `-o FILE`, `-sSLo FILE` (the flag ends the cluster) and `-oFILE` (the value is attached)
      const shortFlagMatch = outputFlag.shortFlagPattern.exec(word)
      if (shortFlagMatch !== null) {
        hasOutputFlag = true
        const attachedValue = shortFlagMatch[1] ?? ''
        target = attachedValue === '' ? argumentWords[index + 1] : attachedValue
      }
    }

    if (target !== undefined && isProtectedPath(target)) return target
  }

  // `curl -O` and `wget` with no output file save the download under the name its URL ends in
  const savesUnderUrlName =
    commandName === 'curl' ? argumentWords.some(word => CURL_REMOTE_NAME_FLAG.test(word)) : !hasOutputFlag
  if (!savesUnderUrlName) return undefined

  return argumentWords.find(word => URL_OPERAND.test(word) && isProtectedPath(urlFileName(word)))
}

/** What follows the host of a URL up to its query or fragment: the path of the file it names. */
function urlFileName(url: string): string {
  const path = url.replace(URL_ORIGIN, '').split(/[?#]/)[0] ?? ''
  return baseName(path)
}
