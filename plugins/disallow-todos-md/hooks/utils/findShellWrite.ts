import {
  COPY_COMMANDS,
  MAX_SCANNED_CHARS,
  MAX_SHELL_DEPTH,
  OPERAND_WRITERS,
  POWERSHELL_COMMAND_FLAG,
  POWERSHELL_COPY_COMMANDS,
  POWERSHELL_INTERPRETERS,
  SCRIPT_INTERPRETERS,
  SHELL_COMMAND_FLAG,
  SHELL_INTERPRETERS,
  WRITING_OPERATORS,
} from '../constants'
import type { ShellDialect } from '../constants'
import { commandIndexOf } from './commandIndexOf'
import { commandNameOf } from './commandNameOf'
import { expandVariables } from './expandVariables'
import { findCopyDestination } from './findCopyDestination'
import { findDownloadTarget } from './findDownloadTarget'
import { findGitWrite } from './findGitWrite'
import { findPowershellTarget } from './findPowershellTarget'
import { findScriptWrite } from './findScriptWrite'
import { hasInPlaceFlag } from './hasInPlaceFlag'
import { inputTextsOf } from './inputTextsOf'
import { isProtectedPath } from './isProtectedPath'
import { operandsOf } from './operandsOf'
import { parseCommands } from './parseCommands'
import type { SimpleCommand } from './parseCommands'
import { takeAssignments } from './takeAssignments'

/**
 * Finds a protected file that a shell command line would create or change.
 *
 * Why it exists: the file tools are not the only way to write TODOS.md; `cat >> TODOS.md <<EOF`,
 * `tee -a TODOS.md`, `sed -i … TODOS.md` or `python3 -c "open('TODOS.md', 'a')…"` do it too. Called by
 * {@link findTodosWrite} for the `command` of a Bash or PowerShell call, and by itself for the line a
 * shell is given with `-c`, `eval` or a heredoc.
 *
 * It refuses what writes the file: a redirection onto it (`>`, `>>`, `>|`, `&>`, `2>`, `<>`; a heredoc
 * or here-string comes with one), `tee`, `sponge`, `touch`, `truncate`, a `cp`/`mv`/`ln`/`install`/`git mv`
 * that leaves a file under the name, `dd of=`, `curl -o`, `wget -O`, an in-place `sed`/`perl`/`ruby`/`awk`,
 * an interpreter's script that opens it for writing, the PowerShell cmdlets that write a file, and any of
 * these inside `sh -c`, `eval`, `$( )`, `sudo`, `env`, `xargs` and the like. It lets through what only
 * reads, searches, deletes or moves the file away: `cat`, `grep`, `rm`, `git rm`, `git mv TODOS.md BACKLOG.md`.
 *
 * @param source - The command line.
 * @param dialect - The shell it is written for.
 * @param depth - How many shells deep this line is; the caller leaves it out.
 * @returns
 * - The path, as the command spelled it, whose file name is protected and which the command writes
 * - `undefined` when the command writes no such file, is too long, or is nested more than {@link MAX_SHELL_DEPTH} shells deep
 * @example
 * findShellWrite('echo "- [ ] x" >> ./TODOS.md', 'posix') // => "./TODOS.md"
 * findShellWrite("sudo bash -c 'tee -a docs/todo.md'", 'posix') // => "docs/todo.md"
 * findShellWrite('git rm TODOS.md && git commit -m "Move TODOS.md to issues"', 'posix') // => undefined
 */
export function findShellWrite(source: string, dialect: ShellDialect, depth = 0): string | undefined {
  // A command nested too deep, or too long to be something a person wrote, is passed on unread
  if (depth >= MAX_SHELL_DEPTH || source.length > MAX_SCANNED_CHARS) return undefined

  const knownVariables = new Map<string, string>()
  for (const command of parseCommands(source, dialect)) {
    const written = findCommandWrite(command, dialect, knownVariables, depth)
    if (written !== undefined) return written
  }

  // PowerShell reaches .NET (`[IO.File]::WriteAllText('TODOS.md', …)`), which is script text like any other.
  // Its redirections were read with the commands above, so a `>` inside a quoted string is not looked at again.
  return dialect === 'powershell' ? findScriptWrite(source, false) : undefined
}

/** Reads one simple command: its redirections first, which write wherever they are, then the program. */
function findCommandWrite(
  command: SimpleCommand,
  dialect: ShellDialect,
  knownVariables: Map<string, string>,
  depth: number,
): string | undefined {
  const wordsAfterAssignments = takeAssignments(command.words, knownVariables, dialect)

  // `> file`, `>> file`, `2> file`, `&> file`: the file is opened for writing whatever the command is
  for (const redirect of command.redirects) {
    const target = expandVariables(redirect.target, knownVariables, dialect)
    if (WRITING_OPERATORS.has(redirect.operator) && isProtectedPath(target)) return target
  }

  const words = wordsAfterAssignments.map(word => expandVariables(word, knownVariables, dialect))
  const programIndex = commandIndexOf(words)
  if (programIndex === -1) return undefined

  const programName = commandNameOf(words[programIndex] ?? '')
  return findProgramWrite(programName, words.slice(programIndex + 1), command, dialect, depth)
}

/** Reads what a program does with the words it is given: which files it writes, or which code it runs. */
function findProgramWrite(
  programName: string,
  argumentWords: readonly string[],
  command: SimpleCommand,
  dialect: ShellDialect,
  depth: number,
): string | undefined {
  // `tee`, `touch`, `truncate`, `sponge`: every file operand is written
  const flagsWithValue = OPERAND_WRITERS.get(programName)
  if (flagsWithValue !== undefined) return operandsOf(argumentWords, flagsWithValue).find(isProtectedPath)

  // `cp`, `mv`, `ln`, `install` (and PowerShell's `Copy-Item`, `Move-Item`, `Rename-Item`): the name the file ends up with decides
  const isCopyCommand =
    COPY_COMMANDS.has(programName) || (dialect === 'powershell' && POWERSHELL_COPY_COMMANDS.has(programName))
  if (isCopyCommand) return findCopyDestination(programName, argumentWords)

  if (programName === 'git') return findGitWrite(argumentWords)

  // `dd of=FILE`
  if (programName === 'dd') {
    return argumentWords.map(word => (word.startsWith('of=') ? word.slice('of='.length) : '')).find(isProtectedPath)
  }

  const downloadTarget = findDownloadTarget(programName, argumentWords)
  if (downloadTarget !== undefined) return downloadTarget

  // The cmdlets are PowerShell's: `sc` and `ac` are other programs in a POSIX shell
  if (dialect === 'powershell') {
    const powershellTarget = findPowershellTarget(programName, argumentWords)
    if (powershellTarget !== undefined) return powershellTarget
  }

  // `sed -i`, `perl -pi`, `ruby -i`, `awk -i inplace` rewrite their file operands
  if (hasInPlaceFlag(programName, argumentWords)) {
    const rewrittenPath = operandsOf(argumentWords).find(isProtectedPath)
    if (rewrittenPath !== undefined) return rewrittenPath
  }

  // `eval` runs its words as a command line
  if (programName === 'eval') return findShellWrite(argumentWords.join(' '), dialect, depth + 1)

  // A shell runs the line after `-c`, and the commands a heredoc or here-string feeds it
  if (SHELL_INTERPRETERS.has(programName)) {
    const commandLines = argumentWords.flatMap((word, index) =>
      SHELL_COMMAND_FLAG.test(word) && index + 1 < argumentWords.length ? [argumentWords[index + 1] ?? ''] : [],
    )
    return findWriteInLines([...commandLines, ...inputTextsOf(command)], 'posix', depth)
  }

  // PowerShell runs the words after `-Command` as a command line
  if (POWERSHELL_INTERPRETERS.has(programName)) {
    const commandFlagIndex = argumentWords.findIndex(word => POWERSHELL_COMMAND_FLAG.test(word))
    const commandLines = commandFlagIndex === -1 ? [] : [argumentWords.slice(commandFlagIndex + 1).join(' ')]
    return findWriteInLines([...commandLines, ...inputTextsOf(command)], 'powershell', depth)
  }

  // An interpreter's program text is a word that is no flag, or a heredoc or here-string on standard input
  if (SCRIPT_INTERPRETERS.test(programName)) {
    const codeTexts = [...argumentWords.filter(word => !word.startsWith('-')), ...inputTextsOf(command)]
    for (const code of codeTexts) {
      const written = findScriptWrite(code)
      if (written !== undefined) return written
    }
  }

  return undefined
}

/** Reads each command line a shell was given, one level deeper than the shell that was given them. */
function findWriteInLines(commandLines: readonly string[], dialect: ShellDialect, depth: number): string | undefined {
  for (const commandLine of commandLines) {
    const written = findShellWrite(commandLine, dialect, depth + 1)
    if (written !== undefined) return written
  }
  return undefined
}
