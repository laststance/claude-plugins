import { SHELL_FLAGS_WITH_VALUE } from '../constants'
import { isFlagClusterWith } from './isFlagClusterWith'

/** What a shell is told to run: a command line given with `-c`, a script file, or the commands that arrive on its standard input. */
export type ShellInvocation =
  | { kind: 'command'; commandLine: string; positionalWords: string[] }
  | { kind: 'script-file' }
  | { kind: 'stdin' }

/**
 * Reads the words after a shell's name into what it runs: `bash -c 'line' _ arg`, `bash script.sh`, or `bash` alone.
 *
 * Why it exists: only the first `-c` of a shell is its command string; whatever follows a script file, or the command
 * string, is an argument for that script (`bash script.sh -c 'echo > TODO.md'` runs `script.sh`). Called by
 * {@link findShellWrite} for each program in {@link SHELL_INTERPRETERS}. The words are read once, left to right.
 *
 * @param programName - The shell, lower case. `su` takes its flags after the user's name too.
 * @param argumentWords - The words after the shell's name, quotes already removed.
 * @returns
 * - `command` with the line after `-c` and the words after it (`$0`, `$1`, …)
 * - `script-file` when the first operand is a file the shell runs
 * - `stdin` when the shell is given neither (or `-s`): it reads its commands from standard input
 * @example
 * readShellInvocation('bash', ['-lc', 'echo x > TODOS.md', '_', 'a']) // => { kind: 'command', commandLine: 'echo x > TODOS.md', positionalWords: ['_', 'a'] }
 * readShellInvocation('bash', ['script.sh', '-c', 'x']) // => { kind: 'script-file' }
 * readShellInvocation('bash', ['-x']) // => { kind: 'stdin' }
 */
export function readShellInvocation(programName: string, argumentWords: readonly string[]): ShellInvocation {
  const isReadingFromStdin = argumentWords.includes('-s')

  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''

    // `-o pipefail`, `--rcfile FILE`: the next word is the flag's value
    if (SHELL_FLAGS_WITH_VALUE.has(word)) {
      index += 1
      continue
    }

    if (isFlagClusterWith(word, 'c')) {
      const commandLine = argumentWords[index + 1]
      if (commandLine !== undefined) return { kind: 'command', commandLine, positionalWords: argumentWords.slice(index + 2) }
      continue
    }

    // The first operand ends the flags of a shell, except for `su`, which takes the user's name before its flags
    const isOperand = !word.startsWith('-') && !word.startsWith('+')
    if (isOperand && programName !== 'su') return isReadingFromStdin ? { kind: 'stdin' } : { kind: 'script-file' }
  }

  return { kind: 'stdin' }
}
