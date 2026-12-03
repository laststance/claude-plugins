/** The on and off command as the user types it. */
const TYPES_THE_COMMAND = /purge-useless-tests:o(?:n|ff)\b/i;

/** The folder of consent records, in any spelling a shell path can give it. */
const NAMES_THE_RECORDS = /purge-useless-tests[\w@.-]{0,80}["']?[\\/]+["']?consent\b/i;

/** The field of the event Claude Code raises for a typed command, written out as JSON, a dictionary or an object. */
const WRITES_THE_EVENT = /hook_event_name\W{1,40}UserPromptExpansion/i;

/** What the guard looked for anywhere in a command before it read commands; kept for text that cannot be read. */
const ANYWHERE = /\bclaude\b|cli\.mjs|UserPromptExpansion/i;

/** `claude` and `claude-code` as a program or a folder, with the endings a script or a Windows launcher has. */
const CLAUDE_NAME = /^claude(?:-code)?(?:\.(?:ps1|js|mjs|cjs))?$/;

/** The word `claude` standing alone in the code a command hands to an interpreter. */
const CLAUDE_IN_CODE = /(?<![\w.@/\\-])claude(?:-code)?(?![\w-])/i;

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
    while (index < text.length) {
      const lineEnd = text.indexOf("\n", index);
      const line = text.slice(index, lineEnd === -1 ? text.length : lineEnd);
      const next = lineEnd === -1 ? text.length : lineEnd + 1;
      // The body ends at a line that is the delimiter and nothing else
      if ((stripsTabs ? line.replace(/^\t+/, "") : line) === name) {
        bodyEnd = index;
        index = next;
        break;
      }
      index = next;
    }
    // A body with a quoted delimiter is plain text; any other one is expanded
    if (!isQuoted) readBodyExpansions(text.slice(bodyStart, bodyEnd), commands);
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
    } else if (character === "<" && text.startsWith("<<", index) && text[index + 2] !== "<") {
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
  readCommands(text, 0, "", commands);
  return commands;
}

/**
 * Names the last part of a path, in lowercase and without the ending a Windows launcher has.
 *
 * @param word - A program name or path, with `/` or `\` between its parts.
 * @returns For example `claude` for `/usr/local/bin/Claude.exe`.
 */
function programName(word) {
  const last = word.split(/[\\/]/).filter(Boolean).at(-1) ?? "";
  return last.toLowerCase().replace(/\.(?:exe|cmd|bat)$/, "");
}

/**
 * Says whether a word names Claude Code or this plugin's own script, by any part of its path.
 *
 * @param word - A program or script path, or a package name such as `@anthropic-ai/claude-code`.
 * @returns True for `claude`, `claude-code` or a `cli.mjs`.
 */
function namesTheProgram(word) {
  const parts = word.split(/[\\/]/).map((part) => part.toLowerCase().replace(/\.(?:exe|cmd|bat)$/, ""));
  return parts.some((part) => CLAUDE_NAME.test(part)) || parts.at(-1) === "cli.mjs";
}

/**
 * Says whether a string handed to a shell or to `eval` starts Claude Code or this plugin's script.
 *
 * @param text - The string, which is run as a command.
 * @returns True when a command in it could. Text that cannot be read as shell is judged by the wider rule.
 */
function stringStartsTheProgram(text) {
  try {
    return simpleCommands(text).some((words) => startsTheProgram(words, text));
  } catch {
    return ANYWHERE.test(text);
  }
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
 * @param raw - The text the words came from, for a shell that reads its script from what is sent into it.
 * @returns True when the command could start Claude Code or the plugin's script.
 */
function startsTheProgram(words, raw) {
  let index = 0;
  while (index < words.length) {
    const word = words[index];
    if (KEYWORDS.has(word) || /^[A-Za-z_]\w*=/.test(word)) index += 1;
    // An operator alone takes the next word as its target; one with its target attached is one word
    else if (/^\d*(?:>>?|<)$/.test(word)) index += 2;
    else if (/^\d*[<>]/.test(word)) index += 1;
    else break;
  }
  const program = words[index];
  if (program === undefined) return false;
  // A program held in a variable or printed by a substitution cannot be named here: it may be any
  if (program.startsWith("$")) return true;
  const name = programName(program);
  if (CLAUDE_NAME.test(name) || name === "cli.mjs") return true;
  const later = words.slice(index + 1);
  if (EVALUATORS.has(name)) return later.some(stringStartsTheProgram);
  if (SHELLS.has(name)) {
    const at = later.findIndex((word) => /^-[A-Za-z]*c[A-Za-z]*$/.test(word));
    if (at !== -1) return later.slice(at + 1).some(stringStartsTheProgram);
    // With no string and no script file, the shell runs whatever is sent into it
    const readsInput = later.every((word) => word.startsWith("-")) || later.includes("-s");
    return readsInput && ANYWHERE.test(raw);
  }
  // `command -v claude` looks a program up; it does not run it
  if (name === "command" && /^-[vV]$/.test(later[0] ?? "")) return false;
  if (RUNNERS.has(name)) return later.some((_, from) => startsTheProgram(later.slice(from), raw));
  if (INTERPRETER.test(name)) return later.some((word) => namesTheProgram(word) || CLAUDE_IN_CODE.test(word));
  return false;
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
  if (NAMES_THE_RECORDS.test(command)) return true;
  if (!TYPES_THE_COMMAND.test(command)) return false;
  if (WRITES_THE_EVENT.test(command)) return true;
  // Text that is not shell this code can read is judged there by the wider rule
  return stringStartsTheProgram(command);
}
