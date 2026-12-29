# syntax-highlight

A Claude Code mod that syntax-highlights the commands Claude runs **and what they print**, using your editor's colour theme and TextMate grammars. Markdown files, JSON, diffs, `ls -l` listings, `grep -n` hits and `plutil -p` dumps come out coloured instead of plain grey-on-black, and so does a Markdown note an MCP tool returns.

![Claude runs cat, jq and grep; the commands and the Markdown, JSON and grep hits they print are coloured](docs/syntax-highlight.gif)

![Bash commands and their output, coloured](docs/syntax-highlight.png)

It is a fork of [syntax-cmd](https://github.com/Lucasbk38/claude-syntax-cmd) by Lucasbk38, which colours the commands; this fork adds the output. Everything syntax-cmd does is kept.

## Install

At the prompt of a Claude Code terminal session:

```text
/plugin install syntax-highlight --marketplace laststance/claude-plugins
```

From a shell:

```sh
claude plugin install syntax-highlight --marketplace laststance/claude-plugins
```

Requires `node` on the PATH and Claude Code 2.1.330 or later (tested with 2.1.330, 2.1.332, 2.1.335 and 2.1.358; the Command row and the MCP rows of 0.1.5 were checked on 2.1.350 too). Without `node` nothing can be coloured, and the mod says so once, in a toast.

**Coming from syntax-cmd?** Uninstall it (`claude plugin uninstall syntax-cmd@claude-syntax-cmd`): both mods redraw the same rows. Your edited `~/.claude/syntax-cmd/runners.json` is not read any more; copy it to `~/.claude/syntax-highlight/runners.json`.

## What gets coloured

**Commands** (the `Bash(...)` row), as syntax-cmd does: the shell, kept dim, and code inside it in its own language (`node -e`, `python -c`, heredocs, `cat > file.py <<EOF`). Claude can also show you a snippet in full colour with the `show_code` tool. The row is drawn in Claude Code's own layout: lines after the first, and the rows a long line wraps into, start under the bracket. It waits for its colours, at most 1.5 s, before it is first drawn, so a command taller than the screen is coloured from its first row; the command itself is not held. Why: [docs/adr/0005](docs/adr/0005-a-command-row-waits-for-its-colours.md).

**Output** (the block under the row, after `⎿`). Characters are never changed, only coloured. How a block is read:

- **A Language for the whole block**, from the command that printed it:
  - `cat`, `head`, `tail`, `bat` or `sed -n` of files: the files' language, from their extension. A file named through a variable the command sets once is read too: after `F=docs/guide.md`, `sed -n '1,40p' "$F"` is Markdown (`$F` and `${F}`; not a variable set twice or set from `$(…)`). A `for` loop's variable has the Language its files share, and `${F:-notes.md}` is read as `notes.md` when the command does not set `F`.
  - `jq`, `yq`, `gh api`: JSON or YAML.
  - `git diff`, `git show`, `git log -p`, `diff -u`: a diff. `git show HEAD:README.md` prints a file, so it has that file's language.
  - `curl` of a URL that ends in `.md`, `.json`, `.yaml`, `.yml`, `.xml`, `.html`, `.diff`, `.patch`, `.toml`, `.css`, `.js`, `.ts`, `.py` or `.sh`: that language, unless it prints headers (`-i`, `-I`, `-v`) or saves the file. A web page sent in the file's place is HTML.
  - A block of valid JSON from any other command, such as `curl` of an API: JSON.
  - A block that reads as Markdown from any other command (`curl`, `gh issue view`): Markdown. It reads as Markdown when it has a heading of level 2 or deeper (`## `) and one more mark: another heading, a code fence, a list item, `**bold**`, `` `code` `` or a link. Shell comments (`# …`) alone do not count.

  `cd`, `mkdir` and the like are skipped, so `cd docs && cat a.md` is Markdown. So is a command whose output a file takes (`cat a.md > b.md`). A command after `do`, `then`, `else` or `{` is read like any other. A pipeline is read through its filters, so `cat a.ts | head -40` is TypeScript.
- **Output shapes, line by line**, turned on by the programs in the command:

  | Command | Lines it colours |
  | --- | --- |
  | `ls -l` | mode, size, date, name (folders, links, executables); `total`; `folder:` headers |
  | `grep -n`, `rg` | `path:line:` and `line:` hits; with a context flag (`-A`, `-B`, `-C`, `--context`, `-3`), `path-line-` context and `--`. Only what the command's grep can print counts: after `grep ERROR app.log`, which prints neither, a line that opens with `12:30:45` stays as it is |
  | `plutil -p` | `"key" => value` pairs and `0 => value` items |
  | `git status` | `--short` status letters, `## branch...upstream`, `modified:` rows |
  | `wc` | counts and `total` |

  Inside a Language block only rows nothing else prints keep their shape: an `ls -l` row, a `path:12:` hit whose path has a `.` or `/` and no space, or that is in a file or folder the command grepped (so `Makefile:12:` stays in the Language unless the command grepped `Makefile`), the context rows beside such a hit that name the same file and the next line (`path-13-`, from `grep -A 1`), a `wc` row (a count padded to 8 columns, counts before a name with a `.` or `/` and no space or before a file the command gave `wc`, or `total`), a `git status --short` row of status letters and one path, `## branch...upstream`. So `wc -l *.md && cat README.md` colours both, while a heading (`## Usage`), a time (`09:30`), an indented number (`  3 items`), a line opening with status-like capitals (`MR 12 is merged`) or a frontmatter key ending in `:` stays in the Language.

A block is drawn as Claude Code draws it, coloured or not: the same indent, and when collapsed the same fold (`… +N lines (ctrl+o to expand)`). Claude Code's own rows under a block stay Claude Code's and are drawn below the coloured text, behind their own `⎿`: the "Shell cwd was reset" notice a command leaves after a `cd` out of the project, stderr, the diff of files a command changed, and images it viewed. The one exception is collapsed: the one-time note Claude Code adds under the first edit diff of a session is not drawn under a coloured block. Blocks with errors, interrupts or background tasks are left to Claude Code, and so are blocks holding terminal control codes (an ANSI colour) and expanded blocks too large to draw in one tree (some 5,000 short lines, or 100,000 characters). On the main screen, an expanded block that Claude Code drew before its colours were ready (as a resumed session does) stays as drawn when it is taller than the screen, its stderr rows counted, or has an edit diff or images under it, whose height only Claude Code knows: the screen cannot redraw the rows that scrolled off. A resumed session cannot have such a block coloured ahead of its first draw: Claude Code 2.1.335 draws the old rows before it loads mods, and nothing runs ahead of that draw. At session start the mod reads the conversation and starts colouring the newest twelve Bash calls in it, so a block that fits the screen is coloured at once when it is drawn, while one taller than the screen stays as Claude Code drew it even when its colours are ready ([#29](https://github.com/laststance/claude-plugins/issues/29), [docs/adr/0004](docs/adr/0004-resumed-transcripts-are-drawn-before-mods-can-colour-them.md)). Past 2,000 lines or 200 KB, the rest of a block is drawn without colour. A Command row that Claude Code drew before its colours were ready (the worker took longer than 1.5 s, or the session was resumed) is coloured afterwards in the same cells, but only when the whole row fits the main screen: a taller one stays as drawn. Of a resumed row that fits, the part that has already scrolled off the screen stays plain.

**Grouped calls.** Claude Code folds a run of reads and searches (`ls`, `cat`, `grep` and the like) into one line, and this mod unfolds it so every command is highlighted. Each of those rows shows its output under the command, coloured like any other: folded to three rows (and a long command to `collapsedLines`) as a collapsed result is, in full under ctrl+o and in verbose mode. Claude Code draws such a row itself, command and all, when the mod cannot draw it whole: a call that left a "Shell cwd was reset" notice, changed files or viewed images, printed nothing, failed or was interrupted. In fullscreen mode (`tui: fullscreen`) grouped rows show the command only; press ctrl+o to see their output: the ctrl+o transcript draws the same calls on their own, and Claude Code 2.1.335 gives a row's render event nothing that tells that view from the main one ([#30](https://github.com/laststance/claude-plugins/issues/30)). Why: [docs/adr/0003](docs/adr/0003-grouped-rows-draw-their-output.md).

**MCP rows.** A Markdown note an MCP tool returns (a memory note, a documentation page) is coloured under the row Claude Code draws for the call (`notes - read_note (MCP)(name: "task")`). It reads as Markdown by the rule above, and every line is kept, blank ones too. This holds in a group Claude Code draws expanded (Verbose output, ctrl+o) on the main screen, for a result of one text block. Everything else is drawn by Claude Code as before: a JSON result (Claude Code re-indents it), a result of several blocks or with an image, an error, fullscreen mode, and a group this mod unfolded. Why: [docs/adr/0006](docs/adr/0006-an-mcp-rows-markdown-is-drawn-under-claude-codes-title.md).

Claude Code itself hides the output of some lone file reads (a bare `cat file.md` or `jq . file.json`), so there is nothing to colour there.

## When the colouring worker fails

Colours come from a `node` process the mod starts for each command and each output block. A worker that is killed or times out (8 s) is run once more after a second; if that fails too, the row stays as Claude Code draws it for the rest of the session. If `node` cannot be started at all (not on the PATH), or three blocks in a row fail even after their retry, the mod shows one toast, once a session, and stops retrying while the failures last; no row waits for its colours meanwhile. A worker that prints more than the engine hands back (over 4 MiB of JSON) or JSON that is not the coloured lines of its text is not retried and counts for nothing: that block stays as Claude Code draws it. The toast names a fixed reason (`exit code 1`, `timed out`), never what the worker printed. Every failure, with its cause, is in the debug log (`claude --debug`).

## Configure

In Claude Code: `/config`, then the `syntax-highlight` rows.

| Option | Default | Meaning |
| --- | --- | --- |
| `editor` | `auto` | whose theme and grammars to use (VS Code, Cursor, Windsurf, VSCodium, Zed, Sublime Text, JetBrains, Neovim, Helix, Vim), or `bundled` |
| `theme` | empty | theme name override (e.g. `One Dark Pro`) |
| `strength` | `0.55` | colour strength of Bash commands (0 grey, 1 full) |
| `outputStrength` | `0.75` | same for what a command prints; uncoloured text stays as it is |
| `codeStrength` | `1` | same for `show_code` output |
| `collapsedLines` | `3` | lines of a long command shown before "ctrl+o to expand" |

`editor: auto` picks the IDE Claude Code is connected to, else `$VISUAL`/`$EDITOR`, else the first editor found. `editor: bundled` reads no editor on this machine: it draws with the grammars and themes that ship with the mod (Dark+, or the bundled theme `theme` names), so the colours are the same on every machine.

## Runners (code inside commands)

Which programs carry code, and in what language, lives in [`runners.json`](runners.json). It is copied to `~/.claude/syntax-highlight/runners.json` on first use (or the file named by `$SYNTAX_HIGHLIGHT_RUNNERS`), and that copy is what gets loaded. Edit it to add languages:

```json
{ "program": "^lua(jit)?$", "language": "lua", "evalFlags": ["-e"] }
```

`language` is a TextMate scope (`source.lua`) or a short id (`lua`, `py`, `js`). `evalFlags` are flags whose next word is code (`evalPattern` takes a regex instead), `skipFlags` swallow one argument, `stopFlags` end the scan (like `-m`), `words` are subcommands to skip, `after` is a subcommand that precedes the code (`deno eval`).

## After a Claude Code upgrade

The mod draws a Bash result's stdout and leaves to Claude Code the rows it draws from the rest of the result (stderr, the diff of changed files, viewed images). A field Claude Code starts drawing as a row is dropped under coloured blocks, with no error, until the mod lists it. After each upgrade, from the repository root:

```sh
node plugins/syntax-highlight/scripts/check-claude-code.mjs
```

It prints names and counts only, never the contents of a record. It compares the table in [`bash-result-fields.mjs`](bash-result-fields.mjs) with:

- the rows the installed Claude Code draws under a stdout. Its code is compiled (2.1.358; 2.1.350 could not be read either), so the script has it draw: it resumes a made-up session in `tmux`, one Bash call per field, and looks which calls show more than their stdout. This takes about 2 seconds, sends nothing and loads none of your settings, plugins or hooks. The session holds one value of each field from your records, in a private temporary folder that is deleted when the check ends, by Ctrl-C too. It needs `tmux` on the PATH. In a Claude Code whose code is text (2.1.335 and before) the script reads the fields from the renderer instead, and runs nothing;
- the version, read from where the install keeps its files (a folder or file named for it in the last three parts of the path, or the `package.json` beside `cli.js`), to tie the API types below to it;
- the keys of the results of Bash calls (records with a `stdout`) in the last 3 days of `~/.claude/projects/**/*.jsonl`, or of `$CLAUDE_CONFIG_DIR/projects` when that is set (`--days N`, `--projects DIR`); a file or folder there that cannot be read is said so, and is not a pass;
- the API types' statements about grouped calls (docs/adr/0003): `.claude-plugin/types/` is written when the mod loads, so run `claude --plugin-dir plugins/syntax-highlight` once after the upgrade, or pass `--types FILE`: without them, or with types that cannot be tied to the installed Claude Code (their first line names the one that wrote them: another one, or no version found for the installed one, which `--bundle` with a path that names it fixes), the check is not done and exits 2. A file passed with `--types` is held to the installed version only when both are named.

Exit code 0: nothing new. 1: look at the lines marked `NEW`, `GONE` or `LOOK` (this wins over 2 when both hold, so a change found is not hidden by a source that was not read). 2: a source could not be read, and the check says nothing (the made-up session was not drawn: look at such a result in a session of your own, as [docs/adr/0002](docs/adr/0002-claude-code-draws-sibling-rows.md) says). For a field it reports:

- Claude Code draws a row from it under the stdout: list it under `siblingRow` in the table and handle it in `colourableResult` (`hooks/register.tsx`), so a coloured block keeps that row;
- it draws nothing under a non-empty stdout: list it under `notRead` (or `noRow`, when the renderer's code can be read and reads it). Embedding Claude Code's drawing for such a field alone makes it draw "(No output)".

`tests/bash-result-fields.test.tsx` fails when the table and what the hook does with a field disagree. What the script cannot see is how a group draws: with the mod loaded, have Claude run `ls`, `cat README.md` and `grep -n mod README.md` in one turn. Each should be its own row, its command highlighted, its output under it. Two more checks need a terminal, as the test kit does not wrap text:

- Have Claude run the command of [`tests/fixtures/long-command.txt`](tests/fixtures/long-command.txt) as one call, in a window shorter than the command. Every row of it has colour, none shows twice, and the text sits where Claude Code puts it with the mod off.
- Start Claude Code from the repository root with `--strict-mcp-config --mcp-config '{"mcpServers":{"notes":{"command":"node","args":["plugins/syntax-highlight/tests/fixtures/mcp-notes.mjs"]}}}'` and have Claude call `mcp__notes__read_note`, `read_json`, `read_plain`, `read_lead` and `read_two`. The rows of `read_note` and `read_lead` are coloured under Claude Code's title row; the other three look as they do with the mod off.

Then update the versions named under Install.

## Tests

From the repository root:

```sh
claude plugin test plugins/syntax-highlight
node --test plugins/syntax-highlight/tests/tokenize.test.mjs
node --test plugins/syntax-highlight/tests/check-claude-code.test.mjs
```

The first runs the planning and rendering tests in Claude Code's mod test kit; the second runs the colouring worker (`tokenize.mjs`), a Node program the kit cannot start; the third runs the upgrade check above, which reads files the kit cannot.

## Credits and licenses

Forked from [Lucasbk38/claude-syntax-cmd](https://github.com/Lucasbk38/claude-syntax-cmd) at `a791d1d` (v0.2.3), MIT. Why a fork and not a companion mod: [docs/adr/0001](docs/adr/0001-fork-syntax-cmd-and-draw-output-blocks.md). Why Claude Code still draws the rows under a block: [docs/adr/0002](docs/adr/0002-claude-code-draws-sibling-rows.md). How a grouped call's row draws its output: [docs/adr/0003](docs/adr/0003-grouped-rows-draw-their-output.md). Why a resumed transcript cannot be coloured before its first draw: [docs/adr/0004](docs/adr/0004-resumed-transcripts-are-drawn-before-mods-can-colour-them.md). Why a Command row waits for its colours: [docs/adr/0005](docs/adr/0005-a-command-row-waits-for-its-colours.md). How an MCP row's Markdown is drawn: [docs/adr/0006](docs/adr/0006-an-mcp-rows-markdown-is-drawn-under-claude-codes-title.md).

Bundled TextMate grammars and themes come from [tm-grammars and tm-themes](https://github.com/shikijs/textmate-grammars-themes) (MIT); `vscode-textmate` and `vscode-oniguruma` are vendored (MIT). See `bundled/` and `vendor/` for their licenses.

[MIT](LICENSE)
