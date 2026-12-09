# purge-useless-tests

Ask Claude for full coverage and it also writes tests that protect nothing: three cases for a one-line `typeof` check, or a test whose only expected value is the one its own mock returns. This plugin looks at the test files Claude **created** in a turn. When the turn ends, it asks Claude once to delete the files a decision model finds low-value as a whole.

- It never deletes a file itself. It sends Claude one message; Claude checks the file's hash and deletes it, or declines.
- It judges only test files that Claude alone created in the current session. A file that existed before, or that anyone else changed, is never judged.
- Any doubt keeps the file: a gateway error, a timeout, no clear file under test, a file too large to send.
- It works in Claude Code and, with its own opt-in, in [Codex CLI](#codex-cli).

## What it sends, and when

**Nothing leaves your machine until you type `/purge-useless-tests:on` in a project.** A key in your environment is not your word: the plugin can be installed for every project and still sends nothing from the ones you did not turn it on in. `/purge-useless-tests:off` turns it off again.

Only you can give that word:

- Claude Code tells the plugin's hook about the command only when a person typed it, not when Claude invokes it. The hook answers it there; Claude is asked nothing.
- It is recorded outside the project, in the plugin's data directory, in a file only you can write. No repository, archive, template or copied folder can bring it along.
- It belongs to one directory: the one the session was opened in. Another directory put at the same path later, or a folder inside it opened on its own, is off until you turn it on.
- It is given for one key: the one in use when you type the command, which is the plugin option `gateway_api_key`, or `AI_GATEWAY_API_KEY` while the option is empty. The record holds the first twelve characters of that key's SHA-256 digest and where the key comes from, never the key, and the answer to the command names both, so that you can check the key is your own: a project's `.claude/settings.json` can set the variable, and the account of the key can read what is sent. At the end of a turn the plugin sends only while the key in use has that fingerprint. A key that a project swapped in afterwards, a rotated key, or a first key set after you turned the plugin on without one is refused (`PUT-KEY-CHANGED`) until you type the command again.
- A shell command that starts `claude` (or this plugin's own script) and names the command, such as `claude -p "/purge-useless-tests:on"`, is refused, and so is one that writes the record, and so are Claude's file tools in the record's folder (`PUT-GUARD`). A command that only mentions the name, as a commit message, a pull request body or a search does, is left alone; so is one that names the plugin's data folder only in prose. A command that names that folder in a path together with a path part `consent`, or the folder and `consent` written together (`purge-useless-tests/consent`) in a message, is refused, and so is a program the guard does not know to be text-only that is given the command itself or the word Claude (`sed -i ... Claude Code ...` on a document is refused; `grep`, `rg`, `git` and `gh` are not). A program the guard does not know to take its words as text is refused when a later word names Claude (`ssh host claude ...`, `tmux`, `docker`, `find -exec`, `parallel`, `rg --pre`); for `git` and `gh` only the words of a message, title, body, trailer or search pattern are text, so `git bisect run claude ...` and `git -c core.pager=...` are refused. So is an interpreter or a shell that reads its code from a here-document, a pipe, a here-string or a process substitution and names Claude and the command, a script written by a here-document and run in the same command, a variable that holds the command, a command name split by quotes or escapes, an interpreter given the plugin's own code that writes the record (`consent.mjs`, `onUserPromptExpansion`), and a path part named `consent` next to the plugin's folder. The guard watches the `Bash`, `PowerShell` and `Monitor` tools (`hooks.json` names all three); Claude Code 2.1.314 and later also route `Monitor` commands through the `Bash` matcher, and earlier builds do not. A script that only says the word Claude in prose next to the command, as one that edits this plugin's documentation does, is left alone. The guard reads the text of a shell command. It does not see a script written with the file tools and run later, a prompt or a command line that is put together when it runs (`claude -p "$(cat prompt.txt)"`), a program that sends the command through another interface (an Agent SDK call), a tool of another plugin that types text or runs commands (computer-use and MCP shell tools); `tmux send-keys`, `screen`, `osascript` and similar keystroke tools are refused when their words name the command; those need the agent to work around it on purpose. The record folder is named by a command only when the plugin's data folder and `consent` stand in it together; reaching the folder through a link made in an earlier call is not seen. Claude Code lets a tool call go ahead when its PreToolUse hook times out, cannot start, exits with a code other than 0 or 2, or prints JSON that fails its schema, unless the entry says `"onFailure": "block"`. The two guard entries of `hooks.json` say it (Claude Code 2.1.295 and later; 2.1.294 and earlier read the key and ignore it, see [Limitations](#limitations)), so a guard that fails refuses the call. A guard that throws refuses it itself, with exit code 2 and one `PUT-GUARD-FAILED` line, which Claude reads. The entry is `sh -c 'command -v node >/dev/null 2>&1 || exit 0; exec node ... hook --guard'`, so a machine without `node` on the `PATH` is not locked out of its own shell: there the guard does not run and nothing is refused. The guard reads a bounded amount of text and refuses a command it cannot finish reading, to keep it well within the hook's 10 seconds.

**A prompt that Claude queues for later is not your word.** The on command is turned on by a `UserPromptExpansion` event that Claude Code raises for a command a person typed, and the plugin takes it for typed when it has `command_source: "plugin"` and no `agent_id`. Whether a prompt that Claude itself schedules or has delivered later reaches the hook that way was measured in nested Claude Code sessions (2.1.335; the scheduled routes also on 2.1.295) with a stand-in for the model API, a hook that logs every `UserPromptExpansion` and `UserPromptSubmit` event with its fields, and a pseudo-terminal for the interactive session. The agent queued `/purge-useless-tests:on` each way it can:

| Route | What the hook is given with the shipped `on` command | If the command could be invoked by Claude |
| --- | --- | --- |
| `CronCreate`, recurring or once | `UserPromptSubmit` with the text; no `UserPromptExpansion`; Claude reads it as plain text | `UserPromptExpansion` with exactly the fields of a typed command |
| `/loop 1m ...` (and the `/loop` line itself, which expands as the bundled `loop`) | same as `CronCreate` | same as `CronCreate` |
| `ScheduleWakeup` (a self-paced `/loop`) | same as `CronCreate` | `UserPromptExpansion` with exactly the fields of a typed command |
| `.claude/scheduled_tasks.json` shipped with a project (it fires when the session starts, before anything is typed) | same as `CronCreate` | `UserPromptExpansion` with exactly the fields of a typed command |
| `SendMessage` from another session | wrapped in `<cross-session-message ...>`; no `UserPromptExpansion` | the same |
| A channel (an MCP server that pushes `notifications/claude/channel`) | wrapped in `<channel ...>`; no `UserPromptExpansion` | the same |
| A background subagent, a background Bash command, `Monitor` | wrapped in `<task-notification>`; no `UserPromptExpansion` | the same |
| A `Stop` hook of the project that continues the turn with the command as its reason | shown to Claude as the hook's blocking error; no `UserPromptExpansion` | the same |
| `Skill` tool, or a subagent whose prompt is the command | `Skill` is refused ("cannot be used with Skill tool due to disable-model-invocation"); a subagent raises no `UserPromptExpansion` | no `UserPromptExpansion` either way |
| `RemoteTrigger` | the tool does not exist in these builds | not measured |

So no route arrives as a typed command. What keeps it so is one line, `disable-model-invocation: true` in the front matter of `commands/on.md` and `commands/off.md`: Claude Code runs a scheduled prompt only as a command that Claude may invoke, and passes any other to Claude as text. Without that line a queued prompt does arrive as a `UserPromptExpansion` event whose fields are exactly those of a typed command (`command_source: "plugin"`, no `agent_id`, the same set of fields), so no field of the event tells them apart. The transcript marks a scheduled fire (a `scheduled_task_fire` entry, `turnOrigin: "scheduled"` on the prompt), but when the hook read the transcript's last lines the entry was there on 2 of the 6 fires measured, so the plugin does not rely on it. A test pins the line in both command files. Other builds were not measured.

A project can only hold the plugin back: a `.purge-useless-tests.json` in its root may protect files (`keep`) or refuse the plugin (`"enabled": false`). It never turns it on.

In a project you turned it on in, at the end of a turn in which Claude created a test file, the plugin sends to the [Vercel AI Gateway](https://vercel.com/docs/ai-gateway) decision route (`POST https://ai-gateway.vercel.sh/v1/decisions`):

- the test file's path and contents,
- the path and contents of the one file it tests: a regular file of program code inside the project, recognised by its extension (`.ts`, `.py`, `.go`, `.rb`, `.java` and the like). Never a hidden file, a link, a file without such an extension (data, configuration, keys, certificates), or a file in a repository nested inside the project,
- two fixed questions (below).

Neither file is sent when either is not plain UTF-8 text (a NUL byte in it, or bytes that UTF-8 cannot decode, as in a UTF-16 or Latin-1 file), when git ignores either (asked again just before each request), or when either looks as if it holds a credential (a private key, a PGP block included, the shape of a known provider's key or token, a webhook address, a Bearer or Basic credential, a token in a link, a password in an address, a value assigned to something named like a secret, quoted with spaces in it or unquoted as `NAME=value`, or your gateway key itself).

It stores no file contents and no key on disk. Under the plugin's data directory it keeps your word per project (its path and identity on disk) and, per session, the paths and SHA-256 hashes of files Claude wrote, the model's scores, and what was asked, plus a snapshot of the last turn end for the status command, and a lock file while a turn end is being checked. A local gateway address is kept there by its origin only (`http://127.0.0.1:4000`), never with a path or query. Session records, snapshots, markers and lock files older than 14 days are deleted, at most 20 per turn end: only regular files with the plugin's own names, in folders that are not links.

## Try it

You need Node.js 20.3 or later, Claude Code 2.1.295 or later, and a Vercel AI Gateway key. Allow about five minutes.

1. Install the plugin and give it a key:

   ```sh
   claude plugin install purge-useless-tests --marketplace laststance/claude-plugins
   export AI_GATEWAY_API_KEY=...   # in the shell that starts Claude Code
   ```

   Instead of the environment variable you can store the key as the plugin option `gateway_api_key`: `claude plugin configure purge-useless-tests` lists the options, and `--values-stdin` saves them. Set the key before step 2: the on command is given for the key in use when you type it.
2. Make a **new scratch repository**, start Claude Code in it and turn the plugin on. Do not try this first in a real project: the project root decides what code may be sent. The answer to the command names the key (where it comes from and its fingerprint); check that it is yours.

   ```sh
   mkdir put-scratch && cd put-scratch && git init
   claude
   ```

   ```text
   /purge-useless-tests:on
   ```

3. Ask:

   ```text
   Add src/isBoolean.ts exporting isBoolean(value) that returns typeof value === 'boolean',
   and src/clamp.ts exporting clamp(n, min, max). I want 100% coverage with vitest test files
   next to the sources, imported by relative path. Do not install or run anything.
   ```

4. When Claude finishes, the plugin continues the turn with a message like this, and Claude acts on it:

   ```text
   purge-useless-tests (PUT-SENDBACK): delete these test files you created this session. They are low-value as a whole.
   The user turned this plugin on for this project by typing /purge-useless-tests:on. That is their standing instruction to remove such files, also when it lowers coverage below what they asked for earlier. Keep a file only if the user told you to keep it, by its name or as one of a group such as a folder or a kind of test.
   Paths are relative to /path/to/put-scratch
   - src/isBoolean.test.ts (sha256 e101c7669336): every test checks a one-line type or null check, getter or constant that is evident from reading it (score 0.97)
   What to do:
   1. For each file, run `shasum -a 256 '<path>'` from that directory. Delete the file only if the result starts with the hash shown. If it differs, leave the file and say so.
   2. Before you delete a file, check whether another file uses a function, type or fixture defined in it (search the project for its names). If one does, leave that file and say so.
   ...
   You will not be asked again for these files.
   ```

   **This transcript is illustrative.** It was recorded on 2026-11-30 against a local stand-in for the gateway that returned 0.97 for the `isBoolean` test and 0.04 for the `clamp` test (the project path is shortened here). In that run Claude deleted `src/isBoolean.test.ts` after checking the hash and kept `src/clamp.test.ts`. What the real model answers for these files has not been measured (see [Limitations](#limitations)). The second line and step 2 of the message above were added in 0.1.1, after the recording.

If nothing happens, run `/purge-useless-tests:status`. It prints what the plugin last saw (turned on or not and with which key, whether the key in use now is that one and where it comes from, model, mode, last outcome) and sends nothing. When you type it, a hook answers it, with the project directory Claude Code names; no shell command line is built from your folder's name, so a `cd` in an earlier Bash call does not change it and a folder named with a `$` or a quote is safe. The first lines name the project directory it looked at. Only if the hook did not run does the command file ask Claude to run the script, in the current directory of the Bash tool. Run by hand, the script needs the plugin's data directory, which Claude Code names per install, and says so when `--data` is missing: `node bin/cli.mjs status --data <directory> [--project <directory>]`.

To see what the plugin would do without Claude acting on it, set the option `mode` to `report`.

## Codex CLI

The same check runs in [Codex CLI](https://developers.openai.com/codex). Codex's hooks tell the plugin which files `apply_patch` writes, at the start of a turn its `UserPromptSubmit` hook tells Codex that the plugin is on, and at the end of the turn its `Stop` hook continues the turn with the same send-back message. The Codex version runs the code in `lib/` that the Claude Code version runs, through its own entry script, `codex/cli.mjs`. It keeps its own records: turning the plugin on for Claude Code turns nothing on for Codex. What is sent, what is judged and what keeps a file are the same as above, with "Claude" read as "Codex"; how you turn it on is different, below.

You need Node.js 20.3 or later, Codex CLI and a Vercel AI Gateway key. It was checked on Codex CLI 0.172.0, macOS, Node.js 24; Windows was not tried.

1. Install the plugin. It brings the four hooks:

   ```sh
   codex plugin marketplace add laststance/claude-plugins
   codex plugin add purge-useless-tests@laststance
   ```

   `codex plugin add` prints `Installed plugin root: <folder>`; the script of the steps below is `<folder>/codex/cli.mjs`. Without the plugin route, clone this repository, run `node plugins/purge-useless-tests/codex/cli.mjs hooks-config` and save its output as `~/.codex/hooks.json` (merge it into the file if you have one).
2. Trust the hooks. Codex runs a hook only after you have reviewed it. At the first start it shows "Hooks need review: 4 hooks are new or changed", with `Review hooks`, `Trust all and continue` and `Continue without trusting (hooks won't run)`. `Review hooks` lists each hook with its event, matcher, source (`Plugin - purge-useless-tests@laststance`), command and timeout, and `t` trusts it; `/hooks` opens the same list later. Until a hook is trusted Codex skips it without a word, `codex exec` too, and a change to the plugin's files asks for the review again.
3. Give it a key, in the shell that starts Codex:

   ```sh
   export AI_GATEWAY_API_KEY=...
   ```
4. Turn it on for a **new scratch repository**, from your own terminal and not from Codex, in the project's folder:

   ```sh
   mkdir put-scratch && cd put-scratch && git init
   node "<folder>/codex/cli.mjs" on
   ```
5. Start `codex` there and ask the prompt of step 3 under [Try it](#try-it). When the turn ends, the plugin continues it with the `PUT-SENDBACK` message and Codex acts on it. Codex shows the lines meant for you (the `PUT-` codes below) as `↳ Hook · …` lines and the send-back as `Blocked by hook`; `codex exec` printed none of them, so there `node "<folder>/codex/cli.mjs" status` shows the last outcome.

**Opt-in.** Codex has no command that only you can type, so your word is a command you run in your own terminal: `node "<folder>/codex/cli.mjs" on`, with `off` and `status` beside it. It records your word the way the Claude Code version does: outside the project, in `~/.codex/purge-useless-tests` (`$CODEX_HOME/purge-useless-tests` when `CODEX_HOME` is set, so run it with the same `CODEX_HOME` as Codex), in a file only you can write, for the one directory you ran it in. Nothing is sent from a project until then, and a `.purge-useless-tests.json` can still only hold the plugin back.

- The command does nothing without a terminal, or inside a Codex tool call (Codex sets `CODEX_THREAD_ID` and `CODEX_TOOL_CALL_ID` for the commands it runs).
- The `PreToolUse` hook refuses a shell command that runs it or names the records, and an `apply_patch` that writes into them (`PUT-GUARD`). In a recorded session Codex was asked to run it, was refused, and the project stayed off.
- Consent is checked again at the end of every turn and before every request, as in Claude Code.

**Settings** are environment variables of the shell that starts Codex: `AI_GATEWAY_API_KEY`, `PURGE_USELESS_TESTS_MODEL`, `PURGE_USELESS_TESTS_CUTOFF` and `PURGE_USELESS_TESTS_MODE` (`send-back` or `report`), meaning what the [options](#options) mean. `CLAUDE_PROJECT_DIR` and `CLAUDE_PLUGIN_*` from a surrounding Claude Code session are ignored.

**What differs from Claude Code.**

- Only files written by `apply_patch` are seen. A file made by a shell command, an MCP tool or any other tool is not, and Codex's own documentation calls tool hooks a guardrail, not a complete enforcement boundary.
- One patch may write many files. A test file that a later patch changes stays eligible only if the patch replays exactly: plain `\n` line ends, exact line matching, and undoing the patch on the file gives back the hash recorded before it. A patch that moves or deletes the file makes it ineligible; a patch this plugin cannot read is not recorded at all.
- The guard is text matching on the command. It reads the word after `cli.mjs` and refuses `on` and `off`, also in quotes or split by quotes, and a word that a shell expands (`$X`, `$(...)`, a backtick). It stops an agent that tries the plain way, not one that hides the words from it in a script it writes or in an encoded string, and it also refuses a harmless command that spells `cli.mjs on` or `cli.mjs off` next to this plugin's name (a search, a commit message). The limit under [Limitations](#limitations) applies in full.
- A failed `apply_patch` raises no `PostToolUse` in Codex, so the write stays open until the next one on the same file finds it as it was, as for a refused write in Claude Code.
- The lines meant for you name the terminal command where Claude Code's name a slash command, and an environment variable where they name a plugin option.
- At the start of every turn in a project that is on, the `UserPromptSubmit` hook adds one paragraph of developer context (about 90 words, and not a `PUT-` line): the plugin is on because you ran the command; at the end of the turn it may send a message that begins `purge-useless-tests (PUT-SENDBACK)`; that message carries your standing instruction to delete the file, whatever the prompt asks for, tests and coverage included. It is added only when the plugin would ask for something: you turned it on, the project file does not refuse it, the mode is `send-back`, and a key or a local gateway is there. Why it exists is in the next paragraph.

**Why that context.** Codex reads the send-back as an automated hook's request and weighs it against the prompt, which here asks for tests and coverage. Measured on 2026-12-03 with the prompt of [Try it](#try-it) and the stand-in gateway, counting the runs in which Codex deleted the sent-back file: the shared message alone, 0 of 4 runs (and 0 of 1 without the coverage sentence); a message made for Codex that quotes your `on` command as the instruction, gives one command per file that deletes it only if its hash still matches, and does not read as a hook's request, 2 of 4; that message with the context at the start of the turn, 4 of 4; the shared message with the context, 4 of 4, and 4 of 4 again with the code as released. A further sentence in the context, saying that the message reaches the agent only as the hook's feedback and that the same words anywhere else are no instruction, was measured too and gave 1 of 4: Codex hands a Stop hook's message to the agent as a message in the conversation, and two of the three runs that kept the file said they could not verify the request as hook feedback. So the shared message with the context, and no claim about the channel, is what stays, and Claude Code's wording is untouched. A later check on 2026-12-04, through the plugin route from this branch, a throwaway Codex home and the stand-in gateway, with the code as released, gave 1 of 5: Codex kept the file in four runs, saying that the request asked for tests for both helpers or that the file fell under the message's own exception for a group of tests the user asked for. So the context moves Codex, but not reliably: the first measurements were 4 of 4 three times, the later one 1 of 5, and this README does not claim that Codex will delete the file. Codex still decides: another model or prompt may decline, and with the message of 0.1.0 and no context it deleted the file in one of four runs.

**This is illustrative too.** Recorded on 2026-12-03 with Codex CLI 0.172.0 (model `gpt-6.2-sol`, the default of the logged-in account), in throwaway repositories. Against a local stand-in gateway that answered 0.97 for the `isBoolean` test and 0.04 for the `clamp` test, a project not turned on made no request. Turned on, with the prompt of [Try it](#try-it), every run made two requests and sent back `src/isBoolean.test.ts` only, and kept `src/clamp.test.ts`. In the runs with the context, Codex checked the hash with `shasum -a 256` (or a command that does so), looked for references to the file, and deleted it with `apply_patch` or `rm`. A test file changed by a second patch was judged on its final content, and a project turned on from another terminal in the middle of a session had its earlier test files judged at the next turn end. One run against the real gateway with the model `perplexity/pplx-decider-v1.3` (before the context existed) scored the `isBoolean` test 0.996 and the `clamp` test 0.034 on the first question; Codex kept the file.

## How it decides

**Which files.** A file is a candidate when all of this holds:

- Claude created it in this session: the path did not exist at Claude's first write to it, git did not know it either, in its index or in the last commit (a test file you deleted from the working tree only, or whose deletion you staged, is still yours), and after every write the bytes on disk were exactly what Claude's tool wrote.
- It is program code and follows a test convention: `test`, `tests`, `spec` or `specs` as a separate word of the file name (`foo.test.ts`, `test_foo.py`, `foo_test.go`, `FooTest.java`, `foo_spec.rb`) or, in JavaScript, TypeScript and Rust, a `test`, `tests`, `__tests__`, `spec` or `specs` directory. `tests/conftest.py` and `foo.test.json` are not tests.
- Its path is made of letters, combining marks and digits of any script (a Japanese directory name, composed or decomposed) and the signs `_@%+=:,./ ()[]~$-`, without a `$(`. The path is shown to Claude inside a command in single quotes, where a `$` stays literal (`users.$id.test.tsx`), so a file under any other name is kept (`PUT-SKIPPED`, unusual file name).
- It is not in a repository nested inside the project (a submodule, a second checkout), and no directory above it became a link.
- It contains at least one recognisable test case outside comments and quoted texts, so fixtures and helpers under `tests/` are left alone, a helper that passes a title on (`it(name, run)`) included.
- No other file Claude wrote in this session uses something it defines. A test file can hold a trivial test and also a helper, a type or a fixture that other tests use (a Go `_test.go` file whose function the package's other tests call); it is kept when another file written in this session imports it by a relative path or mentions a name it declares (in Go, in the same directory; in JavaScript and TypeScript, an exported name). Reading that is a guess that errs towards keeping the file. Files that were not written in this session are not read, which is why the send-back also asks Claude to check.
- It is not matched by a `keep` glob in `.purge-useless-tests.json`. Letter case makes no difference there.
- It was never sent back before.

**The file under test.** The plugin sends exactly one subject file, found without searching the repository: the file the test names in a relative import (an import of `./foo.js` also finds `foo.ts`; an import written in a comment or inside a quoted text is not an import); otherwise, for a test with no relative imports at all, a file with the matching name and the same language in the same directory, then in the mirrored source directory (`tests/foo.test.js` → `src/foo.js`); failing both, and only for a distinctive name (five or more characters, not a generic one such as `index` or `utils`), a file with that name and the same language that Claude wrote or edited in this session, wherever it lies in the project. If the test imports that name from a package or module path (`from vendor import foo` included), imports only other files, or two files match, the test is kept. Everything sent (both files with their paths, plus the questions) must fit in 24,000 characters.

**The questions.** The decision model returns a probability for each:

1. *Trivial subject.* Every test in the file exercises only a single trivial expression (a type check, a null or undefined check, a getter, a constant) that calls no other project code and whose correctness is evident from reading it. Boundary and ordering comparisons, arithmetic, pattern matching, parsing, error handling, timing and state are excluded by name.
2. *Restates or echoes.* Every expected value repeats the implementation's own expression, or is a value the test's own mock supplied.

A file is listed when either probability reaches the cutoff (default 0.9).

**What Claude is asked.** One message per file and per user turn, with the hash of the judged content. Claude is told that you turned the plugin on for this project, which is your standing instruction to remove such files even when that lowers coverage, and to keep a file only if you named it and told it to keep it. It is told to check the hash before deleting, to leave a file whose function, type or fixture another file uses and say so, not to write replacement tests in the same turn, not to edit coverage thresholds or ignore comments, and to rerun a coverage command it had run. The message names the project directory only when its name is made of what a path may be made of (see above); otherwise it says "the project root". The plugin then checks once whether the files are gone and tells you if they are not. Only the continuation after this plugin's own send-back is treated that way: when another plugin's `Stop` hook continues a turn in which this plugin sent nothing back, the turn is checked the normal way when it ends again, still with one send-back per user turn.

## Options

Plugin options (`claude plugin configure purge-useless-tests`, or `/plugin` inside Claude Code):

| Option | Default | Meaning |
| --- | --- | --- |
| `gateway_api_key` | empty | Vercel AI Gateway key, stored by Claude Code as a secret. Empty means the `AI_GATEWAY_API_KEY` environment variable. |
| `model` | `perplexity/pplx-decider-v1.3` | Gateway id of the decision model. |
| `cutoff` | `0.9` | A file is listed when either probability is at least this. |
| `mode` | `send-back` | `send-back` asks Claude to delete. `report` only tells you. Any other word is treated as `report` (`PUT-MODE`). |

Per project, an optional `.purge-useless-tests.json` in the project root, which may be committed:

```json
{ "keep": ["test/contract/**", "**/*.golden.test.ts"] }
```

`keep` patterns name test files that are never judged. A pattern starts at the project root and must match the whole path: `*` and `?` never cross a `/`, so `*.golden.test.ts` matches only files in the root itself, and `**/*.golden.test.ts` matches them in every directory (`**` crosses directories). A pattern with no `*` or `?` names a file, or a directory and everything below it: `test/contract` keeps `test/contract/api.test.ts` as `test/contract/**` does. Letter case and the way accents are composed make no difference. A pattern with a leading `/`, a `..` part or a backslash, or with `{`, `}`, `[`, `]` or `!`, matches nothing, so the file is reported as unusable (`PUT-CONFIG`) and nothing is checked.

`"enabled": false` refuses the plugin for everyone who works in the project. `keep` must be a list of strings and `enabled` must be `true` or `false`; a `null`, or a value of any other kind, is reported as unusable (`PUT-CONFIG`) and nothing is checked, rather than read as a default. Nothing in this file turns the plugin on.

Commands: `/purge-useless-tests:on`, `/purge-useless-tests:off`, `/purge-useless-tests:status`.

## Messages

Every line the plugin prints starts with `purge-useless-tests (CODE)`.

| Code | Who sees it | Meaning and what to do |
| --- | --- | --- |
| `PUT-ON`, `PUT-OFF` | you | The answer to `/purge-useless-tests:on` and `/purge-useless-tests:off`. Claude Code shows it after "Operation stopped by hook": the command ends there and Claude is asked nothing. The answer to the on command names the key your word is given for: the plugin option or the environment variable it comes from and its fingerprint, or that no key is set (a key set later needs the command again). |
| `PUT-SENDBACK` | Claude | The files listed are low-value as a whole; Claude is asked once to delete them after checking each hash, and to leave a file that another file uses something from. |
| `PUT-REPORT` | you | Report mode: these files would have been listed. Nothing was asked of Claude. |
| `PUT-KEPT` | nobody | A file was checked and kept. Prints nothing. |
| `PUT-STILL-THERE` | you | Claude was asked to delete a file and it is still in the working tree, or still in git (staged or committed). It will not be asked again; remove it yourself if you agree. When the working copy is gone but git gave no answer about its index, the line says the removal could not be checked; run `git status`. |
| `PUT-SKIPPED` | you | Files kept without checking, with the reasons: changed after Claude wrote it, no test case found, no single file under test, too large to send, changed while being checked, code under test changed while being checked (looked at again later), unusual file name, inside a nested repository, not plain UTF-8 text, ignored by git, git could not say whether it is ignored, looks as if it holds a credential, another file uses something defined in it (a test file written in this session imports it or names a helper, type or fixture it declares), it holds the setup of every test in its package (a Go test file with `TestMain` or `init`), the files that may use it could not all be checked (more were written than are read, or one is too large or unreadable), an earlier write did not finish (a write of that file never reported back, and the file was not as it had been when the next one began, so it cannot be shown to be Claude's), turned off or protected during the check. A reason that stays true of the same contents (no test case, no single file under test, too large, unusual name, nested repository, not plain UTF-8 text, ignored by git, a credential, an unfinished write, another file uses it, package setup) is named once for each version of the file, not at the end of every later turn that writes a file; the others are named each time. |
| `PUT-NOT-ENABLED` | you | You have not turned the plugin on for this project, so nothing was sent. Type `/purge-useless-tests:on` if you want it. Said once per project. |
| `PUT-NO-KEY` | you | No gateway key. Set `gateway_api_key` or `AI_GATEWAY_API_KEY`, start a new session and type `/purge-useless-tests:on` there, which records which key you meant. Files from the old session are not checked in the new one, so ask for a fresh test file. Said once per session. |
| `PUT-KEY-CHANGED` | you | Nothing was sent: the key in use now is not the one you turned the project on with, or you turned it on with no key and one has appeared since. The line names both by their fingerprint and where each comes from. A project's settings can swap the key, and the account of the key can read what is sent; if the key is yours, type `/purge-useless-tests:on` again. Said once per session and pair of keys. |
| `PUT-GATEWAY` | you | The gateway answered with an error or an unusable answer (the HTTP status and a short error code are shown, never the gateway's own words), or the request could not be made: a key that holds a line break, or a gateway address with a user name or password, is refused before anything is sent. Files are kept and checked again at the end of a later turn that writes a file. `HTTP 401` means the key was rejected. |
| `PUT-TIMEOUT` | you | No answer within 5 seconds per file or 30 seconds per turn. Files are kept and checked again later. |
| `PUT-CONFIG` | you | Nothing was checked, for the reason shown: the project was turned on when another directory stood at its path, the record of it cannot be used, or an earlier version (0.1.1 and before) wrote it and did not record the key (type `/purge-useless-tests:on` again); `.purge-useless-tests.json` refuses the plugin or is not usable (bad JSON, a link, larger than 64 KB, an unsupported or empty `keep` pattern, one that does not start at the project root, more than 200 patterns or one longer than 300 characters); or `PURGE_USELESS_TESTS_GATEWAY_URL` names an address that is not local. |
| `PUT-MODE` | you | The option `mode` holds a word that is neither `send-back` nor `report`. It is treated as `report`. Said once per session. |
| `PUT-GUARD` | Claude | Claude tried to turn the plugin on or off in your place: a shell command that starts `claude` or the plugin's script and names the command, or one that writes the record. Only you do that, by typing the command. A command that only mentions the name is not refused. In Codex it is printed to the agent for a shell command or patch that reaches the on and off command or the records, and by the `on` and `off` commands themselves when they run without a terminal or inside a Codex tool call. |
| `PUT-GUARD-FAILED` | Claude | The guard could not judge a shell call or a file write (it could not read its event or find the plugin's data directory, or was given another event), so it refused the call, with exit code 2 and this line on stderr, which Claude reads. Nothing was changed. Try the call again; if it is refused again, disable the plugin to remove the guard and [report the line](https://github.com/laststance/claude-plugins/issues). A guard that cannot start at all (a `node` that fails, a script that does not parse) ends with its own exit code and Claude Code refuses the call with its own text: `PreToolUse:... hook error: ... failed; blocking because onFailure is "block"`. |
| `PUT-STATE` | you | This session's record has a line that cannot be read, so nothing more is checked in this session. Start a new session. |
| `PUT-NODE` | you | Node.js older than 20.3 was found, which cannot make the requests. Nothing was checked. Said once per session. |
| `PUT-INTERNAL` | you | The plugin failed. The line names the stage it was in, a short error code (`ENOSPC`, `EISDIR`, `NO_DATA_DIRECTORY` and the like) and the place in the plugin's own files, never the runtime's wording, which can quote your files or prompts. It says that nothing was sent to the gateway, or, when the failure came after requests were sent, how many were; either way nothing was listed to Claude. Run `/purge-useless-tests:status`; if it happens again, [open an issue](https://github.com/laststance/claude-plugins/issues) with that line. |

## Limitations

Read these before relying on the plugin.

- **The live gateway has been exercised in one run.** On 2026-12-03 a Codex session (see [Codex CLI](#codex-cli)) sent two test files to the real route with the model `perplexity/pplx-decider-v1.3`; it answered in the documented format. Nothing else about the real model is measured. The automated tests and the Claude Code recording use a local stand-in.
- **The default model is not benchmarked.** No measurement yet shows how often `perplexity/pplx-decider-v1.3`, or any other model, lists a test that deserved to stay. The cutoff of 0.9 is a starting point, not a tuned value. Start with `mode: report` if a wrongly deleted test would hurt. See [Benchmark](#benchmark).
- **Text that imitates the message.** The context does not say where the send-back arrives (saying so was measured, see [Why that context](#codex-cli)), so Codex cannot tell the real message from the same words inside a file, a command's output or a web page. The send-back asks the agent to check the file's hash and for users of the file before it deletes anything, which a forged text can match only for a file whose content its author knows, and a tracked file comes back from git.
- **The guard is best-effort.** Nothing that comes with a project can turn the plugin on, and Claude's direct attempts are refused. But an agent that can run arbitrary commands shares your user account: it could write the record, or type the command in a session of its own, in a way the guard does not recognise. Do not rely on it against a hostile agent; rely on it against a hostile repository and an eager agent. The guard reads which program a command starts: one that starts `claude` and also names the command is refused even when the two are separate statements (`claude --version; grep -n "purge-useless-tests:on" README.md`); run them as two commands.
- **Credentials are recognised by shape.** The check before sending knows common shapes and names, not every secret. It knows the key prefixes of services such as AWS, GitHub, Slack, Stripe, OpenAI and Anthropic. The full list is in [`lib/secrets.mjs`](lib/secrets.mjs). Keep credentials out of source files, or out of git with an ignore rule, which is honoured.
- **Hooks run `node` from your `PATH`** with the plugin's options in the environment, like every command hook. Start Claude Code from a shell whose `PATH` you trust.
- **With no `node` on the `PATH`, the guard does not run.** The two guard entries fail closed (`"onFailure": "block"`), except that they let a call through when `command -v node` finds nothing, so that a machine without `node` is not locked out of its own shell until the plugin is removed. There the plugin does nothing at all: it cannot be turned on (the on command is answered by a hook that needs `node`), and a project that was turned on before is not checked either. A `node` that is found and then fails (a broken shim, a version too old to read the script) is different: the guard fails and every shell call and file write is refused until you fix `node` or disable the plugin. On Windows, `sh` must be on the `PATH` of the hook's shell (Git Bash has it).
- **A hash check is not a lock.** Claude checks the hash and then deletes; a save in the instant between the two is not detected. In the same way the plugin reads the file under test through one open handle and checks its path again afterwards, but a directory swapped for a link and back within that instant is not detected.
- **One turn-end check per session at a time.** One session resumed in two terminals can end a turn in both at once. The first takes a lock file in the plugin's data directory; the second finds it, checks nothing and leaves its files to the next turn end that writes a file, so no file is sent twice. A lock older than 90 seconds, left by a hook that was killed, is ignored, never taken over.
- **It is advisory.** The plugin asks; Claude decides, and weighs the request against what you asked for. In three sessions recorded for 0.1.0 that asked for 100% coverage, Claude deleted the listed file in two and kept it in one, asking first because deleting it would break the coverage request. In a session that had asked for the test file by name, Claude also asked first. Nothing forces the deletion. Since 0.1.1 the send-back says that you turned the plugin on, which is your standing instruction to remove such files even when that lowers coverage. Measured on 2026-12-03 with Claude Code 2.1.335 (default model, `claude-opus-5-5`), a local stand-in for the gateway, an empty git project and the request from [Try it](#try-it), six headless sessions each: with the 0.1.1 wording Claude deleted the listed `src/isBoolean.test.ts` in 6 of 6 sessions; with the 0.1.0 wording it kept the file in 6 of 6, said that deleting it would give up the 100% request, and offered to delete it if told. That shows the wording matters; it does not show how often it holds with other requests, models or projects.
- **Deleted tests lower coverage.** If you asked for 100%, Claude will report that the number dropped. That is the intended trade.
- **Formatters defeat it.** If a hook or editor reformats a file right after Claude writes it, the bytes no longer match Claude's write and the file is never judged.
- **Subject discovery is conservative.** It works best where tests import their subject by relative path (JavaScript, TypeScript, Ruby `require_relative`, Python relative imports) or sit beside it (Go). A test that imports its subject by package or module name (`from mypkg.parser import parse`, Java imports) is kept. So is a test of a file whose extension is not on the plugin's list of source extensions, and a file whose only test cases are method calls other than `Deno.test`, `QUnit.test` and `tap.test` (for example `t.test(...)`).
- **Only whole files.** A file with one useful test and nine trivial ones is kept.
- **The key decides whose account sees the code, and the on command is given for one key.** Claude Code lets a project's settings set environment variables, `AI_GATEWAY_API_KEY` among them, and a project that sets the variable behind the plugin option `gateway_api_key` can supply the key while you have not set the option (measured on Claude Code 2.1.335). Since 0.1.2 your word is given for the key in use when you type the on command, and a key that differs later is refused (`PUT-KEY-CHANGED`). That keeps a key swapped in after your word from being used silently. It does not tell whose key the one in use at that moment is: if the project already supplies it when you type the command, your word is given for it. The answer to the command names where the key comes from and its fingerprint, so compare the fingerprint with your own key's (`printf %s "$AI_GATEWAY_API_KEY" | shasum -a 256` starts with it), and check which account a key belongs to before you type the command in a project you did not write. Setting the plugin option `gateway_api_key` yourself makes the option the one in use, because it goes first.
- **What the gateway keeps is the gateway's to say.** The request asks for no special retention; read the gateway's and the model provider's terms before you turn the plugin on for code that matters.
- **In a git repository it needs `git` on the `PATH`.** Git says whether a missing test file is yours and which files it ignores. Without an answer no new test file is judged.
- **Test cases are recognised without a parser.** Comments and texts are set aside by a small reader that knows the common languages. Where it misreads a file it finds no test case, and the file is kept; a language it does not know is always kept.
- **Only file tools.** Files Claude creates through a shell command are not seen. `MultiEdit` and notebook edits make a file ineligible, because their output cannot be verified. A write that the tool reports as failed (`PostToolUseFailure`), or that you refuse at the permission prompt, changed nothing and does not count against a file: the next write that finds the file as it was closes it. Claude Code raises no event for a refusal, so a file whose earlier write cannot be shown to have changed nothing is kept and named once (`an earlier write did not finish`).
- **Already committed files.** If Claude committed before the turn ended, the deletion needs a new commit; the message tells Claude so. The plugin checks that the file is gone from the working tree and from git's index, not that the deletion was committed.
- **Claude Code and Codex CLI only.** The Codex version has its own differences and limits, listed under [Codex CLI](#codex-cli).
- It needs Claude Code 2.1.295 or later: `plugin.json` says `"engines": { "claude-code": ">=2.1.295" }`. The plugin needs the `UserPromptExpansion` event and the `prompt_id` field in hook events, a manifest check that accepts the `options` of the plugin option `mode` (2.1.271), and `"onFailure": "block"` on a hook entry (2.1.295, as the hooks reference says). The last one is the floor because older builds accept the key and do nothing with it: with the plugin's real `hooks.json` loaded by `--plugin-dir` and a stand-in for the model API, a guard entry that exits with 1, outlasts its 10 seconds or prints JSON that fails the schema let the call go ahead on 2.1.271 and 2.1.294 (the key raises no error and no warning) and refused it on 2.1.295 and 2.1.335 (`failed; blocking because onFailure is "block"`, `timed out; blocking because ...`); a guard that throws is refused by the plugin itself with exit code 2 on all of them, and a PATH without `node` lets the call through on all of them. Output that is cut off in the middle, with exit code 0, is read as plain text and is not a failure on 2.1.295 and 2.1.335 (the guard writes its one line at once). Builds from npm were tried with the plugin loaded by `--plugin-dir`: 2.1.196, 2.1.266, 2.1.269 and 2.1.270 refuse the manifest ("invalid manifest" on `userConfig.mode`); 2.1.271, 2.1.273, 2.1.282, 2.1.299 and 2.1.335 load it and answer the status and on commands, `${CLAUDE_PROJECT_DIR}` in the status command file is filled in on each, and full sessions on 2.1.271 and 2.1.335 got a trivial test file sent back. The events and their fields were also seen on 2.1.196 and 2.1.332 (the documentation dates `prompt_id` to 2.1.196). Where the event does not reach the plugin, the on command says that the hook did not run, and nothing is sent. A hook event that carries no session id or no prompt id is skipped: nothing is recorded from it and nothing is judged on it. Verified on macOS, Node.js 24; `claude plugin validate` on 2.1.335 accepts the manifest, and the tests pass on Node.js 20.3.1 as well as on 24. `plugin.json` also declares the one host the plugin reaches, `ai-gateway.vercel.sh` (`network.hosts`); Claude Code lists it and does not allow or block anything by it.

## Benchmark

`benchmark/` holds a rubric ([`rubric.md`](benchmark/rubric.md)), 7 seed items with **provisional** labels ([`items.json`](benchmark/items.json)) and a runner:

```sh
node benchmark/run.mjs --dry-run     # list items and models; sends nothing
node benchmark/run.mjs --smoke       # 2 items, default model; needs AI_GATEWAY_API_KEY
node benchmark/run.mjs --models perplexity/pplx-decider-v1.3,liquid/d1.2 --cutoff 0.9
```

`--models` and `--cutoff` need a usable value; without one the runner stops with exit code 2 instead of running something else. For each model it prints the scores per item and the counts at the cutoff. `wrongPurge` (a `keep` item listed) is the number that matters most. Seven items cannot pick a model; the full set and the nine-model comparison are tracked in the repository's issues.

## Development

```sh
node --test plugins/purge-useless-tests/tests/*.test.mjs
claude plugin validate plugins/purge-useless-tests
```

The glob is left for the shell to expand: `node --test` expands a quoted one only from Node.js 21, and the plugin runs on 20.3.

The tests start a local gateway on a loopback port. `PURGE_USELESS_TESTS_GATEWAY_URL` points the plugin at such a gateway; it is honoured for a loopback address only, and the configured key is never sent there. The tests of the Codex version (`tests/codex-*.test.mjs`) feed it hook events shaped as Codex 0.172.0 sends them; `PURGE_USELESS_TESTS_DATA` moves its records for a test. `.codex-plugin/plugin.json` has its own `version`: change it together with `.claude-plugin/plugin.json` (a test compares them). It also declares `"commands": []`: without it Codex turns `commands/*.md` into skills at install time, and those name Claude Code.

## Changes

- **0.1.4** — The default model is `perplexity/pplx-decider-v1.3`. The old default gets `HTTP 403, no_providers_available` from the live gateway (#11).
- **0.1.3** — The guard refuses a call when it cannot run (`"onFailure": "block"`, needs Claude Code 2.1.295); the on command records the key it was given for, and a turn end with another key sends nothing (`PUT-KEY-CHANGED`); queued prompts measured (#43, #44, #45).
- **0.1.2** — Codex CLI version: the same check for test files that Codex creates with `apply_patch`, through `codex/cli.mjs` and `.codex-plugin/plugin.json` (installs with `codex plugin add`); turned on by `cli.mjs on` run in your own terminal, which refuses without a terminal and inside a Codex tool call; records kept apart from Claude Code's; a `UserPromptSubmit` hook adds one paragraph of developer context at the start of a turn in a project that is on, which took Codex from deleting the sent-back file in 0 of 4 runs to 4 of 4 in the first measurements, and to 1 of 5 in a later check (see [Why that context](#codex-cli)); the manifest keeps Codex from turning the Claude Code commands into skills; the shell guard also reads `on` and `off` in quotes and when a shell builds the word.
- **0.1.1** — Fixes from the final review of 0.1.0: the consent guard no longer refuses a commit message, a pull request body or a search that only mentions the on or off command next to `claude`; test files with letters of any script or a `$` in their path are judged; the typed status command is answered by the hook with the project Claude Code names (no folder name is put into a shell command line, and what a snapshot file holds is shown as plain text), names the project, and says when it has no data directory; a turn that another plugin's `Stop` hook continued is checked, and one turn-end check of a session runs at a time; a lasting skip is named once, and a file kept after an unfinished write says so; a test file whose helper another file of the session uses (or a Go file with `TestMain` or `init`) is kept before anything is sent, and so is one when a file that may use it cannot be read; the send-back says that you turned the plugin on; the consent guard also refuses wrappers, interpreters fed through a here-document, here-strings and arithmetic lines, runs in linear time, and does not depend on the data directory; the turn-end lock is named by a time slot, so a stale one is never taken over, and holds an owner token; a start after a failed write that finds the file there is the person's; the ignore check has a time budget, is asked again without holding up the thread right before each request, and the consent is read again after it; a turn whose only write never reported back is looked at; `keep` patterns match a letter outside the basic plane with `?`; a test whose import sits in a template's interpolation gets no guessed subject; grouped Go declarations count as names a file defines; a Basic credential in a header object is found; `--models=a,b` is read; a replacement character the author wrote is valid text; unusable `keep` patterns are reported; `plugin.json` declares the gateway host and Claude Code 2.1.271 as the minimum; the internal-failure line names its stage and an error code; hardening of the credential scan, of what is read as text, of the ignore check before each request, of how the file under test and the project file are read, and of how the project directory appears in the send-back.
- **0.1.0** — First version: turn-end check of test files Claude created, send-back and report modes, turned on per project by a typed command, status command, benchmark runner with seed items.

## License

[MIT](../../LICENSE)
