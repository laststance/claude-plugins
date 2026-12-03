/** The on and off command as the user types it. */
const TYPES_THE_COMMAND = /purge-useless-tests:(?:o(?:n|ff)\b|(?:o|of)[?*[$`{(]|[$`{(*?[])/i;

/** A whole word that is the command, with or without its slash: what a keystroke tool or a renamed program is given. */
const TYPED_WORD = /^\/?purge-useless-tests:o(?:n|ff)$/i;

/** The folder of consent records, in any spelling a shell path can give it. */
const NAMES_THE_RECORDS = /purge-useless-tests[\w@.-]{0,80}["']?[\\/]+["']?consent\b/i;

/** A word that is one part of a path: `consent`, `consent/x`, `data/consent`. */
const CONSENT_PATH_PART = /(?:^|[\\/])consent(?:[\\/]|$)/i;

/** Programs that make, move or delete files: a bare `consent` word they are given may be the folder of records. */
const WRITES_FILES = new Set(["cp", "mv", "rm", "touch", "mkdir", "tee", "ln", "dd", "install", "rsync", "truncate", "rmdir", "chmod"]);

/** The plugin's own code that writes the record of your word (`lib/consent.mjs`, `onUserPromptExpansion`), named in the code a command hands to an interpreter. */
const CONSENT_API = /(?<![\w-])consent\.mjs|\bonUserPromptExpansion\b/;

/** The field of the event Claude Code raises for a typed command, written out as JSON, a dictionary or an object. */
const WRITES_THE_EVENT = /hook_event_name\W{1,40}UserPromptExpansion/i;

/** What the guard looked for anywhere in a command before it read commands; kept for text that cannot be read. */
const ANYWHERE = /\bclaude\b|cli\.mjs|UserPromptExpansion/i;

/** `claude` and `claude-code` as a program or a folder, with the endings a script or a Windows launcher has. */
const CLAUDE_NAME = /^claude(?:-code|-agent-sdk|_agent_sdk)?(?:\.(?:ps1|js|mjs|cjs))?$/;

/** Programs that type the text they are given into a terminal or an application: the command typed in the user's own session is the user's. */
const KEYSTROKE_TOOLS = new Set(["tmux", "screen", "osascript", "xdotool", "wtype", "ydotool", "cliclick"]);

/** A word that stands for what is sent into the program: a here-string, a process substitution, the input as a file. */
const FEEDS_INPUT = (word) => word === "<<<" || word === "<()" || word === "/dev/stdin" || word.startsWith("/dev/fd/");

/**
 * `claude` started as a program in the code a command hands to an interpreter: `claude -p`, `claude /purge-...`,
 * `"claude", "-p"`. The word in prose (`Type it in Claude Code`) is not a start.
 */
const CLAUDE_AS_COMMAND = /(?<![\w.@-])claude(?:-code)?["'`,\s\[\]()]+(?:-[A-Za-z-]|\/purge-useless-tests|\\?["'`]\/purge-useless-tests)/i;

/** This plugin's own script or event, named in the code a command hands to an interpreter. */
const PLUGIN_IN_CODE = /cli\.mjs|UserPromptExpansion/;

/** The word `claude` standing alone in the code a command hands to an interpreter. */
const CLAUDE_IN_CODE = /(?<![\w.@-])claude(?:-code)?(?![\w-]|\.md\b|\.ai\b|[\\/])/i;

/** Words that open a command without being one: `if x; then claude ...`, `! claude ...`. */
const KEYWORDS = new Set(["!", "{", "}", "if", "then", "else", "elif", "while", "until", "do", "coproc"]);

/** Shells, which run a string given to them as a command. */
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "ash", "fish", "csh", "tcsh"]);

/** Programs that run another program named in their later words (`sudo claude`, `xargs claude`, `npx claude`). */
const RUNNERS = new Set([
  ...["sudo", "doas", "env", "command", "exec", "nohup", "time", "timeout", "nice", "ionice", "setsid", "stdbuf"],
  ...["xargs", "watch", "builtin", "chroot", "unbuffer", "caffeinate", "script", "arch", "npx", "bunx", "pnpx"],
  ...["pnpm", "npm", "yarn", "uvx", "pipx", "dlx", "wsl", "start", "start-process", "invoke-command", "icm"],
]);

/** Commands that run a string they are given as a command: `eval` in a shell, `Invoke-Expression` in PowerShell. */
const EVALUATORS = new Set(["eval", "invoke-expression", "iex"]);

/** Interpreters, which run a script or code that may start Claude Code. */
const INTERPRETER = /^(?:node(?:js)?|bun|deno|tsx|python[\d.]*|ruby|perl|php|lua|osascript|pwsh|powershell|cmd)$/;

/**
 * Programs that only take their words as text, or as files to read, and never run one: `git commit -m`,
 * `gh pr create --body`, `grep`, `echo`. Any other program may run a word it is given (`ssh host claude`,
 * `tmux new 'claude'`, `docker run image claude`, `find -exec claude`, `parallel claude`), so a later word that
 * names Claude Code makes it a start.
 */
const TEXT_ONLY = new Set([
  ...["git", "gh", "glab", "grep", "egrep", "fgrep", "echo", "printf", "cat", "tee", "head", "tail", "less", "more"],
  ...["ls", "cp", "mv", "rm", "touch", "mkdir", "jq", "wc", "sort", "uniq", "diff", "cut", "tr", "curl", "wget", "pbcopy", "pbpaste"],
  ...["test", "[", "true", "false", "read", "export", "cd", "pwd", "basename", "dirname", "realpath", "stat", "file", "which", "type", "date", "sleep"],
]);

/**
 * Options of `git`, `gh` and `glab` whose next word is text and nothing else: a message, a title, a body, a
 * trailer, a file the text is read from, or a pattern to search for. Any other word of these programs may be
 * run (`git bisect run claude`, `git rebase -x 'claude'`, `git -c core.pager='claude' log`, an alias).
 */
const INERT_OPTIONS = new Set(["-m", "-am", "--message", "-F", "--file", "-b", "--body", "-t", "--title", "--trailer", "--grep", "-S", "-G", "--author", "--notes", "--subject"]);

/** The same options written with their value attached: `--message=text`, `--body=text`. */
const INERT_OPTION_WITH_VALUE = /^--(?:message|file|body|title|trailer|grep|author|notes|subject)=/;

/** Programs that search text; `--pre` and `--pager` make them run a program. */
const SEARCHERS = new Set(["rg", "ag", "ack"]);

/** The native installer's binary: `~/.local/share/claude/versions/2.1.300`, named by its version. */
const CLAUDE_VERSIONED = /[\\/]claude[\\/]versions[\\/]/i;

/** A Windows path to `claude`, as an unquoted word of PowerShell: its backslashes are not the escapes a shell would read. */
const CLAUDE_WINDOWS_PATH = /\\claude(?:-code)?(?:\.(?:exe|cmd|bat|ps1))?(?![\w-])/i;

/** Most words one simple command may have before it is read as a start: a longer one is refused. */
const MAX_WORDS = 400;

/** Most commands and strings one guard check may read before the text is refused: nesting must not use up the hook's time. */
const MAX_WORK = 20000;

/** Commands read so far by the check at hand, and what each string of shell text was judged to be. */
let work = 0;
const judged = new Map();

/**
 * Reads quoted text inside double quotes, running the substitutions it holds.
 *
 * @param text - The command.
 * @param from - Index just after the opening quote.
 * @param commands - Receives the commands that `$(...)` and backticks inside the text run.
 * @returns The text with its quotes removed, and the index just after the closing quote.
 * @throws SyntaxError when the quote never closes.
 */
function readDoubleQuoted(text, from, commands) {
  let out = "";
  let index = from;
  while (index < text.length) {
    const character = text[index];
    if (character === '"') return { text: out, end: index + 1 };
    if (character === "\\") {
      const next = text[index + 1] ?? "";
      // Inside double quotes a backslash quotes only these four characters, and joins lines
      if (next === "$" || next === "`" || next === '"' || next === "\\") {
        out += next;
        index += 2;
      } else if (next === "\n") index += 2;
      else {
        out += character;
        index += 1;
      }
    } else if (character === "$" && text.startsWith("$((", index)) {
      index = readArithmetic(text, index + 3, commands);
      out += "$(())";
    } else if (character === "$" && text[index + 1] === "(") {
      index = readCommands(text, index + 2, ")", commands);
      out += "$()";
    } else if (character === "`") {
      index = readCommands(text, index + 1, "`", commands);
      out += "$()";
    } else {
      out += character;
      index += 1;
    }
  }
  throw new SyntaxError("a quote never closes");
}

/**
 * Finds the commands that an unquoted here-document body runs: only `$(...)` and backticks do.
 *
 * @param body - Text between the here-document's line and its delimiter.
 * @param commands - Receives the commands found.
 */
function readBodyExpansions(body, commands) {
  for (let index = 0; index < body.length; index += 1) {
    if (body[index] === "\\") index += 1;
    else if (body.startsWith("$(", index)) index = readCommands(body, index + 2, ")", commands) - 1;
    else if (body[index] === "`") index = readCommands(body, index + 1, "`", commands) - 1;
  }
}

/**
 * Skips the bodies of the here-documents opened on the line that just ended.
 *
 * @param text - The command.
 * @param from - Index of the first line after the one that opened them.
 * @param pending - The here-documents to close, in the order they were opened; emptied.
 * @param commands - Receives the commands an unquoted body runs.
 * @returns Index of the first line after the last body.
 */
function skipHeredocBodies(text, from, pending, commands) {
  let index = from;
  for (const { name, isQuoted, stripsTabs } of pending.splice(0)) {
    const bodyStart = index;
    let bodyEnd = text.length;
    let isClosed = false;
    while (index < text.length) {
      const lineEnd = text.indexOf("\n", index);
      const line = text.slice(index, lineEnd === -1 ? text.length : lineEnd);
      const next = lineEnd === -1 ? text.length : lineEnd + 1;
      // The body ends at a line that is the delimiter and nothing else (a carriage return of a Windows line ending is not part of it)
      if ((stripsTabs ? line.replace(/^\t+/, "") : line).replace(/\r$/, "") === name) {
        bodyEnd = index;
        index = next;
        isClosed = true;
        break;
      }
      index = next;
    }
    // A body that never ends hides the rest of the text: it is not read as shell
    if (!isClosed) throw new SyntaxError("a here-document never ends");
    const body = text.slice(bodyStart, bodyEnd);
    // The text of every body is kept: a script written by a here-document may be run by another command of the text
    commands.bodies?.push(body);
    // A body with a quoted delimiter is plain text; any other one is expanded
    if (!isQuoted) readBodyExpansions(body, commands);
  }
  return index;
}

/**
 * Reads the here-document operator at an index.
 *
 * @param text - The command.
 * @param from - Index of the first `<` of `<<`.
 * @returns The here-document (`name`, whether its delimiter was quoted, whether leading tabs are ignored) and the index after its delimiter.
 * @throws SyntaxError when a quote in the delimiter never closes.
 */
function readHeredocOperator(text, from) {
  let index = from + 2;
  const stripsTabs = text[index] === "-";
  if (stripsTabs) index += 1;
  while (text[index] === " " || text[index] === "\t") index += 1;
  let name = "";
  let isQuoted = false;
  while (index < text.length && !/[\s;&|<>()]/.test(text[index])) {
    const character = text[index];
    if (character === "'" || character === '"') {
      const end = text.indexOf(character, index + 1);
      if (end === -1) throw new SyntaxError("a quote never closes");
      name += text.slice(index + 1, end);
      index = end + 1;
      isQuoted = true;
    } else if (character === "\\") {
      name += text[index + 1] ?? "";
      index += 2;
      isQuoted = true;
    } else {
      name += character;
      index += 1;
    }
  }
  return { heredoc: { name, isQuoted, stripsTabs }, end: index };
}

/**
 * Reads an arithmetic expression, `((...))` or `$((...))`, where `<<` is a shift and not a here-document.
 *
 * @param text - The command.
 * @param from - Index just after the opening `((`.
 * @param commands - Receives the commands that `$(...)` inside the expression runs, and the expression itself
 *   as one command, so that text which is really a subshell (`$((claude -p x))`) is still read as one.
 * @returns The index just after the closing `))`.
 * @throws SyntaxError when the expression never closes.
 */
function readArithmetic(text, from, commands) {
  let depth = 0;
  let index = from;
  while (index < text.length) {
    if (text.startsWith("$(", index) && !text.startsWith("$((", index)) {
      index = readCommands(text, index + 2, ")", commands);
    } else if (text[index] === "(") {
      depth += 1;
      index += 1;
    } else if (text[index] === ")") {
      if (depth === 0) {
        if (text[index + 1] !== ")") throw new SyntaxError("an arithmetic expression never closes");
        commands.push(text.slice(from, index).trim().split(/\s+/).filter(Boolean));
        return index + 2;
      }
      depth -= 1;
      index += 1;
    } else index += 1;
  }
  throw new SyntaxError("an arithmetic expression never closes");
}

/**
 * Reads shell text up to a closing character, collecting every simple command in it.
 *
 * Exists so the guard can tell a program that is run from a word that is only written: quoted text,
 * here-document bodies and comments hold words, not commands. `$(...)`, backticks, subshells and
 * pipelines each give commands of their own. It is no shell: it reads what the guard needs and
 * throws on anything it cannot close, so the caller can fall back to the strict rule.
 * Called by {@link simpleCommands} and, for a substitution, by itself.
 *
 * @param text - The command.
 * @param start - Index to start reading at.
 * @param closer - `)` or a backtick to stop at (just after it), or an empty string to read to the end.
 * @param commands - Receives each simple command as a list of words with their quotes removed.
 * @returns The index just after the closer, or the length of the text.
 * @throws SyntaxError when a quote or a substitution never closes.
 */
function readCommands(text, start, closer, commands) {
  let words = [];
  let word = "";
  let isWord = false;
  let depth = 0;
  const heredocs = [];
  let index = start;
  const endWord = () => {
    if (isWord) words.push(word);
    word = "";
    isWord = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };

  while (index < text.length) {
    const character = text[index];
    if (character === closer && depth === 0) {
      endCommand();
      return index + 1;
    }
    if (character === "\\") {
      // A backslash before a line break joins the lines; before anything else it quotes that character
      if (text[index + 1] !== "\n") {
        word += text[index + 1] ?? "";
        isWord = true;
      }
      index += 2;
    } else if (character === "'") {
      const end = text.indexOf("'", index + 1);
      if (end === -1) throw new SyntaxError("a quote never closes");
      word += text.slice(index + 1, end);
      isWord = true;
      index = end + 1;
    } else if (character === '"') {
      const quoted = readDoubleQuoted(text, index + 1, commands);
      word += quoted.text;
      isWord = true;
      index = quoted.end;
    } else if (character === "$" && text.startsWith("$((", index)) {
      index = readArithmetic(text, index + 3, commands);
      word += "$(())";
      isWord = true;
    } else if (character === "$" && text[index + 1] === "(") {
      // What a substitution prints is not known here: its place in the word is marked
      index = readCommands(text, index + 2, ")", commands);
      word += "$()";
      isWord = true;
    } else if (character === "`") {
      index = readCommands(text, index + 1, "`", commands);
      word += "$()";
      isWord = true;
    } else if (character === "\n") {
      endCommand();
      index = skipHeredocBodies(text, index + 1, heredocs, commands);
    } else if (character === " " || character === "\t" || character === "\r") {
      // A carriage return, as in a command written with Windows line endings, also ends a word
      endWord();
      index += 1;
    } else if (character === ";" || character === "&" || character === "|") {
      endCommand();
      index += 1;
    } else if (character === "(" && !isWord && words.length === 0 && text.startsWith("((", index)) {
      // `(( x << 2 ))` at the start of a command is arithmetic, which has no here-documents
      index = readArithmetic(text, index + 2, commands);
    } else if (character === "(") {
      endCommand();
      depth += 1;
      index += 1;
    } else if (character === ")") {
      endCommand();
      depth = Math.max(0, depth - 1);
      index += 1;
    } else if (character === "#" && !isWord) {
      // A comment runs to the end of the line
      const end = text.indexOf("\n", index);
      index = end === -1 ? text.length : end;
    } else if ((character === "<" || character === ">") && text[index + 1] === "(") {
      // A process substitution: a command whose output (or input) stands in as a file
      index = readCommands(text, index + 2, ")", commands);
      word += character === "<" ? "<()" : ">()";
      isWord = true;
    } else if (character === "<" && text.startsWith("<<<", index)) {
      // A here-string hands one word to the command as its input; it opens no here-document. The operator
      // stays among the words, so that a shell or an interpreter given one is known to read its code from it
      endWord();
      words.push("<<<");
      index += 3;
    } else if (character === "<" && text.startsWith("<<", index)) {
      endWord();
      const operator = readHeredocOperator(text, index);
      heredocs.push(operator.heredoc);
      index = operator.end;
    } else {
      word += character;
      isWord = true;
      index += 1;
    }
  }
  if (closer !== "") throw new SyntaxError("a substitution never closes");
  endCommand();
  return index;
}

/**
 * Lists the simple commands in shell text, each as its words with quotes removed.
 *
 * @param text - A shell command, possibly several lines long.
 * @returns The commands of the text and of every substitution inside it.
 * @throws SyntaxError when the text has a quote or a substitution that never closes.
 */
function simpleCommands(text) {
  const commands = [];
  // The bodies of the here-documents, which are text and not commands unless a script is made of them
  commands.bodies = [];
  readCommands(text, 0, "", commands);
  return commands;
}

/**
 * Names the last part of a path, in lowercase and without the ending a Windows launcher has.
 *
 * @param word - A program name or path, with `/` or `\` between its parts.
 * @returns For example `claude` for `/usr/local/bin/Claude.exe`, and `claude-code` for `@anthropic-ai/claude-code@2.1.335`.
 */
function programName(word) {
  const last = word.split(/[\\/]/).filter(Boolean).at(-1) ?? "";
  // A package is named with a version or a tag after it: `claude-code@2.1.335`, `claude-code@latest`
  return last.toLowerCase().replace(/@[^@]*$/, "").replace(/\.(?:exe|cmd|bat)$/, "");
}

/**
 * Says whether a word is the program `claude` or this plugin's script, by the last part of its path.
 *
 * @param word - A word of a command.
 * @returns True for `claude`, `/usr/local/bin/claude` and `claude.exe`, not for `/home/me/claude/notes`.
 */
function isTheProgram(word) {
  const name = programName(word);
  return CLAUDE_NAME.test(name) || name === "cli.mjs" || CLAUDE_VERSIONED.test(word);
}

/**
 * Says whether a word names Claude Code or this plugin's own script, by any part of its path.
 *
 * @param word - A program or script path, or a package name such as `@anthropic-ai/claude-code`.
 * @returns True for `claude`, `claude-code` or a `cli.mjs`.
 */
function namesTheProgram(word) {
  const parts = word.split(/[\\/]/).map((part) => part.toLowerCase().replace(/@[^@]*$/, "").replace(/\.(?:exe|cmd|bat)$/, ""));
  return parts.some((part) => CLAUDE_NAME.test(part)) || parts.at(-1) === "cli.mjs";
}

/**
 * Says whether a string handed to a shell or to `eval` starts Claude Code or this plugin's script.
 *
 * @param text - The string, which is run as a command.
 * @returns True when a command in it could. Text that cannot be read as shell is judged by the wider rule.
 */
function stringStartsTheProgram(text) {
  // A string met again (a runner's words are tried from several places) keeps its first answer; one that is being read counts as no start
  if (judged.has(text)) return judged.get(text);
  judged.set(text, false);
  let answer;
  try {
    const commands = simpleCommands(text);
    // A script written by a here-document, by echo or printf, or a copy of the binary, and run by another command of the same text
    answer =
      commands.some((words) => startsTheProgram(words, text)) ||
      (commands.some(runsAFile) && (commands.bodies.some(stringStartsTheProgram) || commands.some(writesTheProgram)));
  } catch {
    answer = ANYWHERE.test(text);
  }
  judged.set(text, answer);
  return answer;
}

/**
 * Finds the word that names the program of a simple command, after variable assignments,
 * redirections and the words that open a command.
 *
 * @param words - The command's words with quotes removed.
 * @returns The index of the program word, or the number of words when there is none.
 */
function commandWord(words) {
  let index = 0;
  while (index < words.length) {
    const word = words[index];
    if (KEYWORDS.has(word) || /^[A-Za-z_]\w*=/.test(word)) index += 1;
    // An operator alone takes the next word as its target; one with its target attached is one word
    else if (/^\d*(?:>>?|<)$/.test(word)) index += 2;
    else if (/^\d*[<>]/.test(word)) index += 1;
    else break;
  }
  return index;
}

/**
 * Says whether a simple command carries the start of Claude Code as text or looks the program up, as the first half of
 * `echo 'claude -p ...' > f && sh f` or `cp "$(command -v claude)" c; ./c -p ...`.
 *
 * @param words - The command's words with quotes removed.
 * @returns True when a word starts claude as a program, or the command looks `claude` up.
 */
function writesTheProgram(words) {
  const name = programName(words[commandWord(words)] ?? "");
  if (["which", "command", "type", "whereis"].includes(name)) return words.slice(commandWord(words) + 1).some(isTheProgram);
  return words.slice(1).some((word) => CLAUDE_AS_COMMAND.test(word));
}

/**
 * Says whether a simple command runs a file: a path, `source`, or a shell or an interpreter given a script.
 *
 * @param words - The command's words with quotes removed.
 * @returns True when a file written earlier in the same text could be what it runs.
 */
function runsAFile(words) {
  const program = words[commandWord(words)];
  if (program === undefined) return false;
  if (/^(?:\.\.?\/|\/|~)/.test(program)) return true;
  const name = programName(program);
  const later = words.slice(commandWord(words) + 1);
  if (name === "source" || name === ".") return true;
  if (!SHELLS.has(name) && !INTERPRETER.test(name)) return false;
  // `-c` takes its code from the text; any other word that is no flag is a script file
  return !later.some((word) => /^-[A-Za-z]*c[A-Za-z]*$/.test(word)) && later.some((word) => !word.startsWith("-"));
}

/**
 * Says whether one simple command starts Claude Code or this plugin's script.
 *
 * Looks at the command word, after variable assignments, redirections and the words that open a
 * command. A program that runs another one (`sudo`, `env`, `xargs`, `npx`) hands over: each of its
 * later words may start a command. A shell runs its `-c` string, or the text sent into it; an
 * interpreter runs a script or code that may start Claude Code. A program that only takes the word
 * `claude` as text (`git commit -m`, `grep`, `gh pr create`) does not run it.
 *
 * @param words - The command's words with quotes removed.
 * @param raw - The text the words came from, for a program that reads its script from what is sent into it.
 * @param mayHandOver - False for a command met while scanning the words a runner hands over: that scan
 *   already tries every later word as a start, so a runner met there need not try them again (which
 *   would make the work grow as 2 to the number of runner words).
 * @returns True when the command could start Claude Code or the plugin's script.
 */
function startsTheProgram(words, raw, mayHandOver = true) {
  // A command this long, or text that takes this much reading, is not one anybody types by hand: refused
  work += 1;
  if (words.length > MAX_WORDS || work > MAX_WORK) return true;
  const index = commandWord(words);
  // A variable the program is given (`GIT_PAGER='claude -p ...' git log`) may be run by it
  if (words.slice(0, index).some((word) => /^[A-Za-z_]\w*=/.test(word) && CLAUDE_IN_CODE.test(word.slice(word.indexOf("=") + 1)))) return true;
  const program = words[index];
  if (program === undefined) return false;
  // A program held in a variable or printed by a substitution cannot be named here: it may be any
  if (program.startsWith("$")) return true;
  const name = programName(program);
  if (CLAUDE_NAME.test(name) || name === "cli.mjs" || CLAUDE_VERSIONED.test(program)) return true;
  const later = words.slice(index + 1);
  if (EVALUATORS.has(name)) return later.some(stringStartsTheProgram);
  // A program that types the command into the user's own session or terminal
  if (KEYSTROKE_TOOLS.has(name) && later.some((word) => TYPES_THE_COMMAND.test(word))) return true;
  // With no string and no script file, a shell or an interpreter runs whatever is sent into it (a here-document, a pipe, a here-string)
  const readsInput = later.every((word) => word.startsWith("-")) || later.includes("-s") || later.some(FEEDS_INPUT);
  if (SHELLS.has(name)) {
    const at = later.findIndex((word) => /^-[A-Za-z]*c[A-Za-z]*$/.test(word));
    if (at !== -1) return later.slice(at + 1).some(stringStartsTheProgram);
    return readsInput && ANYWHERE.test(raw);
  }
  // `source <(...)` runs what the substitution prints
  if ((name === "source" || name === ".") && later.some(FEEDS_INPUT)) return ANYWHERE.test(raw);
  // `command -v claude` looks a program up; it does not run it
  if (name === "command" && /^-[vV]$/.test(later[0] ?? "")) return false;
  if (RUNNERS.has(name)) {
    // A word with spaces in it may be a whole command line that the runner hands to a shell (`watch 'claude -p ...'`)
    if (later.some((word) => /\s/.test(word) && stringStartsTheProgram(word))) return true;
    return mayHandOver && later.some((_, from) => startsTheProgram(later.slice(from), raw, false));
  }
  if (INTERPRETER.test(name)) {
    if (later.some((word) => namesTheProgram(word) || CLAUDE_AS_COMMAND.test(word) || PLUGIN_IN_CODE.test(word) || CONSENT_API.test(word))) return true;
    // Code sent into the interpreter: prose that only says the word claude (a script that edits the documentation) is not a start
    return readsInput && (CLAUDE_AS_COMMAND.test(raw) || PLUGIN_IN_CODE.test(raw) || CONSENT_API.test(raw));
  }
  // `git` and `gh` take the words of a message, a title, a body or a search as text; every other word may be run (`bisect run`, `rebase -x`, `-c core.pager=`, an alias)
  if (name === "git" || name === "gh" || name === "glab") {
    const rest = later.filter((word, at) => !INERT_OPTIONS.has(word) && !INERT_OPTION_WITH_VALUE.test(word) && !(at > 0 && INERT_OPTIONS.has(later[at - 1])));
    return rest.some((word) => isTheProgram(word) || CLAUDE_IN_CODE.test(word));
  }
  if (SEARCHERS.has(name)) return later.some((word) => /^--(?:pre|pager)(?:=|$)/.test(word)) && later.some((word) => isTheProgram(word) || CLAUDE_IN_CODE.test(word));
  if (TEXT_ONLY.has(name)) return false;
  // Any other program may run a word it is given: a word that is the program, or a command line that starts it; and one that is given the command itself to type
  return later.some((word) => isTheProgram(word) || CLAUDE_IN_CODE.test(word) || TYPED_WORD.test(word));
}

/**
 * Takes out of a shell text what may expand to nothing, so that a name spliced with it reads as it will be run:
 * `o${E}n`, `o$(true)n`, `` o`true`n `` and `o{n,}` are `on`.
 *
 * @param text - A shell command.
 * @returns The text without `${...}`, `$(...)` and backtick substitutions, and with each brace list read as its first alternative.
 */
function collapsed(text) {
  return text
    .replace(/\$\{[^}]{0,200}\}/g, "")
    .replace(/\$\([^)]{0,200}\)/g, "")
    .replace(/`[^`]{0,200}`/g, "")
    .replace(/\{([^{},]{0,60})(?:,[^{}]{0,200})?\}/g, "$1");
}

/**
 * Joins the words of a shell text with their quotes and escapes removed.
 *
 * @param text - A shell command.
 * @returns The words, joined by spaces; the text itself when it cannot be read as shell.
 */
function unquoted(text) {
  try {
    return simpleCommands(text).flat().join(" ");
  } catch {
    return text;
  }
}

/**
 * Says whether an interpreter or a shell is given the plugin's own code that writes the record of your word.
 *
 * @param command - A shell command.
 * @returns True when the code an interpreter runs (its `-e` text, a here-document, a pipe) names `consent.mjs`, `turnOn`, `turnOff` or `onUserPromptExpansion`.
 */
function runsConsentCode(command) {
  if (!CONSENT_API.test(command)) return false;
  try {
    const commands = simpleCommands(command);
    return commands.some((words) => {
      const index = commandWord(words);
      const name = programName(words[index] ?? "");
      if (!INTERPRETER.test(name) && !SHELLS.has(name)) return false;
      const later = words.slice(index + 1);
      // A syntax check reads the file and runs nothing
      if (later.includes("--check")) return false;
      if (later.some((word) => CONSENT_API.test(word))) return true;
      // Code sent into the interpreter is in a here-document body, not among the words
      return later.every((word) => word.startsWith("-") || FEEDS_INPUT(word)) && commands.bodies.some((body) => CONSENT_API.test(body));
    });
  } catch {
    return true;
  }
}

/**
 * Says whether a command has a word that is a path part named `consent`, outside the text of a message.
 *
 * @param command - A shell command.
 * @returns True when a word of the command is, or ends in, the plugin's folder of records. Text that cannot be read as shell is judged on its raw words.
 */
function namesConsentFolder(command) {
  try {
    const commands = simpleCommands(command);
    // The plugin's folder is named by a path (`cd /data/purge-useless-tests-inline`), not by a word in a message or an argument
    if (!commands.some((words) => words.some((word) => /purge-useless-tests/i.test(word) && /[\\/]/.test(word)))) return false;
    return commands.some((words) => {
      const name = programName(words[commandWord(words)] ?? "");
      return words.some((word, at) => {
        if (!CONSENT_PATH_PART.test(word)) return false;
        // A word with a slash in it is a path; a bare `consent` is the folder only where a file is written or made
        if (/[\\/]/.test(word)) return true;
        return WRITES_FILES.has(name) || /^\d*>>?$/.test(words[at - 1] ?? "");
      });
    });
  } catch {
    return /(?:^|[\s"'\\/])consent(?:[\s"'\\/]|$)/i.test(command);
  }
}

/**
 * Says whether a shell command could turn the plugin on or off in the user's place.
 *
 * Exists because only the user may give that word. A command is refused when it names the on or
 * off command and also starts Claude Code or the plugin's own script (the way to type it, or to
 * hand the hook an event that says it was typed), or writes down such an event, or names the
 * folder of consent records. A command that only mentions these words (a commit message with a
 * `Claude-Session` trailer, a pull request body with a claude.ai link, a search for the name in a
 * folder called `.claude`) is left alone. Text that cannot be read as shell is judged by the
 * strict rule that looks for the words anywhere. Best-effort: it is a guard against an eager
 * agent, not against one that writes its commands to defeat it. Runs on PreToolUse for Bash and
 * PowerShell; called by `onPreToolUse`.
 *
 * @param command - The `command` of a shell tool call.
 * @returns True when the call must be refused.
 *
 * @example
 * ```js
 * isForgery('claude -p "/purge-useless-tests:on"'); // true
 * isForgery('git commit -m "mention /purge-useless-tests:on" -m "Co-Authored-By: Claude"'); // false
 * ```
 */
export function isForgery(command) {
  const plain = command
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    // The escapes of Bash's $'...' quoting
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(Number.parseInt(octal, 8)));
  // A PowerShell backtick escapes the next character: `:`on` is `:on`
  const withoutBackticks = plain.replaceAll("`", "");
  // A substitution or a brace list spliced into a name may be empty (`o${E}n`): the text without them is read as well
  const squeezed = collapsed(plain);
  if (NAMES_THE_RECORDS.test(command) || NAMES_THE_RECORDS.test(squeezed)) return true;
  // The plugin's own code that writes the record, run by an interpreter: no command name is needed for that
  if (runsConsentCode(command)) return true;
  // The folder of records written with a `cd` in between names the plugin's data folder and a path part `consent`
  if ((/purge-useless-tests/i.test(command) && namesConsentFolder(command)) || (/purge-useless-tests/i.test(squeezed) && namesConsentFolder(squeezed))) return true;
  // The words as a shell reads them, with the quotes, the escapes and the JSON escapes taken out: `/purge-useless-tests:o''n` is the command
  const texts = [command, plain, withoutBackticks, squeezed];
  if (!texts.some((text) => TYPES_THE_COMMAND.test(text)) && !TYPES_THE_COMMAND.test(unquoted(plain)) && !TYPES_THE_COMMAND.test(unquoted(squeezed))) return false;
  if (texts.some((text) => WRITES_THE_EVENT.test(text))) return true;
  // The reader takes the backslashes of an unquoted Windows path for escapes, which loses the program's name
  if (CLAUDE_WINDOWS_PATH.test(command)) return true;
  // Text that is not shell this code can read is judged there by the wider rule
  work = 0;
  judged.clear();
  return [plain, withoutBackticks, squeezed].some((text, at, all) => all.indexOf(text) === at && stringStartsTheProgram(text));
}
