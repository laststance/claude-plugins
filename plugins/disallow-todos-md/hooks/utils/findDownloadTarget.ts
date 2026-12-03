import {
  CURL_FLAGS_WITH_VALUE,
  CURL_REMOTE_NAME_LONG_FLAGS,
  CURL_SIDE_FILE_FLAGS,
  DOWNLOAD_OUTPUT_FLAGS,
  URL_ORIGIN,
  WGET_FLAGS_WITH_VALUE,
  WGET_LOG_FILE_FLAGS,
  WGET_NO_DOWNLOAD_FLAGS,
} from '../constants'
import { baseName } from './baseName'
import { isFlagClusterWith } from './isFlagClusterWith'
import { isProtectedPath } from './isProtectedPath'

/** What a download is saved as: a file the command names (`-o FILE`), or the name its URL ends in (`-O`, a plain `wget`). */
type DownloadOutput = { kind: 'file'; path: string } | { kind: 'remote-name' }

/** One flag of a download command that takes a value, as one word read it. */
type FlagValue = { isFlag: boolean; value: string | undefined; usesNextWord: boolean }

/**
 * Finds the protected file that `curl` or `wget` saves a download to, when it is given one or names one after the URL.
 *
 * Why it exists: `curl -o TODOS.md URL` writes the file without a redirection, and so do `curl -O URL/TODOS.md` and
 * a plain `wget URL/TODOS.md`, which save the download under the last part of the URL (without its query or fragment).
 * `wget -O -` and `curl` without `-O` print it instead, and `wget --spider` saves no body. curl pairs the n-th output
 * option (`-o FILE`, `-O`) with the n-th URL, so `curl -O notes.md-URL TODOS.md-URL` saves the first and prints the second;
 * `--remote-name-all` only gives the URLs that have no output option of their own a saved name. The files curl and wget
 * write besides the download (a cookie jar, a header dump, a log) are read whatever the rest of the command does. A
 * flag's value (`-d '-o TODOS.md'`) is data, not a flag. A refusal that comes from a URL names the file the URL would be
 * saved as, never the URL: it may carry a signature. Called by {@link findShellWrite} for every program, which makes any
 * other program than the two answer `undefined`.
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
 * findDownloadTarget('curl', ['-Dtodo.md', 'https://example.test/a']) // => "todo.md"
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

/** Reads one word as a flag that takes a value: a long form (`--output FILE`, `--output=FILE`) or a short one (`-o FILE`, `-sSLo FILE`, `-oFILE`). */
function readOutputFlag(commandName: 'curl' | 'wget', word: string, nextWord: string | undefined): FlagValue {
  const notAFlag: FlagValue = { isFlag: false, value: undefined, usesNextWord: false }
  const outputFlag = DOWNLOAD_OUTPUT_FLAGS.get(commandName)
  if (outputFlag === undefined) return notAFlag

  if (word === outputFlag.longFlag) return { isFlag: true, value: nextWord, usesNextWord: true }
  if (word.startsWith(`${outputFlag.longFlag}=`)) {
    return { isFlag: true, value: word.slice(outputFlag.longFlag.length + 1), usesNextWord: false }
  }
  if (word.startsWith('--')) return notAFlag

  const shortFlagMatch = outputFlag.shortFlagPattern.exec(word)
  if (shortFlagMatch === null) return notAFlag
  const attachedValue = shortFlagMatch[1] ?? ''
  return attachedValue === ''
    ? { isFlag: true, value: nextWord, usesNextWord: true }
    : { isFlag: true, value: attachedValue, usesNextWord: false }
}

/** Reads one word as a flag of a side file: `-c FILE`, `-cFILE`, `--cookie-jar FILE`, `--cookie-jar=FILE`. */
function readSideFileFlag(
  flags: { shortFlags: string; longFlags: readonly string[] },
  word: string,
  nextWord: string | undefined,
): FlagValue {
  for (const longFlag of flags.longFlags) {
    if (word === longFlag) return { isFlag: true, value: nextWord, usesNextWord: true }
    if (word.startsWith(`${longFlag}=`)) return { isFlag: true, value: word.slice(longFlag.length + 1), usesNextWord: false }
  }

  const isShortFlag = word.length >= 2 && word.charAt(0) === '-' && word.charAt(1) !== '-'
  if (isShortFlag && flags.shortFlags.includes(word.charAt(1))) {
    // `-c FILE` takes the next word; `-cFILE` has its value attached
    return word.length === 2
      ? { isFlag: true, value: nextWord, usesNextWord: true }
      : { isFlag: true, value: word.slice(2), usesNextWord: false }
  }

  return { isFlag: false, value: undefined, usesNextWord: false }
}

/** curl: each `-o FILE` or `-O` belongs to the URL in the same place; a URL with none is printed. */
function findCurlTarget(argumentWords: readonly string[]): string | undefined {
  const outputs: DownloadOutput[] = []
  const urls: string[] = []
  let isSavingAllUnderUrlNames = false

  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''
    const nextWord = argumentWords[index + 1]

    if (word === '--remote-name-all') isSavingAllUnderUrlNames = true
    if (CURL_REMOTE_NAME_LONG_FLAGS.has(word) || isFlagClusterWith(word, 'O')) {
      if (word !== '--remote-name-all') outputs.push({ kind: 'remote-name' })
      // A cluster such as `-sSLo FILE` can hold both: `o` is read below
      if (!isFlagClusterWith(word, 'o')) continue
    }

    // A cookie jar, a header dump or a trace is a file curl writes besides the download. Read first: `-Dtodo.md`
    // holds an `o` that is part of the name, not the output flag.
    const sideFile = readSideFileFlag(CURL_SIDE_FILE_FLAGS, word, nextWord)
    if (sideFile.isFlag) {
      if (sideFile.value !== undefined && isProtectedPath(sideFile.value)) return sideFile.value
      if (sideFile.usesNextWord) index += 1
      continue
    }

    const outputFlag = readOutputFlag('curl', word, nextWord)
    if (outputFlag.isFlag) {
      if (outputFlag.value !== undefined) {
        if (isProtectedPath(outputFlag.value)) return outputFlag.value
        outputs.push({ kind: 'file', path: outputFlag.value })
      }
      if (outputFlag.usesNextWord) index += 1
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

  // The first URL takes the first output option, the second URL the second one; `--remote-name-all` names the ones left over
  for (let urlIndex = 0; urlIndex < urls.length; urlIndex += 1) {
    const output = outputs[urlIndex]
    const isSavedUnderUrlName = output === undefined ? isSavingAllUnderUrlNames : output.kind === 'remote-name'
    const url = urls[urlIndex] ?? ''
    if (isSavedUnderUrlName && isProtectedPath(urlFileName(url))) return urlFileName(url)
  }

  return undefined
}

/** wget: `-O FILE` saves everything to one file; with none, each URL is saved under the name it ends in. */
function findWgetTarget(argumentWords: readonly string[]): string | undefined {
  const urls: string[] = []
  let hasOutputFlag = false
  let isSpider = false

  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''
    const nextWord = argumentWords[index + 1]

    // `--spider` saves no body; the log and an output file named with `-O` are still written
    if (WGET_NO_DOWNLOAD_FLAGS.has(word)) {
      isSpider = true
      continue
    }

    // A log file is written besides the download. Read first: `-oTODOS.md` holds an `O` that is part of the name.
    const logFile = readSideFileFlag(WGET_LOG_FILE_FLAGS, word, nextWord)
    if (logFile.isFlag) {
      if (logFile.value !== undefined && isProtectedPath(logFile.value)) return logFile.value
      if (logFile.usesNextWord) index += 1
      continue
    }

    const outputFlag = readOutputFlag('wget', word, nextWord)
    if (outputFlag.isFlag) {
      hasOutputFlag = true
      if (outputFlag.value !== undefined && isProtectedPath(outputFlag.value)) return outputFlag.value
      if (outputFlag.usesNextWord) index += 1
      continue
    }

    if (WGET_FLAGS_WITH_VALUE.has(word)) {
      index += 1
      continue
    }

    if (!word.startsWith('-') && word !== '') urls.push(word)
  }

  if (hasOutputFlag || isSpider) return undefined
  const savedUrl = urls.find(url => isProtectedPath(urlFileName(url)))
  return savedUrl === undefined ? undefined : urlFileName(savedUrl)
}
