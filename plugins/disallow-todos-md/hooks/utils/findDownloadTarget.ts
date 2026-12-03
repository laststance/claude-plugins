import {
  CURL_FLAGS_WITH_VALUE,
  CURL_REMOTE_NAME_FLAG,
  CURL_SIDE_FILE_FLAGS,
  DOWNLOAD_OUTPUT_FLAGS,
  URL_ORIGIN,
  WGET_FLAGS_WITH_VALUE,
  WGET_LOG_FILE_FLAGS,
  WGET_NO_DOWNLOAD_FLAGS,
} from '../constants'
import { baseName } from './baseName'
import { isProtectedPath } from './isProtectedPath'

/** What a download is saved as: a file the command names (`-o FILE`), or the name its URL ends in (`-O`, a plain `wget`). */
type DownloadOutput = { kind: 'file'; path: string } | { kind: 'remote-name' }

/**
 * Finds the protected file that `curl` or `wget` saves a download to, when it is given one or names one after the URL.
 *
 * Why it exists: `curl -o TODOS.md URL` writes the file without a redirection, and so do `curl -O URL/TODOS.md` and
 * a plain `wget URL/TODOS.md`, which save the download under the last part of the URL (without its query or fragment).
 * `wget -O -` and `curl` without `-O` print it instead, and `wget --spider` fetches nothing. curl pairs the n-th output
 * option (`-o FILE`, `-O`) with the n-th URL, so `curl -O notes.md-URL TODOS.md-URL` saves the first and prints the second.
 * A flag's value (`-d '-o TODOS.md'`) is data, not a flag. A refusal that comes from a URL names the file the URL
 * would be saved as, never the URL: it may carry a signature. Called by {@link findShellWrite} for every program,
 * which makes any other program than the two answer `undefined`.
 *
 * @param commandName - The program, lower case.
 * @param argumentWords - The words after the program's name, quotes already removed.
 * @returns
 * - The path of the output flag (`-o`, `--output`; `-O`, `--output-document` for wget), or of a cookie jar, header dump or log file, whose file name is protected
 * - The file name that `curl -O` or `wget` would save a URL as, when it is protected
 * - `undefined` for any other program, and when the output goes elsewhere
 * @example
 * findDownloadTarget('curl', ['-sSLo', 'TODOS.md', 'https://example.test/a']) // => "TODOS.md"
 * findDownloadTarget('wget', ['--output-document=docs/todo.md', 'https://example.test/a']) // => "docs/todo.md"
 * findDownloadTarget('curl', ['-O', 'https://example.test/TODOS.md?sig=1']) // => "TODOS.md"
 * findDownloadTarget('curl', ['-O', 'https://example.test/a.md', 'https://example.test/TODOS.md']) // => undefined
 * findDownloadTarget('wget', ['-qO-', 'https://example.test/TODOS.md']) // => undefined
 */
export function findDownloadTarget(commandName: string, argumentWords: readonly string[]): string | undefined {
  if (commandName === 'curl') return findCurlTarget(argumentWords)
  if (commandName === 'wget') return findWgetTarget(argumentWords)
  return undefined
}

/** The file name a URL ends in, without its query or fragment: what a download of it is saved as. */
function urlFileName(url: string): string {
  const path = url.replace(URL_ORIGIN, '').split(/[?#]/)[0] ?? ''
  return baseName(path)
}

/** Reads the output flag of one word: a long form (`--output FILE`, `--output=FILE`) or a short one (`-o FILE`, `-sSLo FILE`, `-oFILE`). */
function readOutputFlag(
  commandName: 'curl' | 'wget',
  word: string,
  nextWord: string | undefined,
): { isFlag: boolean; target: string | undefined; usesNextWord: boolean } {
  const outputFlag = DOWNLOAD_OUTPUT_FLAGS.get(commandName)
  if (outputFlag === undefined) return { isFlag: false, target: undefined, usesNextWord: false }

  if (word === outputFlag.longFlag) return { isFlag: true, target: nextWord, usesNextWord: true }
  if (word.startsWith(`${outputFlag.longFlag}=`)) {
    return { isFlag: true, target: word.slice(outputFlag.longFlag.length + 1), usesNextWord: false }
  }
  if (word.startsWith('--')) return { isFlag: false, target: undefined, usesNextWord: false }

  const shortFlagMatch = outputFlag.shortFlagPattern.exec(word)
  if (shortFlagMatch === null) return { isFlag: false, target: undefined, usesNextWord: false }
  const attachedValue = shortFlagMatch[1] ?? ''
  return attachedValue === ''
    ? { isFlag: true, target: nextWord, usesNextWord: true }
    : { isFlag: true, target: attachedValue, usesNextWord: false }
}

/** curl: each `-o FILE` or `-O` belongs to the URL in the same place; a URL with none is printed. */
function findCurlTarget(argumentWords: readonly string[]): string | undefined {
  const outputs: DownloadOutput[] = []
  const urls: string[] = []
  let isSavingAllUnderUrlNames = false

  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''
    const nextWord = argumentWords[index + 1]

    if (word === '--remote-name-all') {
      isSavingAllUnderUrlNames = true
    } else if (CURL_REMOTE_NAME_FLAG.test(word)) {
      outputs.push({ kind: 'remote-name' })
      // A cluster such as `-sSLo FILE` can hold both: `o` is read below
      if (!/^-[A-Za-z]*o/.test(word)) continue
    }

    const outputFlag = readOutputFlag('curl', word, nextWord)
    if (outputFlag.isFlag) {
      if (outputFlag.target !== undefined) {
        if (isProtectedPath(outputFlag.target)) return outputFlag.target
        outputs.push({ kind: 'file', path: outputFlag.target })
      }
      if (outputFlag.usesNextWord) index += 1
      continue
    }

    // A cookie jar, a header dump or a trace is a file curl writes besides the download
    if (CURL_SIDE_FILE_FLAGS.has(word)) {
      if (nextWord !== undefined && isProtectedPath(nextWord)) return nextWord
      index += 1
      continue
    }

    // What a flag takes as its value is data, whatever it looks like
    if (CURL_FLAGS_WITH_VALUE.has(word)) {
      if (word === '--url' && nextWord !== undefined) urls.push(nextWord)
      index += 1
      continue
    }

    if (!word.startsWith('-') && word !== '') urls.push(word)
  }

  // The first URL takes the first output option, the second URL the second one
  for (let urlIndex = 0; urlIndex < urls.length; urlIndex += 1) {
    const output = outputs[urlIndex]
    const isSavedUnderUrlName = isSavingAllUnderUrlNames || output?.kind === 'remote-name'
    const url = urls[urlIndex] ?? ''
    if (isSavedUnderUrlName && isProtectedPath(urlFileName(url))) return urlFileName(url)
  }

  return undefined
}

/** wget: `-O FILE` saves everything to one file; with none, each URL is saved under the name it ends in. */
function findWgetTarget(argumentWords: readonly string[]): string | undefined {
  const urls: string[] = []
  let hasOutputFlag = false

  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''
    const nextWord = argumentWords[index + 1]

    // `--spider` fetches nothing to save
    if (WGET_NO_DOWNLOAD_FLAGS.has(word)) return undefined

    const outputFlag = readOutputFlag('wget', word, nextWord)
    if (outputFlag.isFlag) {
      hasOutputFlag = true
      if (outputFlag.target !== undefined && isProtectedPath(outputFlag.target)) return outputFlag.target
      if (outputFlag.usesNextWord) index += 1
      continue
    }

    // A log file is written besides the download
    if (WGET_LOG_FILE_FLAGS.has(word)) {
      if (nextWord !== undefined && isProtectedPath(nextWord)) return nextWord
      index += 1
      continue
    }

    if (WGET_FLAGS_WITH_VALUE.has(word)) {
      index += 1
      continue
    }

    if (!word.startsWith('-') && word !== '') urls.push(word)
  }

  if (hasOutputFlag) return undefined
  const savedUrl = urls.find(url => isProtectedPath(urlFileName(url)))
  return savedUrl === undefined ? undefined : urlFileName(savedUrl)
}
