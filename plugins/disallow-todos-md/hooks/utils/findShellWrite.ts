import {
  ASSIGNMENT_BUILTINS,
  ASSIGNMENT_WORD,
  CMD_INTERPRETERS,
  COPY_COMMANDS,
  IN_PLACE_FLAGS_WITH_VALUE,
  MAX_EXPANDED_TOTAL_CHARS,
  MAX_SCANNED_CHARS,
  MAX_SCOPE_DEPTH,
  MAX_SHELL_DEPTH,
  OPERAND_WRITERS,
  POWERSHELL_COMMAND_FLAG,
  POWERSHELL_COPY_COMMANDS,
  POWERSHELL_EVAL_COMMANDS,
  POWERSHELL_INTERPRETERS,
  SCRIPT_INTERPRETERS,
  SCRIPT_OPERAND_PROGRAMS,
  SHELL_INTERPRETERS,
  WATCH_FLAGS_WITH_VALUE,
  WRITING_OPERATORS,
} from '../constants'
import type { ShellDialect } from '../constants'
import { codeTextsOf } from './codeTextsOf'
import { commandIndexOf } from './commandIndexOf'
import { commandNameOf } from './commandNameOf'
import { expandBraces } from './expandBraces'
import { expandVariables } from './expandVariables'
import type { ExpansionBudget } from './expandVariables'
import { findCopyDestination } from './findCopyDestination'
import { findDownloadTarget } from './findDownloadTarget'
import { execCommandsOf } from './execCommandsOf'
import { findGhApiWrite } from './findGhApiWrite'
import { findGitWrite } from './findGitWrite'
import { findOutputFlagWrite } from './findOutputFlagWrite'
import { findPowershellTarget } from './findPowershellTarget'
import { findScriptWrite } from './findScriptWrite'
import { findSedWrite } from './findSedWrite'
import { hasInPlaceFlag } from './hasInPlaceFlag'
import { inputTextsOf } from './inputTextsOf'
import { isProtectedPath } from './isProtectedPath'
import { operandsOf } from './operandsOf'
import { parseCommands } from './parseCommands'
import type { SimpleCommand } from './parseCommands'
import { readShellInvocation } from './readShellInvocation'
import { restoreLiterals } from './restoreLiterals'
import { splitEnvStrings } from './splitEnvStrings'
import { takeAssignments } from './takeAssignments'

/** What the rules of one command line share while they read its commands: the variables in reach, and what its expansions may still add. */
type LineState = {
  knownVariables: Map<string, string>
  budget: ExpansionBudget
  depth: number
}

/**
 * Finds a protected file that a shell command line would create or change.
 *
 * Why it exists: the file tools are not the only way to write TODOS.md; `cat >> TODOS.md <<EOF`,
 * `tee -a TODOS.md`, `sed -i … TODOS.md` or `python3 -c "open('TODOS.md', 'a')…"` do it too. Called by
 * {@link findTodosWrite} for the `command` of a Bash, PowerShell or Monitor call, by {@link findMcpWrite} for the
 * command field of an MCP tool, and by itself for the line a shell is given with `-c`, `eval`, `watch`, `iex`,
 * `cmd /c` or a heredoc.
 *
 * It refuses what writes the file: a redirection onto it (`>`, `>>`, `>|`, `&>`, `2>`, `<>`; a heredoc
 * or here-string comes with one), `tee`, `sponge`, `touch`, `truncate`, `sort -o`, a `cp`/`mv`/`ln`/`install`/`rsync`/`git mv`
 * that leaves a file under the name, `dd of=`, `curl -o` and `-O`, `wget`, an in-place `sed`/`perl`/`ruby`/`awk`, a `w`
 * command of sed, an interpreter's script that opens it for writing, the PowerShell cmdlets that write a file, and any of
 * these inside `sh -c`, `eval`, `$( )`, `sudo`, `env`, `xargs` and the like, or spelled with braces (`{TODOS,x}.md`). It lets
 * through what only reads, searches, deletes or moves the file away: `cat`, `grep`, `rm`, `git rm`, `git mv TODOS.md BACKLOG.md`.
 *
 * @param source - The command line.
 * @param dialect - The shell it is written for.
 * @param depth - How many shells deep this line is; the caller leaves it out.
 * @param inheritedVariables - The variables the shell that runs this line already holds (`eval` and `bash -c` read them too); the caller leaves it out.
 * @returns
 * - The path, as the command spelled it, whose file name is protected and which the command writes
 * - `undefined` when the command writes no such file, is too long, or is nested more than {@link MAX_SHELL_DEPTH} shells deep
 * @example
 * findShellWrite('echo "- [ ] x" >> ./TODOS.md', 'posix') // => "./TODOS.md"
 * findShellWrite("sudo bash -c 'tee -a docs/todo.md'", 'posix') // => "docs/todo.md"
 * findShellWrite('git rm TODOS.md && git commit -m "Move TODOS.md to issues"', 'posix') // => undefined
 */
export function findShellWrite(
  source: string,
  dialect: ShellDialect,
  depth = 0,
  inheritedVariables?: ReadonlyMap<string, string>,
): string | undefined {
  const written = readShellWrite(source, dialect, depth, inheritedVariables)
  // A `$` that was text comes out as the `$` it was spelled with
  return written === undefined ? undefined : restoreLiterals(written)
}

/** Tells whether a command may assign a variable: the scope it runs in then gets a map of its own. */
function mayAssign(words: readonly string[]): boolean {
  const firstWord = words[0] ?? ''
  return ASSIGNMENT_WORD.test(firstWord) || ASSIGNMENT_BUILTINS.has(firstWord) || firstWord === 'for' || firstWord.startsWith('$')
}

/** The variables a scope sees: its own map, or the one of the nearest scope around it that has one. */
function variablesOf(scopes: readonly (Map<string, string> | undefined)[], scopeIndex: number): Map<string, string> {
  for (let index = scopeIndex; index >= 0; index -= 1) {
    const variables = scopes[index]
    if (variables !== undefined) return variables
  }
  return new Map()
}

/** Reads a command line command by command, then (in PowerShell) the .NET calls its text may hold. */
function readShellWrite(
  source: string,
  dialect: ShellDialect,
  depth: number,
  inheritedVariables: ReadonlyMap<string, string> | undefined,
): string | undefined {
  // A command nested too deep, or too long to be something a person wrote, is passed on unread
  if (depth >= MAX_SHELL_DEPTH || source.length > MAX_SCANNED_CHARS) return undefined

  const budget: ExpansionBudget = { remainingChars: MAX_EXPANDED_TOTAL_CHARS }
  // One map of variables for each scope, the outermost first. A subshell or substitution starts with the variables around it and what
  // it assigns is gone when it ends; a scope that assigns nothing shares the map of the one around it.
  const scopes: (Map<string, string> | undefined)[] = [new Map(inheritedVariables)]
  // Which subshell each level of `scopes` is, so that a second subshell at the same depth starts afresh
  const scopeIds: number[] = [0]

  for (const command of parseCommands(source, dialect)) {
    const scopeIndex = Math.min(command.scopeDepth, MAX_SCOPE_DEPTH)
    // A subshell that has ended, and its deeper ones, are forgotten, and so is a sibling that this command is not in
    if (scopeIds[scopeIndex] !== command.scopeId) {
      scopes.length = scopeIndex
      scopeIds.length = scopeIndex
    } else {
      scopes.length = scopeIndex + 1
      scopeIds.length = scopeIndex + 1
    }
    while (scopes.length < scopeIndex + 1) scopes.push(undefined)
    while (scopeIds.length < scopeIndex) scopeIds.push(-1)
    scopeIds[scopeIndex] = command.scopeId
    if (scopeIndex > 0 && scopes[scopeIndex] === undefined && mayAssign(command.words)) {
      scopes[scopeIndex] = new Map(variablesOf(scopes, scopeIndex))
    }

    const state: LineState = { knownVariables: variablesOf(scopes, scopeIndex), budget, depth }
    const written = findCommandWrite(command, dialect, state)
    if (written !== undefined) return written
  }

  // PowerShell reaches .NET (`[IO.File]::WriteAllText('TODOS.md', …)`), which is script text like any other, in any letter case.
  // Its redirections were read with the commands above, so a `>` inside a quoted string is not looked at again,
  // and only text that has a static call or a new object in it can hold such a call.
  const mayCallDotNet = source.includes('::') || /new-object/i.test(source)
  return dialect === 'powershell' && mayCallDotNet ? findScriptWrite(source, false, true) : undefined
}

/** Reads one simple command: its redirections first, which write wherever they are, then the program. */
function findCommandWrite(command: SimpleCommand, dialect: ShellDialect, state: LineState): string | undefined {
  const { knownVariables, budget } = state
  // `FILE=a bash -c '… $FILE'`: the assignments in front of a program are what a shell it starts holds, for that command alone
  const commandVariables = new Map<string, string>()
  const wordsAfterAssignments = takeAssignments(command.words, knownVariables, dialect, budget, commandVariables)

  // `> file`, `>> file`, `2> file`, `&> file`: the file is opened for writing whatever the command is
  for (const redirect of command.redirects) {
    const target = expandVariables(redirect.target, knownVariables, dialect, budget)
    if (WRITING_OPERATORS.has(redirect.operator) && isProtectedPath(target)) return target
  }

  const expandedWords = wordsAfterAssignments.map(word => expandVariables(word, knownVariables, dialect, budget))
  // `env -S 'tee TODOS.md'` runs the words its string holds, and `touch {TODOS,x}.md` runs with the words the braces spell out
  // (PowerShell has no brace expansion: its braces are script blocks)
  const splitWords = splitEnvStrings(expandedWords)
  const words = dialect === 'posix' ? splitWords.flatMap(expandBraces) : splitWords
  const programIndex = commandIndexOf(words)
  if (programIndex === -1) return undefined

  const programName = commandNameOf(words[programIndex] ?? '')
  const programState =
    commandVariables.size === 0 ? state : { ...state, knownVariables: new Map([...knownVariables, ...commandVariables]) }
  return findProgramWrite(programName, words.slice(programIndex + 1), command, dialect, programState)
}

/** Reads what a program does with the words it is given: which files it writes, or which code it runs. */
function findProgramWrite(
  programName: string,
  argumentWords: readonly string[],
  command: SimpleCommand,
  dialect: ShellDialect,
  state: LineState,
): string | undefined {
  // `tee`, `touch`, `truncate`, `sponge`, `ed`: every file operand is written
  const flagsWithValue = OPERAND_WRITERS.get(programName)
  if (flagsWithValue !== undefined) return operandsOf(argumentWords, flagsWithValue).find(isProtectedPath)

  // `sort -o FILE`: the file the output flag names is written
  const outputFlagTarget = findOutputFlagWrite(programName, argumentWords)
  if (outputFlagTarget !== undefined) return outputFlagTarget

  // `cp`, `mv`, `ln`, `install`, `rsync` (and PowerShell's `Copy-Item`, `Move-Item`, `Rename-Item`): the name the file ends up with decides
  const isCopyCommand =
    COPY_COMMANDS.has(programName) || (dialect === 'powershell' && POWERSHELL_COPY_COMMANDS.has(programName))
  if (isCopyCommand) return findCopyDestination(programName, argumentWords)

  if (programName === 'git') return findGitWrite(argumentWords)

  // `gh api -X PUT repos/o/r/contents/TODOS.md`: the GitHub contents API writes a file in the repository
  if (programName === 'gh') return findGhApiWrite(argumentWords)

  // `find … -exec sh -c '…' \;` runs the commands it is given
  if (programName === 'find') {
    for (const execWords of execCommandsOf(argumentWords)) {
      const execIndex = commandIndexOf(execWords)
      if (execIndex === -1) continue
      const execName = commandNameOf(execWords[execIndex] ?? '')
      const written = findProgramWrite(execName, execWords.slice(execIndex + 1), command, dialect, state)
      if (written !== undefined) return written
    }
  }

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

  // sed writes a file with its `w` command, with or without `-i`
  if (programName === 'sed' || programName === 'gsed') {
    const sedTarget = findSedWrite(argumentWords)
    if (sedTarget !== undefined) return sedTarget
  }

  // `sed -i`, `perl -pi`, `ruby -i`, `awk -i inplace` rewrite their file operands, but not the script file `-f` reads
  if (hasInPlaceFlag(programName, argumentWords)) {
    const rewrittenPath = findInPlaceTarget(programName, argumentWords)
    if (rewrittenPath !== undefined) return rewrittenPath
  }

  return findNestedCodeWrite(programName, argumentWords, command, dialect, state)
}

/** The file an in-place editor rewrites: its operands, except the script that stands first when no flag gives one. */
function findInPlaceTarget(programName: string, argumentWords: readonly string[]): string | undefined {
  const operands = operandsOf(argumentWords, IN_PLACE_FLAGS_WITH_VALUE.get(programName))
  const hasScriptFlag = argumentWords.some(word => /^-[A-Za-z]*[ef]/.test(word) || /^--(?:expression|file)(?:=|$)/.test(word))
  const fileOperands = SCRIPT_OPERAND_PROGRAMS.has(programName) && !hasScriptFlag ? operands.slice(1) : operands
  return fileOperands.find(isProtectedPath)
}

/** Reads the code a program runs: a command line given to `eval`, `watch` or a shell, or the program text of an interpreter. */
function findNestedCodeWrite(
  programName: string,
  argumentWords: readonly string[],
  command: SimpleCommand,
  dialect: ShellDialect,
  state: LineState,
): string | undefined {
  // `eval` runs its words as a command line, and so does `watch`; they hold the variables of the shell that runs them
  if (programName === 'eval') return findWriteInLine(argumentWords.join(' '), dialect, state)
  if (programName === 'watch') {
    return findWriteInLine(operandsOf(argumentWords, WATCH_FLAGS_WITH_VALUE).join(' '), dialect, state)
  }
  // PowerShell's `iex` runs its words as a command line
  if (POWERSHELL_EVAL_COMMANDS.has(programName)) return findWriteInLine(argumentWords.join(' '), 'powershell', state)

  // `cmd /c "…"` runs the rest of its words as a command line of the Windows shell
  if (CMD_INTERPRETERS.has(programName)) {
    const commandFlagIndex = argumentWords.findIndex(word => /^\/[ck]$/i.test(word))
    if (commandFlagIndex === -1) return undefined
    return findWriteInLine(argumentWords.slice(commandFlagIndex + 1).join(' '), 'powershell', state)
  }

  // A shell runs the line after `-c`; its standard input is the script only when no `-c` and no script file gives one
  if (SHELL_INTERPRETERS.has(programName)) {
    const invocation = readShellInvocation(programName, argumentWords)
    // The words after the line are its `$0`, `$1`, …
    if (invocation.kind === 'command') {
      return findWriteInLine(invocation.commandLine, 'posix', state, invocation.positionalWords)
    }
    return invocation.kind === 'stdin' ? findWriteInLines(inputTextsOf(command), 'posix', state) : undefined
  }

  // PowerShell runs the words after `-Command` as a command line
  if (POWERSHELL_INTERPRETERS.has(programName)) {
    const commandFlagIndex = argumentWords.findIndex(word => POWERSHELL_COMMAND_FLAG.test(word))
    if (commandFlagIndex !== -1) {
      return findWriteInLine(argumentWords.slice(commandFlagIndex + 1).join(' '), 'powershell', state)
    }
    return findWriteInLines(inputTextsOf(command), 'powershell', state)
  }

  // An interpreter runs the code it is given, not the arguments it passes on: its program text is read for a write
  if (SCRIPT_INTERPRETERS.test(programName)) {
    for (const code of codeTextsOf(programName, argumentWords, command)) {
      const written = findScriptWrite(restoreLiterals(code))
      if (written !== undefined) return written
    }
  }

  return undefined
}

/** Reads a command line a shell was given, one level deeper than that shell, with the variables it holds and the positional words it was given. */
function findWriteInLine(
  commandLine: string,
  dialect: ShellDialect,
  state: LineState,
  positionalWords: readonly string[] = [],
): string | undefined {
  const variables = new Map(state.knownVariables)
  positionalWords.forEach((word, index) => variables.set(String(index), word))
  return readShellWrite(restoreLiterals(commandLine), dialect, state.depth + 1, variables)
}

/** Reads each command line of a list, one level deeper than the shell that was given them. */
function findWriteInLines(commandLines: readonly string[], dialect: ShellDialect, state: LineState): string | undefined {
  for (const commandLine of commandLines) {
    const written = findWriteInLine(commandLine, dialect, state)
    if (written !== undefined) return written
  }
  return undefined
}
