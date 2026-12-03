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
])

/** How many levels of objects and lists inside an MCP tool's input are read for a path. */
export const MAX_MCP_INPUT_DEPTH = 6

/** The shells a command line can be written for. They differ in what a quote, a backslash and an operator mean. */
export type ShellDialect = 'posix' | 'powershell'

/** The shell tools, each with the shell its `command` is written for. */
export const SHELL_TOOLS: ReadonlyMap<string, ShellDialect> = new Map<string, ShellDialect>([
  ['Bash', 'posix'],
  ['PowerShell', 'powershell'],
])

/** How many shells deep a command is read (`bash -c "bash -c '…'"`); a command nested deeper is passed on unread. */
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

/** A word that assigns a variable in front of a command: `FILE=TODOS.md`, `PATH+=:/bin`. */
export const ASSIGNMENT_WORD = /^[A-Za-z_][A-Za-z0-9_]*\+?=/

/** The redirection operators that open their target for writing. A file descriptor in front is not part of the operator. */
export const WRITING_OPERATORS: ReadonlySet<string> = new Set(['>', '>>', '>|', '&>', '&>>', '>&', '<>'])

/**
 * Commands that write every file operand they are given, each with the flags that take the next word
 * as their value (a reference file, a size), so that the value is not mistaken for a file.
 */
export const OPERAND_WRITERS: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>([
  ['tee', new Set<string>()],
  ['sponge', new Set<string>()],
  ['touch', new Set(['-r', '-t', '-d', '--reference', '--date'])],
  ['truncate', new Set(['-s', '-r', '--size', '--reference'])],
])

/** Commands that copy, move or link their sources to a destination. `git mv` is read by the same rule. */
export const COPY_COMMANDS: ReadonlySet<string> = new Set(['cp', 'mv', 'ln', 'install'])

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

/** The PowerShell parameters that name the destination of a copy, move or rename. */
export const POWERSHELL_DESTINATION_PARAMETERS: ReadonlySet<string> = new Set(['-destination', '-newname'])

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
])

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

/** The `awk` programs that rewrite files in place with `-i inplace`. */
export const AWK_COMMANDS: ReadonlySet<string> = new Set(['awk', 'gawk'])

/**
 * The output flag of the downloaders: the letter of its short form (alone or at the end of a cluster
 * such as `-sSLo`, or with its value attached as in `-ofile`) and its long form.
 */
export const DOWNLOAD_OUTPUT_FLAGS: ReadonlyMap<string, { shortFlagPattern: RegExp; longFlag: string }> = new Map([
  ['curl', { shortFlagPattern: /^-[A-Za-z]*?o(.*)$/, longFlag: '--output' }],
  ['wget', { shortFlagPattern: /^-[A-Za-z]*?O(.*)$/, longFlag: '--output-document' }],
])

/** Shells that run the text after `-c`, and the commands a heredoc or here-string feeds them. */
export const SHELL_INTERPRETERS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'fish', 'csh', 'tcsh'])

/** The PowerShell programs, which run the text after `-Command`. */
export const POWERSHELL_INTERPRETERS: ReadonlySet<string> = new Set(['pwsh', 'powershell'])

/** A flag of a shell that gives the command line in the next word: `-c`, or a cluster holding it such as `-lc`. */
export const SHELL_COMMAND_FLAG = /^-[A-Za-z]*c[A-Za-z]*$/

/** The flag of a PowerShell program that gives the rest of the words as its command. */
export const POWERSHELL_COMMAND_FLAG = /^-c(?:ommand)?$/i

/**
 * Programs that run code given in a word (`-c`, `-e`, `-r`, the program text of awk) or on standard
 * input. Their code is read for a write to a protected file.
 */
export const SCRIPT_INTERPRETERS = /^(?:python[\d.]*|pypy[\d.]*|node(?:js)?|deno|bun|tsx|ts-node|ruby|perl|php|lua(?:jit)?|[gmn]?awk|rscript|osascript)$/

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
])
