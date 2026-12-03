import { isProtectedPath } from './isProtectedPath'

/** The `w` command of a sed script, or the `w` flag of an `s` command: `w FILE` after the start of a command or after a delimiter. */
const SED_WRITE_COMMAND = /(?:^|[\s;{}!/0-9])[wW][ \t]+([^\s;}]+)/g

/**
 * Finds the protected file that a sed script writes with its `w` command: `sed -n 'w TODOS.md'`, `sed 's/a/b/w TODOS.md'`.
 *
 * Why it exists: sed writes to a file with no redirection and without `-i`. Called by {@link findShellWrite} for `sed`.
 * The script is the word after `-e` or `--expression`, or the first operand when no script flag is given.
 *
 * @param argumentWords - The words after `sed`, quotes already removed.
 * @returns
 * - The path, as the script spelled it, that a `w` command writes, when its file name is protected
 * - `undefined` when no script of the command writes such a file
 * @example
 * findSedWrite(['-n', 'w TODOS.md', 'in.txt']) // => "TODOS.md"
 * findSedWrite(['-e', 's/a/b/w docs/todo.md', 'in.txt']) // => "docs/todo.md"
 * findSedWrite(['-n', 'p', 'TODOS.md']) // => undefined
 */
export function findSedWrite(argumentWords: readonly string[]): string | undefined {
  const scripts: string[] = []
  let hasScriptFlag = false

  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''
    if (word === '-e' || word === '--expression') {
      hasScriptFlag = true
      const script = argumentWords[index + 1]
      if (script !== undefined) scripts.push(script)
      index += 1
    } else if (word.startsWith('--expression=')) {
      hasScriptFlag = true
      scripts.push(word.slice('--expression='.length))
    } else if (word === '-f' || word === '--file') {
      hasScriptFlag = true
      index += 1
    }
  }

  // With no script flag, the first operand is the script
  if (!hasScriptFlag) {
    const firstOperand = argumentWords.find(word => !word.startsWith('-'))
    if (firstOperand !== undefined) scripts.push(firstOperand)
  }

  for (const script of scripts) {
    for (const match of script.matchAll(SED_WRITE_COMMAND)) {
      const path = match[1] ?? ''
      if (isProtectedPath(path)) return path
    }
  }

  return undefined
}
