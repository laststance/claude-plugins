import {
  CODE_FLAG_CLUSTER,
  INLINE_CODE_FLAG_PREFIX,
  IN_PLACE_FLAGS_WITH_VALUE,
  FLAGS_WITH_LIBRARY_FILE,
  LONG_CODE_FLAGS,
  SCRIPT_FILE_NAME,
} from '../constants'
import { inputTextsOf } from './inputTextsOf'
import { operandsOf } from './operandsOf'
import type { SimpleCommand } from './parseCommands'

/** An awk program: its program text is its first operand, not a flag's value. */
const AWK_PROGRAM = /^[gmn]?awk$/

/**
 * Picks the program text out of the words of an interpreter's command: what it runs, not the arguments it is given.
 *
 * Why it exists: `python3 -c 'print(sys.argv[1])' "open('TODOS.md', 'w')"` runs a program that prints its argument; the
 * example in the argument is data. The code is the word after `-c`, `-e`, `-E`, `-r`, `-p` (or a cluster that ends in
 * one: `-pe`, `-lne`), the code written right after its flag (`-e'code'`, `--eval=code`), awk's first operand, and, when
 * the interpreter is given no program and no script file (or `-`, or `/dev/stdin`), what arrives on its standard input: a heredoc or a
 * here-string. Called by {@link findShellWrite} for each interpreter in {@link SCRIPT_INTERPRETERS}.
 *
 * @param programName - The interpreter, lower case.
 * @param argumentWords - The words after the interpreter's name, quotes already removed.
 * @param command - The command the interpreter is in, for the heredoc and here-string on its standard input.
 * @returns The program texts the interpreter runs, in the order they are written.
 * @example
 * codeTextsOf('python3', ['-c', 'open("TODOS.md", "w")'], command) // => ['open("TODOS.md", "w")']
 * codeTextsOf('python3', ['-c', 'print(1)', 'open("TODOS.md", "w")'], command) // => ['print(1)']
 * codeTextsOf('node', ['-econsole.log(1)'], command) // => ['console.log(1)']
 * codeTextsOf('python3', ['-', 'release'], commandWithHeredoc) // => [the heredoc's text]
 */
export function codeTextsOf(programName: string, argumentWords: readonly string[], command: SimpleCommand): string[] {
  const codeTexts: string[] = []
  let hasProgram = false

  for (let index = 0; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''

    // A script file ends the interpreter's flags: what follows it is for the script (`python3 tool.py -c 'x'`)
    if (!word.startsWith('-') && SCRIPT_FILE_NAME.test(word) && !FLAGS_WITH_LIBRARY_FILE.has(argumentWords[index - 1] ?? '')) break
    if (!word.startsWith('-') || word === '-') continue

    // `-c CODE`, `-pe CODE`, `--eval CODE`: the next word is the code
    if (CODE_FLAG_CLUSTER.test(word) || LONG_CODE_FLAGS.has(word)) {
      hasProgram = true
      const nextWord = argumentWords[index + 1]
      if (nextWord !== undefined) codeTexts.push(nextWord)
      continue
    }

    // `-e'code'`, `--eval=code`: the code is written right after the flag
    const attachedCode = word.replace(INLINE_CODE_FLAG_PREFIX, '')
    if (attachedCode !== word && attachedCode !== '') {
      hasProgram = true
      codeTexts.push(attachedCode)
    }
  }

  // awk's program is its first operand, unless `-f` gives a program file
  if (AWK_PROGRAM.test(programName) && !argumentWords.includes('-f')) {
    const programText = operandsOf(argumentWords, IN_PLACE_FLAGS_WITH_VALUE.get('awk'))[0]
    if (programText !== undefined) {
      hasProgram = true
      codeTexts.push(programText)
    }
  }

  // `deno eval CODE`
  if (programName === 'deno' && argumentWords[0] === 'eval' && argumentWords[1] !== undefined) {
    hasProgram = true
    codeTexts.push(argumentWords[1])
  }

  // With no program of its own and no script file (or a lone `-`), the interpreter reads its program from standard input
  const firstOperand = argumentWords.find(word => word === '-' || !word.startsWith('-'))
  const isStdinOperand = firstOperand === '-' || firstOperand === '/dev/stdin'
  const readsProgramFromStdin = !hasProgram && (firstOperand === undefined || isStdinOperand)
  if (readsProgramFromStdin) {
    for (const text of inputTextsOf(command)) codeTexts.push(text)
  }

  return codeTexts
}
