/**
 * The file names no write may create or change, in lower case. A path is compared by its last
 * component with its case ignored, so `docs/Todos.MD` is protected and `MY_TODOS.md.bak` is not.
 */
export const PROTECTED_NAMES: ReadonlySet<string> = new Set(['todos.md', 'todo.md'])

/** The tools that write the file their input names; `MultiEdit` is listed for the builds that have it. */
export const FILE_TOOLS: ReadonlySet<string> = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

/** The fields of a file tool's input that can hold the path it writes: `NotebookEdit` uses the second, the others the first. */
export const PATH_FIELDS: readonly string[] = ['file_path', 'notebook_path', 'path']

/** An MCP tool is named `mcp__<server>__<tool>`; this is what starts the name. */
export const MCP_TOOL_PREFIX = 'mcp__'

/** What separates the server from the tool in an MCP tool's name. */
export const MCP_NAME_SEPARATOR = '__'

/**
 * The words that start a segment of an MCP tool's own name when the tool does not write a file: it reads
 * (`get_file_contents`, `obsidian_list_files_in_dir`), or it deletes, which is how an existing TODOS.md is
 * migrated away (`delete_file`). A segment only has to start with one: `get`, `getFile`, `get_file`.
 */
export const MCP_NON_WRITING_VERBS: readonly string[] = [
  'read',
  'get',
  'list',
  'search',
  'find',
  'view',
  'show',
  'describe',
  'query',
  'delete',
  'remove',
  'inspect',
  'parse',
  'analyze',
  'analyse',
  'check',
  'validate',
  'verify',
  'lint',
  'diff',
  'compare',
  'count',
  'preview',
  'fetch',
  'resolve',
  'explain',
  'summarize',
  'scan',
  'audit',
]

/**
 * The words in an MCP tool's own name that name a thing which is not a file (an issue, a review comment, a
 * branch). A tool whose name has one and has none of {@link MCP_FILE_OBJECT_WORDS} does not write a file, so the
 * `path` it takes (the line a review comment is left on) is not one it writes.
 */
export const MCP_NON_FILE_OBJECT_WORDS: readonly string[] = [
  'issue',
  'comment',
  'review',
  'discussion',
  'label',
  'milestone',
  'release',
  'workflow',
  'notification',
  'message',
  'thread',
  'event',
  'ticket',
  'task',
  'branch',
  'tag',
  'fork',
  'reaction',
]

/** The words in an MCP tool's own name that name a file or text kept in one: they bring a `path` back to being a file written. */
export const MCP_FILE_OBJECT_WORDS: readonly string[] = [
  'file',
  'content',
  'note',
  'doc',
  'text',
  'page',
  'blob',
  'gist',
  'wiki',
  'snippet',
  'folder',
  'dir',
  'path',
  'tree',
  'notebook',
]

/**
 * The words that start a segment of an MCP tool's own name when the tool writes. One of them settles it
 * whatever the other words say: `search_and_replace` and `get_or_create_file` write.
 */
export const MCP_WRITING_VERBS: readonly string[] = [
  'write',
  'create',
  'update',
  'put',
  'append',
  'patch',
  'replace',
  'edit',
  'insert',
  'save',
  'push',
  'upload',
  'modify',
  'overwrite',
  'rename',
  'move',
  'copy',
]

/**
 * The fields of an MCP tool's input that hold a path, compared in lower case without `_` and `-`
 * (`filePath`, `file_path` and `filepath` are one). A list under a plural name holds paths too.
 */
export const MCP_PATH_FIELDS: ReadonlySet<string> = new Set([
  'path',
  'paths',
  'filepath',
  'filepaths',
  'relativepath',
  'relativepaths',
  'notebookpath',
  'filename',
  'filenames',
  'file',
  'files',
  'target',
  'targetpath',
  'destination',
  'destinationpath',
  'dest',
  'newpath',
  'outputpath',
  'name',
  'to',
  'topath',
  'uri',
  'output',
  'outputfile',
  'outpath',
  'savepath',
  'localpath',
  'fullpath',
  'pathsincludeglob',
])

/** The fields of an MCP tool's input that name a note by its name without the extension (Serena's `memory_name`): `TODOS` is the file `TODOS.md`. */
export const MCP_NOTE_NAME_FIELDS: ReadonlySet<string> = new Set(['memoryname', 'notename'])

/**
 * The fields of an MCP tool's input that hold the file a move, rename or copy starts from, compared like
 * {@link MCP_PATH_FIELDS}. They are not written: `rename_file { from, to }` writes `to` only.
 */
export const MCP_SOURCE_FIELDS: ReadonlySet<string> = new Set([
  'source',
  'src',
  'from',
  'frompath',
  'sourcepath',
  'oldpath',
  'oldname',
  'origin',
])

/** The fields of an MCP tool's input that hold where a move, rename or copy ends up, compared like {@link MCP_PATH_FIELDS}. */
export const MCP_DESTINATION_FIELDS: ReadonlySet<string> = new Set([
  'destination',
  'destinationpath',
  'dest',
  'newpath',
  'newname',
  'to',
  'topath',
])

/** The words in an MCP tool's own name that make it a move, rename or copy: its `path` is the source when a destination field is given. */
export const MCP_TRANSFER_VERBS: readonly string[] = ['move', 'rename', 'copy', 'mv', 'cp']

/** How many levels of objects and lists inside an MCP tool's input are read for a path. */
export const MAX_MCP_INPUT_DEPTH = 16

/** The shells a command line can be written for. They differ in what a quote, a backslash and an operator mean. */
export type ShellDialect = 'posix' | 'powershell'

/** The shell tools, each with the shell its `command` is written for. */
export const SHELL_TOOLS: ReadonlyMap<string, ShellDialect> = new Map<string, ShellDialect>([
  ['Bash', 'posix'],
  ['PowerShell', 'powershell'],
  ['Monitor', 'posix'],
])

/**
 * How many levels of a command are read: the command line itself, and what up to four shells inside it run
 * (`bash -c "bash -c '…'"`). A command inside five or more shells is passed on unread.
 */
export const MAX_SHELL_DEPTH = 5

/** How many `$( )` and backtick lists deep the reader goes; text nested deeper is read as part of the command around it. */
export const MAX_SUBSTITUTION_DEPTH = 24

/** A command longer than this many characters is passed on unread: it is a file's bytes, not something a person reads. */
export const MAX_SCANNED_CHARS = 2_000_000

/**
 * How many characters the script patterns read in front of a path (its directories) or between the parts
 * of one call. Bounded, so that a long run of text with many places a pattern could start costs time
 * in proportion to its length, not its square.
 */
export const MAX_PATTERN_SPAN_CHARS = 300

/**
 * How many characters a word may grow to when the variables in it are replaced by their values. A word that would
 * grow past it keeps the rest of its variables as written, so `A=$A$A` repeated cannot double a value without end.
 */
export const MAX_EXPANDED_WORD_CHARS = 10_000

/** How many variables that hold a path a script is followed through; the patterns that name them stay small. */
export const MAX_PATH_VARIABLES = 50

/** How many levels of subshells and substitutions keep a variable scope of their own; commands nested deeper share the last one. */
export const MAX_SCOPE_DEPTH = 32

/** How many shell variables a command line is followed through; one that assigns more keeps the first ones. */
export const MAX_KNOWN_VARIABLES = 200

/** The longest value a shell variable is remembered with: a path is never longer, and a longer value cannot be one. */
export const MAX_VARIABLE_VALUE_CHARS = 4096

/**
 * How many characters the variables of a whole command line may add to its words and values together. Past it
 * the rest stay as written, so a command line of copies of one long value cannot ask for gigabytes.
 */
export const MAX_EXPANDED_TOTAL_CHARS = 1_000_000

/** How many words one word with braces (`{a,b}.md`) may spell out; past it the word is read as written. */
export const MAX_BRACE_ALTERNATIVES = 64

/** How many `{` a word may hold and still be spelled out; a word with more is read as written, so that no word costs more than a few steps. */
export const MAX_BRACES_PER_WORD = 8

/** A word that assigns a variable in front of a command: `FILE=TODOS.md`, `PATH+=:/bin`. */
export const ASSIGNMENT_WORD = /^[A-Za-z_][A-Za-z0-9_]*\+?=/

/** Builtins whose `NAME=value` words assign shell variables that last: `export FILE=TODOS.md`. */
export const ASSIGNMENT_BUILTINS: ReadonlySet<string> = new Set(['export', 'declare', 'local', 'readonly', 'typeset'])

/**
 * What stands for a `$` that is text, not the start of a variable: one in single quotes, or after a backslash.
 * A private-use character, so that no word can hold it by chance. It is turned back into `$` wherever a word is
 * read again as code (a `-c` line, `eval`, a script) and in the path a refusal names.
 */
export const LITERAL_DOLLAR = '\uE000'

/** What stands for a `{` that is text (in quotes, or after a backslash), so that it is not read as the start of a brace expansion. Turned back into `{` where a word is read again as code. */
export const LITERAL_LEFT_BRACE = '\uE001'

/** What stands for a `}` that is text, like {@link LITERAL_LEFT_BRACE}. */
export const LITERAL_RIGHT_BRACE = '\uE002'

/** The redirection operators that open their target for writing. A file descriptor in front is not part of the operator. */
export const WRITING_OPERATORS: ReadonlySet<string> = new Set(['>', '>>', '>|', '&>', '&>>', '>&', '<>', '>!', '>>!', '>&!'])

/**
 * Commands that write every file operand they are given, each with the flags that take the next word
 * as their value (a reference file, a size), so that the value is not mistaken for a file.
 */
export const OPERAND_WRITERS: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>([
  ['tee', new Set<string>()],
  ['sponge', new Set<string>()],
  ['touch', new Set(['-r', '-t', '-d', '--reference', '--date'])],
  ['truncate', new Set(['-s', '-r', '--size', '--reference'])],
  ['ed', new Set<string>()],
  ['ex', new Set(['-c', '-S', '-u', '-t'])],
])

/** Programs that write the file their output flag names: the short flag letters and the long flag (`sort -o FILE`, `sort --output=FILE`). */
export const OUTPUT_FLAG_WRITERS: ReadonlyMap<string, { shortFlags: string; longFlag: string }> = new Map([
  ['sort', { shortFlags: 'o', longFlag: '--output' }],
  ['shuf', { shortFlags: 'o', longFlag: '--output' }],
])

/** Commands that copy, move or link their sources to a destination. `git mv` is read by the same rule. */
export const COPY_COMMANDS: ReadonlySet<string> = new Set(['cp', 'mv', 'ln', 'install', 'rsync'])

/** The PowerShell cmdlets and aliases that copy, move or rename (`cp` and `mv` are aliases there too, read as above). */
export const POWERSHELL_COPY_COMMANDS: ReadonlySet<string> = new Set([
  'copy',
  'move',
  'ren',
  'cpi',
  'mi',
  'rni',
  'copy-item',
  'move-item',
  'rename-item',
])

/** The flags of `cp`, `mv`, `ln` and `install` that take the next word as their value; `-t` is read on its own. */
export const COPY_FLAGS_WITH_VALUE: ReadonlySet<string> = new Set([
  '-S',
  '-m',
  '-o',
  '-g',
  '--suffix',
  '--mode',
  '--owner',
  '--group',
])

/**
 * The flags of rsync that take the next word as their value (a pattern, a shell, a file of names). Its `-o`, `-g` and
 * `-t` are switches, unlike those of `install` and `cp`.
 */
export const RSYNC_FLAGS_WITH_VALUE: ReadonlySet<string> = new Set([
  '-e',
  '--rsh',
  '-f',
  '--filter',
  '--exclude',
  '--include',
  '--exclude-from',
  '--include-from',
  '--files-from',
  '--log-file',
  '--rsync-path',
  '--backup-dir',
  '--suffix',
  '--partial-dir',
  '-T',
  '--temp-dir',
  '--timeout',
  '--bwlimit',
  '--chmod',
  '--chown',
  '--compare-dest',
  '--copy-dest',
  '--link-dest',
  '--port',
])

/** The PowerShell parameters that name the destination of a copy, move or rename. */
export const POWERSHELL_DESTINATION_PARAMETERS: ReadonlySet<string> = new Set(['-destination', '-newname'])

/** The methods of `gh api` that create or change what the endpoint names. */
export const GH_API_WRITING_METHODS: ReadonlySet<string> = new Set(['PUT', 'POST', 'PATCH'])

/** The flags of `gh api` that take the next word as their value and are neither the method nor a field. */
export const GH_API_FLAGS_WITH_VALUE: ReadonlySet<string> = new Set([
  '-H',
  '--header',
  '-q',
  '--jq',
  '-t',
  '--template',
  '--hostname',
  '-p',
  '--preview',
  '--cache',
])

/** The git subcommands whose `--output=FILE` saves their text to a file. */
export const GIT_OUTPUT_SUBCOMMANDS: ReadonlySet<string> = new Set([
  'diff',
  'log',
  'show',
  'diff-tree',
  'diff-index',
  'diff-files',
  'range-diff',
  'whatchanged',
])

/** Git's own flags (in front of the subcommand) that take the next word as their value. */
export const GIT_FLAGS_WITH_VALUE: ReadonlySet<string> = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--config-env',
  '--super-prefix',
])

/**
 * Programs that only run another program, each with the flags that take the next word as their value.
 * What they run is the command that is read.
 */
export const COMMAND_WRAPPERS: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>([
  ['sudo', new Set(['-u', '-g', '-h', '-p', '-C', '-D', '-R', '-r', '-t', '-T', '-U'])],
  ['doas', new Set(['-u', '-C'])],
  ['env', new Set(['-u', '-C', '-S'])],
  ['command', new Set<string>()],
  ['builtin', new Set<string>()],
  ['exec', new Set(['-a'])],
  ['nohup', new Set<string>()],
  ['nice', new Set(['-n'])],
  ['ionice', new Set(['-c', '-n', '-p', '-P'])],
  ['time', new Set(['-f', '-o'])],
  ['timeout', new Set(['-s', '-k'])],
  ['stdbuf', new Set(['-i', '-o', '-e'])],
  ['xargs', new Set(['-n', '-I', '-P', '-d', '-L', '-s', '-E', '-a'])],
  ['setsid', new Set<string>()],
  ['flock', new Set(['-w', '-E', '--timeout', '--conflict-exit-code'])],
])

/** How many operands a wrapper takes before the program it runs: `flock FILE program`. */
export const WRAPPER_OPERANDS: ReadonlyMap<string, number> = new Map([['flock', 1]])

/** Shell keywords that lead up to a command without running anything themselves. */
export const RESERVED_WORDS: ReadonlySet<string> = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{', '}'])

/** The length of time `timeout` is given first: `5`, `10s`, `1.5m`. */
export const DURATION_WORD = /^\d+(?:\.\d+)?[smhd]?$/

/**
 * Editors that rewrite their file operands in place when a flag says so, each with the flag letters
 * that take the rest of their word as a value (`-e` code, `-I` directory). Reading a cluster such as
 * `-pi.bak` stops at one of them, so `-Mstrict` is not read as `-i`.
 */
export const IN_PLACE_EDITORS: ReadonlyMap<string, string> = new Map([
  ['sed', 'efl'],
  ['gsed', 'efl'],
  ['perl', 'eEfFIMmxCdDV'],
  ['ruby', 'eEfFIrKxCdDV'],
])

/**
 * The flags of an in-place editor that take the next word as their value (a script, a program file, a variable),
 * which is not a file that the editor rewrites.
 */
export const IN_PLACE_FLAGS_WITH_VALUE: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>([
  ['sed', new Set(['-e', '-f', '-l', '--expression', '--file', '--line-length'])],
  ['gsed', new Set(['-e', '-f', '-l', '--expression', '--file', '--line-length'])],
  ['perl', new Set(['-e', '-E', '-I'])],
  ['ruby', new Set(['-e', '-I', '-r'])],
  ['awk', new Set(['-f', '-v', '-F', '-i', '--file', '--assign', '--field-separator', '--include'])],
  ['gawk', new Set(['-f', '-v', '-F', '-i', '--file', '--assign', '--field-separator', '--include'])],
])

/** The `awk` programs that rewrite files in place with `-i inplace`. */
export const AWK_COMMANDS: ReadonlySet<string> = new Set(['awk', 'gawk'])

/**
 * The output flag of the downloaders: the letter of its short form (alone or at the end of a cluster
 * such as `-sSLo`, or with its value attached as in `-ofile`) and its long form.
 */
export const DOWNLOAD_OUTPUT_FLAGS: ReadonlyMap<string, { shortFlagPattern: RegExp; longFlag: string }> = new Map([
  ['curl', { shortFlagPattern: /^-[A-Za-z]*?o([\s\S]*)$/, longFlag: '--output' }],
  ['wget', { shortFlagPattern: /^-[A-Za-z]*?O([\s\S]*)$/, longFlag: '--output-document' }],
])

/** Shells that run the text after `-c`, and the commands a heredoc or here-string feeds them. */
export const SHELL_INTERPRETERS: ReadonlySet<string> = new Set([
  'sh',
  'bash',
  'zsh',
  'dash',
  'ksh',
  'ash',
  'fish',
  'csh',
  'tcsh',
  'su',
])

/** The PowerShell programs, which run the text after `-Command`. */
export const POWERSHELL_INTERPRETERS: ReadonlySet<string> = new Set(['pwsh', 'powershell'])

/** The flags of a shell that take the next word as their value (an option name, a start-up file), which is not a script file. */
export const SHELL_FLAGS_WITH_VALUE: ReadonlySet<string> = new Set(['-o', '+o', '-O', '+O', '--rcfile', '--init-file'])

/** The flags of `watch` that take the next word as their value; the words after them are the command it runs. */
export const WATCH_FLAGS_WITH_VALUE: ReadonlySet<string> = new Set(['-n', '--interval', '-w', '--differences'])

/** The fields of an MCP tool's input that hold a shell command line, compared like {@link MCP_PATH_FIELDS}. */
export const MCP_COMMAND_FIELDS: ReadonlySet<string> = new Set(['command', 'cmd', 'script', 'shellcommand'])

/** The flag of a PowerShell program that gives the rest of the words as its command. */
export const POWERSHELL_COMMAND_FLAG = /^-c(?:ommand)?$/i

/**
 * Programs that run code given in a word (`-c`, `-e`, `-r`, the program text of awk) or on standard
 * input. Their code is read for a write to a protected file.
 */
export const SCRIPT_INTERPRETERS = /^(?:python[\d.]*|pypy[\d.]*|node(?:js)?|deno|bun|tsx|ts-node|ruby|perl|php|lua(?:jit)?|[gmn]?awk|rscript|osascript)$/

/** A flag, or a cluster of flags, that ends in one that takes its code in the next word: `-c`, `-e`, `-pe`, `-lne`, `-r`, `-p`. */
export const CODE_FLAG_CLUSTER = /^-[A-Za-z]*[ceEpr]$/

/** The long flags of an interpreter that take its code in the next word: `node --eval CODE`, `php --run CODE`. */
export const LONG_CODE_FLAGS: ReadonlySet<string> = new Set(['--eval', '--print', '--run', '--command', '--exec'])

/** The flags of an interpreter whose next word is a library or loader file it runs first, which is not the script it runs. */
export const FLAGS_WITH_LIBRARY_FILE: ReadonlySet<string> = new Set(['-r', '--require', '--import', '--loader', '--experimental-loader', '-I', '--preload'])

/** A script file an interpreter is given: what follows it is the script's own arguments, not flags of the interpreter. */
export const SCRIPT_FILE_NAME = /\.(?:py|pyw|js|mjs|cjs|ts|tsx|jsx|rb|pl|pm|php|lua|r|sh|awk|scpt|applescript)$/i

/**
 * The flag at the start of a word that carries its code with it (`-eFile.write(…)`, `-pe'…'`, `-cprint(1)`,
 * `--eval=…`): the code starts after the first of `c`, `e`, `E` or `r`, which are the flags that take code.
 */
export const INLINE_CODE_FLAG_PREFIX = /^(?:-[A-Za-z]*?[ceEr]|--(?:eval|print|command)=)/

/** The programs whose script is their first operand when no `-e` or `-f` gives one: that operand is not a file they write. */
export const SCRIPT_OPERAND_PROGRAMS: ReadonlySet<string> = new Set(['sed', 'gsed', 'awk', 'gawk'])

/** The flags that give a sed script, which leaves every operand a file. */
export const SED_SCRIPT_FLAGS: ReadonlySet<string> = new Set(['-e', '-f', '--expression', '--file'])

/** The PowerShell programs that run the text they are given as a command line, and the cmd.exe ones: `iex`, `cmd /c`. */
export const POWERSHELL_EVAL_COMMANDS: ReadonlySet<string> = new Set(['iex', 'invoke-expression'])

/** The Windows command interpreters: they run the text after `/c` or `/k`. */
export const CMD_INTERPRETERS: ReadonlySet<string> = new Set(['cmd', 'cmd.exe'])

/** The PowerShell cmdlets (and aliases) that write the file their path parameter, or first positional word, names. */
export const POWERSHELL_WRITERS: ReadonlySet<string> = new Set([
  'out-file',
  'set-content',
  'sc',
  'add-content',
  'ac',
  'clear-content',
  'clc',
  'new-item',
  'ni',
  'tee-object',
  'export-csv',
  'export-clixml',
])

/** The PowerShell cmdlets (and aliases) that save a download to the file `-OutFile` names. */
export const POWERSHELL_DOWNLOADERS: ReadonlySet<string> = new Set([
  'invoke-webrequest',
  'iwr',
  'invoke-restmethod',
  'irm',
])

/** The PowerShell parameters whose value is a file the cmdlet writes. Compared in lower case, without the dash. */
export const POWERSHELL_PATH_PARAMETERS: ReadonlySet<string> = new Set([
  'path',
  'literalpath',
  'filepath',
  'name',
  'outfile',
  'pspath',
  'lp',
])

/** The PowerShell switches and flags of the writing cmdlets that take no value: an abbreviation that fits one of them is not a path parameter. */
export const POWERSHELL_SWITCH_PARAMETERS: ReadonlySet<string> = new Set([
  'passthru',
  'force',
  'nonewline',
  'append',
  'noclobber',
  'confirm',
  'whatif',
  'asbytestream',
  'raw',
  'usebasicparsing',
  'verbose',
  'debug',
  'recurse',
])

/** The PowerShell parameters whose value is something else (text to write, an encoding), so it is not read as a file. */
export const POWERSHELL_VALUE_PARAMETERS: ReadonlySet<string> = new Set([
  'value',
  'inputobject',
  'encoding',
  'itemtype',
  'type',
  'stream',
  'width',
  'delimiter',
  'filter',
  'include',
  'exclude',
  'credential',
  'uri',
  'headers',
  'body',
  'method',
  'contenttype',
  'useragent',
  'timeoutsec',
  'outvariable',
  'erroraction',
  'errorvariable',
  'warningaction',
  'warningvariable',
  'informationaction',
  'outbuffer',
  'pipelinevariable',
])

/**
 * curl's flags that take the next word as their value and name no file the download is saved to: a header, a body,
 * a user. What they hold (`-d '-o TODOS.md'`) is data, not a flag.
 */
export const CURL_FLAGS_WITH_VALUE: ReadonlySet<string> = new Set([
  '-d',
  '--data',
  '--data-raw',
  '--data-binary',
  '--data-urlencode',
  '--data-ascii',
  '-H',
  '--header',
  '-X',
  '--request',
  '-u',
  '--user',
  '-A',
  '--user-agent',
  '-e',
  '--referer',
  '-b',
  '--cookie',
  '-F',
  '--form',
  '--url',
  '-x',
  '--proxy',
  '-m',
  '--max-time',
  '--connect-timeout',
  '--retry',
  '-T',
  '--upload-file',
  '-w',
  '--write-out',
  '--json',
])

/**
 * The flags of curl whose value is a file curl writes besides the download: a cookie jar, a header dump, a trace.
 * The value is in the next word, or attached to the flag (`-Dfile`, `--dump-header=file`).
 */
export const CURL_SIDE_FILE_FLAGS: { shortFlags: string; longFlags: readonly string[] } = {
  shortFlags: 'cD',
  longFlags: ['--cookie-jar', '--dump-header', '--trace', '--trace-ascii', '--stderr'],
}

/** wget's flags that take the next word as their value and name no file the download is saved to (a directory, a header, a user). */
export const WGET_FLAGS_WITH_VALUE: ReadonlySet<string> = new Set([
  '-P',
  '--directory-prefix',
  '-e',
  '--execute',
  '-U',
  '--user-agent',
  '--header',
  '-t',
  '--tries',
  '-T',
  '--timeout',
  '-w',
  '--wait',
  '--user',
  '--password',
  '-i',
  '--input-file',
  '--post-data',
  '--post-file',
  '-B',
  '--base',
  '--referer',
])

/** The flags of wget whose value is a log file wget writes besides the download, read like {@link CURL_SIDE_FILE_FLAGS}. */
export const WGET_LOG_FILE_FLAGS: { shortFlags: string; longFlags: readonly string[] } = {
  shortFlags: 'oa',
  longFlags: ['--output-file', '--append-output'],
}

/** The wget flags that fetch nothing to save: `--spider` only checks that the URL is there. */
export const WGET_NO_DOWNLOAD_FLAGS: ReadonlySet<string> = new Set(['--spider'])

/** curl's long flags that save a download under the name the URL ends in; the short one, `-O`, is read in a cluster of flags. */
export const CURL_REMOTE_NAME_LONG_FLAGS: ReadonlySet<string> = new Set(['--remote-name', '--remote-name-all'])

/** The start of a URL: its scheme and host, which the name of the saved file does not include. */
export const URL_ORIGIN = /^[a-z][a-z0-9+.-]*:\/\/[^/]*/i

/** What starts a URL operand of curl and wget. */
export const URL_OPERAND = /^[a-z][a-z0-9+.-]*:\/\//i
