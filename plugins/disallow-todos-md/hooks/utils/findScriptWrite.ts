import { MAX_PATH_VARIABLES, MAX_PATTERN_SPAN_CHARS } from '../constants'
import { baseName } from './baseName'
import { escapeRegExp } from './escapeRegExp'

/** A repetition count for the spans of a pattern that are not fixed: bounded, so that no pattern backtracks over a whole script. */
const SPAN = `{0,${MAX_PATTERN_SPAN_CHARS}}`

/** The protected names as a pattern source, in any letter case: TODOS.md and TODO.md. */
const NAME = String.raw`[Tt][Oo][Dd][Oo][Ss]?\.[Mm][Dd]`

/** A quoted path whose last component is a protected name: 'TODOS.md', "./docs/todo.md", r'C:\x\TODOS.md'. */
const QUOTED_PATH = String.raw`[rRbBfFuU]{0,2}["'\x60](?:[^"'\x60\n]${SPAN}[/\\])?${NAME}["'\x60]`

/** Any mention of a protected name. A script without one is not read further. */
const MENTIONS_NAME = /todos?\.md/i

/** A named argument written in front of a value: `mode='w'`, `encoding: 'x'`. */
const KEYWORD = String.raw`(?:\w+\s*[=:]\s*)?`

/** A mode string that opens a file for writing: 'w', 'a', 'x', 'ab', 'r+'. */
const WRITE_MODE = String.raw`["'](?=[a-zA-Z+]{0,2}[wax+])[a-zA-Z+]{1,3}["']`

/** The end of an argument: the path is the whole argument, not the start of an expression (`'TODOS.md' + '.bak'`). */
const ARGUMENT_END = String.raw`(?=\s*[,)])`

/** The functions of the usual scripting languages whose first argument is the file they write. */
const WRITER_FUNCTIONS = [
  'writeFile',
  'writeFileSync',
  'appendFile',
  'appendFileSync',
  'outputFile',
  'outputFileSync',
  'writeTextFile',
  'writeTextFileSync',
  'writeJson',
  'writeJsonSync',
  'outputJson',
  'createWriteStream',
  'file_put_contents',
  'WriteAllText',
  'WriteAllLines',
  'WriteAllBytes',
  'AppendAllText',
  'AppendAllLines',
  'AppendText',
  'CreateText',
  'OpenWrite',
  'touch',
  'truncate',
  'truncateSync',
  String.raw`Bun\.write`,
  String.raw`File\.(?:write|binwrite)`,
  String.raw`IO\.(?:write|binwrite)`,
].join('|')

/** The functions whose second argument is the file they create by copying, moving or linking. */
const DESTINATION_FUNCTIONS = String.raw`(?:copy(?:file|2|File)?(?:Sync)?|cp(?:Sync)?|rename(?:Sync)?|move(?:Sync)?|mv|link(?:Sync)?|symlink(?:Sync)?|ln_s|os\.replace)`

/** The directories in front of a name in a path that a redirection writes. */
const DIRECTORIES = String.raw`(?:[^\s"'\x60<>|&;()]${SPAN}[/\\])?`

/**
 * A redirection written inside a script's text: in a shell command in a string (`os.system('echo x >> TODOS.md')`) or
 * in awk (`print > "TODOS.md"`), where the `>` does not follow a quote; or a string that is only a redirection, as in
 * Perl's `open(F, ">>TODOS.md")`. A `>` of `=>` or `->`, one that opens a quote (`'> TODOS.md is gone'`, markdown) and
 * one that closes a tag (`<b>TODOS.md</b>`) are not redirections. Its blanks are `[ \t]`, a run of which it reads once.
 */
const REDIRECT_TO_NAME = new RegExp(
  [
    String.raw`(?:^|[^=>"'\x60<-])>{1,2}[ \t]*(?:["'\x60][ \t]*)?${DIRECTORIES}${NAME}(?![\w.\/\\<-])`,
    String.raw`["'\x60]\+?>{1,2}[ \t]*${DIRECTORIES}${NAME}["'\x60]`,
  ].join('|'),
)

/** What a call's first argument may hold: any text, and calls of its own that are one level deep (`os.getcwd()`, `process.cwd()`). */
const FIRST_ARGUMENT = String.raw`(?:[^()]|\([^()]{0,100}\)){0,${MAX_PATTERN_SPAN_CHARS}}`

/** The start of a call that holds a path as its last argument: `path.join(dir, `, `os.path.join(os.getcwd(), `. */
const CALL_PREFIX = String.raw`[\w.$]+\s*\(\s*(?:${FIRST_ARGUMENT},\s*)?`

/** The start of a path that is divided from a directory: `Path('docs') / `, `Path.cwd() / `. */
const DIVISION_PREFIX = String.raw`[\w.$]+\s*\([^()]${SPAN}\)\s*/\s*`

/** A path built by a call (`os.path.join(root, "TODOS.md")`) or by a division (`Path.cwd() / "TODOS.md"`). */
const BUILT_PATH = [
  String.raw`(?<![\w$.])${CALL_PREFIX}${QUOTED_PATH}\s*\)`,
  String.raw`(?<![\w$.])${DIVISION_PREFIX}${QUOTED_PATH}`,
].join('|')

/** A path written out in the script: a quoted protected path, or one built from a quoted protected name. */
const LITERAL_PATH = `${QUOTED_PATH}|${BUILT_PATH}`

/**
 * A variable that is given the path and nothing else: `path = 'TODOS.md'`, `const file = path.join(dir, 'TODOS.md')`, `$f = "TODOS.md";`.
 * The name must start where a name starts, so that a long run of letters is read once and not from each of its characters.
 */
const PATH_ASSIGNMENT = new RegExp(
  String.raw`(?<![\w$])([A-Za-z_$][\w$]*)\s*(?::=|=)(?!=)\s*(?:${CALL_PREFIX}|${DIVISION_PREFIX})?${QUOTED_PATH}\s*(?:\)\s*)?(?:[;\n]|$)`,
  'g',
)

/** Any assignment to a variable, whatever it is given: where a path variable may be bound to something else. */
const ANY_ASSIGNMENT = /(?<![\w$])([A-Za-z_$][\w$]*)\s*(?::=|=)(?![=>])/g

/** The first protected path spelled in a script, with its directory, for the message that names it. */
const FIRST_PROTECTED_PATH = new RegExp(String.raw`(?:^|[^\w.-])((?:[^\s"'\x60<>|&;()=,]${SPAN}[/\\])?${NAME})(?![\w.\/\\-])`)

/** The name used in a message when the pattern that found the write cannot say which spelling it was. */
const FALLBACK_PATH = 'TODOS.md'

/** One place where a variable is given a value, and whether that value is a protected path. */
type Assignment = { index: number; isProtected: boolean }

/**
 * Builds the patterns that tell a script opens a file for writing, for the paths `reference` stands for.
 *
 * @param reference - A pattern source (no capture group) that matches a path: a quoted protected path, or a variable that holds one.
 * @param flags - The flags every pattern is compiled with: `g` to read every match, and `i` where method names ignore letter case.
 * @returns One pattern for each way of writing the usual scripting languages have.
 */
function buildWritePatterns(reference: string, flags: string): RegExp[] {
  const path = `(?:${reference})`

  return [
    // open(path, 'w'), fopen($path, "a"), File.open(path, 'a'), fs.openSync(path, 'w+')
    new RegExp(String.raw`\bf?open\w*\s*\(\s*${KEYWORD}${path}\s*,\s*${KEYWORD}${WRITE_MODE}`, flags),
    // Perl's three-argument open(my $handle, '>>', $path)
    new RegExp(String.raw`\bopen\s*\(?[^,;]${SPAN},\s*["'](?:\+?>>?|\+<)["']\s*,\s*${path}${ARGUMENT_END}`, flags),
    // writeFile(path, …), file_put_contents($path, …), touch(path), WriteAllText(path, …)
    new RegExp(String.raw`\b(?:${WRITER_FUNCTIONS})\s*\(\s*${KEYWORD}${path}${ARGUMENT_END}`, flags),
    // The receiver of a write: Path('TODOS.md').write_text(…), path.write(…)
    new RegExp(String.raw`${path}\s*(?:\)\s*)*\.\s*(?:write\w*|append\w*|touch|truncate)\s*\(`, flags),
    // Path('TODOS.md').open('a')
    new RegExp(String.raw`${path}\s*(?:\)\s*)*\.\s*open\s*\(\s*${KEYWORD}${WRITE_MODE}`, flags),
    // Copied, moved or linked onto the file: shutil.copy(source, path), fs.renameSync(source, path)
    new RegExp(String.raw`\b${DESTINATION_FUNCTIONS}\s*\(\s*[^,()]${SPAN},\s*${KEYWORD}${path}${ARGUMENT_END}`, flags),
    // The receiver of a move with one argument, the destination: Path('draft.md').rename('TODOS.md'), p.replace(path)
    new RegExp(String.raw`\.\s*(?:rename|replace)\s*\(\s*${KEYWORD}${path}\s*\)`, flags),
  ]
}

/**
 * Lists, for each variable that is ever given a protected path, every place the script gives it a value.
 *
 * @param code - The script's text.
 * @param variables - The names that are given a protected path somewhere.
 * @param protectedIndices - The places in `code` where a protected path is the value (the start of the variable's name).
 * @returns The assignments of each variable in the order they are written.
 */
function collectAssignments(
  code: string,
  variables: ReadonlySet<string>,
  protectedIndices: ReadonlySet<number>,
): Map<string, Assignment[]> {
  const assignmentsByName = new Map<string, Assignment[]>()

  for (const match of code.matchAll(ANY_ASSIGNMENT)) {
    const name = match[1] ?? ''
    if (!variables.has(name)) continue
    const assignments = assignmentsByName.get(name) ?? []
    assignments.push({ index: match.index, isProtected: protectedIndices.has(match.index) })
    assignmentsByName.set(name, assignments)
  }

  return assignmentsByName
}

/**
 * Finds the assignment that makes a variable hold a protected path at a place in the script: its latest assignment
 * before the place decides, so `path = 'TODOS.md'; …; path = 'out.md'; open(path, 'w')` writes `out.md`.
 *
 * @param assignments - Every assignment of the variable, in the order they are written.
 * @param index - Where the variable is used.
 * @returns The latest assignment before `index` when it binds a protected path; with none before, the first that does; otherwise `undefined`.
 */
function protectedAssignmentAt(assignments: readonly Assignment[], index: number): Assignment | undefined {
  // Binary search for the latest assignment before `index`: the list is in the order the assignments are written
  let low = 0
  let high = assignments.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((assignments[middle]?.index ?? 0) < index) low = middle + 1
    else high = middle
  }

  const latestAssignment = assignments[low - 1]
  if (latestAssignment !== undefined) return latestAssignment.isProtected ? latestAssignment : undefined
  return assignments.find(assignment => assignment.isProtected)
}

/**
 * Finds a protected file that a script, written in the program text of an interpreter, opens for writing.
 *
 * Why it exists: `python3 -c "open('TODOS.md', 'a').write(…)"`, `node -e "fs.appendFileSync('TODOS.md', …)"`
 * and `perl -e 'open F, ">>TODOS.md"'` write the file with no redirection for the shell rules to see. The
 * script is read as text: the name has to be the whole argument of a write (a file opened with a writing mode,
 * a `writeFile`, a `Path(…).write_text`, a copy or `rename` onto it, a `>` in front of it), so a script that only
 * reads TODOS.md, or copies it somewhere else, is left alone. A variable given the path stands for it from its
 * assignment on, until the script gives it another value. Called by {@link findShellWrite} for the program text,
 * heredoc and here-string of an interpreter, and for PowerShell command lines.
 *
 * @param code - The script's text.
 * @param isReadingRedirects - Whether a `>` or `>>` in front of the name inside the text counts as a write. It does in an
 *   interpreter's script (awk's `print > "TODOS.md"`); PowerShell's own redirections are read by the shell rules, and
 *   a `>` in one of its quoted strings is only text.
 * @param isCaseInsensitive - Whether the names of methods and functions ignore letter case, as PowerShell's do (`writealltext`).
 * @returns
 * - The path, as the script spelled it, whose file name is protected and is written
 * - `undefined` when the script does not write it
 * @example
 * findScriptWrite("open('TODOS.md', 'a').write('- [ ] x')") // => "TODOS.md"
 * findScriptWrite("p = 'docs/todo.md'; open(p, 'w')") // => "docs/todo.md"
 * findScriptWrite("p = 'TODOS.md'; t = open(p).read(); p = 'out.md'; open(p, 'w')") // => undefined
 * findScriptWrite("print(open('TODOS.md').read())") // => undefined
 * findScriptWrite("shutil.copy('TODOS.md', 'backup.md')") // => undefined
 * findScriptWrite("[IO.File]::writealltext('TODOS.md', 'x')", false, true) // => "TODOS.md"
 */
export function findScriptWrite(code: string, isReadingRedirects = true, isCaseInsensitive = false): string | undefined {
  // Most scripts never name a protected file: nothing more to read
  if (!MENTIONS_NAME.test(code)) return undefined

  if (isReadingRedirects) {
    const redirectMatch = REDIRECT_TO_NAME.exec(code)
    if (redirectMatch !== null) return pathNamedIn(redirectMatch[0], code)
  }

  // A variable that was given the path stands for it: `open(path, 'a')` reads like `open('TODOS.md', 'a')`
  const protectedIndices = new Set<number>()
  const assignedNames = new Set<string>()
  for (const match of code.matchAll(PATH_ASSIGNMENT)) {
    protectedIndices.add(match.index)
    assignedNames.add(match[1] ?? '')
  }
  const pathVariables = [...assignedNames].slice(0, MAX_PATH_VARIABLES)

  // A path written out in the script is protected wherever it is the argument of a write
  const literalFlags = isCaseInsensitive ? 'i' : ''
  for (const pattern of buildWritePatterns(LITERAL_PATH, literalFlags)) {
    const match = pattern.exec(code)
    if (match !== null) return pathNamedIn(match[0], code)
  }

  if (pathVariables.length === 0) return undefined

  // A variable stands for the path only where its latest value is a protected path
  const assignmentsByName = collectAssignments(code, new Set(pathVariables), protectedIndices)
  const variableReference = String.raw`(?<![\w$.])(${pathVariables.map(escapeRegExp).join('|')})(?![\w$])`
  const variableFlags = isCaseInsensitive ? 'gi' : 'g'
  for (const pattern of buildWritePatterns(variableReference, variableFlags)) {
    for (const match of code.matchAll(pattern)) {
      const assignment = protectedAssignmentAt(assignmentsByName.get(match[1] ?? '') ?? [], match.index)
      // The path is the one the variable was given, spelled where it was given
      if (assignment !== undefined) return pathNamedIn(code.slice(assignment.index, assignment.index + 2 * MAX_PATTERN_SPAN_CHARS), code)
    }
  }

  return undefined
}

/** The path the message names: the one spelled in the matched write, else the first one spelled anywhere in the script. */
function pathNamedIn(matchedText: string, code: string): string {
  // The path is named where the write is, not where the script first mentions a protected name (it may only read it, and
  // it may be a URL with a signature in it): when the write names a variable, only the protected file name is given
  const writtenPath = FIRST_PROTECTED_PATH.exec(matchedText)?.[1]
  if (writtenPath !== undefined) return writtenPath
  const mentionedPath = FIRST_PROTECTED_PATH.exec(code)?.[1]
  return mentionedPath === undefined ? FALLBACK_PATH : baseName(mentionedPath)
}
