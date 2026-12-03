import { MAX_PATH_VARIABLES, MAX_PATTERN_SPAN_CHARS } from '../constants'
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

/** The start of a call that holds a path as its last argument: `path.join(dir, `, `os.path.join(`. */
const CALL_PREFIX = String.raw`[\w.$]+\s*\(\s*(?:[^()]${SPAN},\s*)?`

/** The start of a path that is divided from a directory: `Path('docs') / `, `Path.cwd() / `. */
const DIVISION_PREFIX = String.raw`[\w.$]+\s*\([^()]${SPAN}\)\s*/\s*`

/** A path built by a call (`os.path.join(root, "TODOS.md")`) or by a division (`Path.cwd() / "TODOS.md"`). */
const BUILT_PATH = [
  String.raw`(?<![\w$.])${CALL_PREFIX}${QUOTED_PATH}\s*\)`,
  String.raw`(?<![\w$.])${DIVISION_PREFIX}${QUOTED_PATH}`,
].join('|')

/**
 * A variable that is given the path and nothing else: `path = 'TODOS.md'`, `const file = path.join(dir, 'TODOS.md')`, `$f = "TODOS.md";`.
 * The name must start where a name starts, so that a long run of letters is read once and not from each of its characters.
 */
const PATH_ASSIGNMENT = new RegExp(
  String.raw`(?<![\w$])([A-Za-z_$][\w$]*)\s*(?::=|=)(?!=)\s*(?:${CALL_PREFIX}|${DIVISION_PREFIX})?${QUOTED_PATH}\s*(?:\)\s*)?(?:[;\n]|$)`,
  'g',
)

/** The first protected path spelled in a script, with its directory, for the message that names it. */
const FIRST_PROTECTED_PATH = new RegExp(String.raw`(?:^|[^\w.-])((?:[^\s"'\x60<>|&;()=,]${SPAN}[/\\])?${NAME})(?![\w.\/\\-])`)

/** The name used in a message when the pattern that found the write cannot say which spelling it was. */
const FALLBACK_PATH = 'TODOS.md'

/**
 * Builds the patterns that tell a script opens a file for writing, for the paths `reference` stands for.
 *
 * @param reference - A pattern source (no capture group) that matches a path: a quoted protected path, or a variable that holds one.
 * @returns One pattern for each way of writing the usual scripting languages have.
 */
function buildWritePatterns(reference: string): RegExp[] {
  const path = `(?:${reference})`

  return [
    // open(path, 'w'), fopen($path, "a"), File.open(path, 'a'), fs.openSync(path, 'w+')
    new RegExp(String.raw`\bf?open\w*\s*\(\s*${KEYWORD}${path}\s*,\s*${KEYWORD}${WRITE_MODE}`),
    // Perl's three-argument open(my $handle, '>>', $path)
    new RegExp(String.raw`\bopen\s*\(?[^,;]${SPAN},\s*["'](?:\+?>>?|\+<)["']\s*,\s*${path}`),
    // writeFile(path, …), file_put_contents($path, …), touch(path), WriteAllText(path, …)
    new RegExp(String.raw`\b(?:${WRITER_FUNCTIONS})\s*\(\s*${KEYWORD}${path}`),
    // The receiver of a write: Path('TODOS.md').write_text(…), path.write(…)
    new RegExp(String.raw`${path}\s*(?:\)\s*)*\.\s*(?:write\w*|append\w*|touch|truncate)\s*\(`),
    // Path('TODOS.md').open('a')
    new RegExp(String.raw`${path}\s*(?:\)\s*)*\.\s*open\s*\(\s*${KEYWORD}${WRITE_MODE}`),
    // Copied, moved or linked onto the file: shutil.copy(source, path), fs.renameSync(source, path)
    new RegExp(String.raw`\b${DESTINATION_FUNCTIONS}\s*\(\s*[^,()]${SPAN},\s*${KEYWORD}${path}`),
  ]
}

/**
 * Finds a protected file that a script, written in the program text of an interpreter, opens for writing.
 *
 * Why it exists: `python3 -c "open('TODOS.md', 'a').write(…)"`, `node -e "fs.appendFileSync('TODOS.md', …)"`
 * and `perl -e 'open F, ">>TODOS.md"'` write the file with no redirection for the shell rules to see. The
 * script is read as text: the name has to be the argument of a write (a file opened with a writing mode,
 * a `writeFile`, a `Path(…).write_text`, a copy onto it, a `>` in front of it), so a script that only
 * reads TODOS.md, or copies it somewhere else, is left alone. A variable given the path stands for it.
 * Called by {@link findShellWrite} for the program text, heredoc and here-string of an interpreter, and for PowerShell
 * command lines.
 *
 * @param code - The script's text.
 * @param isReadingRedirects - Whether a `>` or `>>` in front of the name inside the text counts as a write. It does in an
 *   interpreter's script (awk's `print > "TODOS.md"`); PowerShell's own redirections are read by the shell rules, and
 *   a `>` in one of its quoted strings is only text.
 * @returns
 * - The path, as the script spelled it, whose file name is protected and is written
 * - `undefined` when the script does not write it
 * @example
 * findScriptWrite("open('TODOS.md', 'a').write('- [ ] x')") // => "TODOS.md"
 * findScriptWrite("p = 'docs/todo.md'; open(p, 'w')") // => "docs/todo.md"
 * findScriptWrite("print(open('TODOS.md').read())") // => undefined
 * findScriptWrite("shutil.copy('TODOS.md', 'backup.md')") // => undefined
 */
export function findScriptWrite(code: string, isReadingRedirects = true): string | undefined {
  // Most scripts never name a protected file: nothing more to read
  if (!MENTIONS_NAME.test(code)) return undefined

  // A variable that was given the path stands for it: `open(path, 'a')` reads like `open('TODOS.md', 'a')`
  const assignedNames = new Set(Array.from(code.matchAll(PATH_ASSIGNMENT), match => match[1] ?? ''))
  const pathVariables = [...assignedNames].slice(0, MAX_PATH_VARIABLES)
  const variableReferences = pathVariables.map(variable => String.raw`(?<![\w$.])${escapeRegExp(variable)}(?![\w$])`)
  const reference = [QUOTED_PATH, BUILT_PATH, ...variableReferences].join('|')

  const patterns = [...(isReadingRedirects ? [REDIRECT_TO_NAME] : []), ...buildWritePatterns(reference)]
  for (const pattern of patterns) {
    const match = pattern.exec(code)
    if (match === null) continue

    // The path is named where the write is, not where the script first mentions a protected name (it may only read it)
    return FIRST_PROTECTED_PATH.exec(match[0])?.[1] ?? FIRST_PROTECTED_PATH.exec(code)?.[1] ?? FALLBACK_PATH
  }

  return undefined
}
