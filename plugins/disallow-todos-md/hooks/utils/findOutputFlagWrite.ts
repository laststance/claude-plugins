import { OUTPUT_FLAG_WRITERS } from '../constants'
import { isProtectedPath } from './isProtectedPath'

/**
 * Finds the protected file that a program writes through its output flag: `sort -o FILE`, `shuf --output=FILE`.
 *
 * Why it exists: `sort -o TODOS.md TODOS.md` sorts the list in place, with no redirection for the shell rules
 * to see. Called by {@link findShellWrite} for every program, which makes any program that is not in
 * {@link OUTPUT_FLAG_WRITERS} answer `undefined`.
 *
 * @param commandName - The program, lower case.
 * @param argumentWords - The words after the program's name, quotes already removed.
 * @returns
 * - The path, as it was spelled, that the output flag names, when its file name is protected
 * - `undefined` for any other program, and when the output file has another name
 * @example
 * findOutputFlagWrite('sort', ['-u', '-o', 'TODOS.md', 'TODOS.md']) // => "TODOS.md"
 * findOutputFlagWrite('sort', ['--output=docs/todo.md', 'in.txt']) // => "docs/todo.md"
 * findOutputFlagWrite('sort', ['TODOS.md']) // => undefined
 */
export function findOutputFlagWrite(commandName: string, argumentWords: readonly string[]): string | undefined {
  const outputFlag = OUTPUT_FLAG_WRITERS.get(commandName)
  if (outputFlag === undefined) return undefined

  const shortFlagPattern = new RegExp(`^-[A-Za-z]*?[${outputFlag.shortFlags}]([\\s\\S]*)$`)

  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''
    let target: string | undefined

    if (word === outputFlag.longFlag) {
      target = argumentWords[index + 1]
    } else if (word.startsWith(`${outputFlag.longFlag}=`)) {
      target = word.slice(outputFlag.longFlag.length + 1)
    } else if (!word.startsWith('--')) {
      // `-o FILE`, `-uo FILE` (the flag ends the cluster) and `-oFILE` (the value is attached)
      const match = shortFlagPattern.exec(word)
      if (match !== null) target = (match[1] ?? '') === '' ? argumentWords[index + 1] : match[1]
    }

    if (target !== undefined && isProtectedPath(target)) return target
  }

  return undefined
}
