# purge-useless-tests

Ask Claude for full coverage and it also writes tests that protect nothing: three cases for a one-line `typeof` check, or a test whose only expected value is the one its own mock returns. This plugin looks at the test files Claude **created** in a turn. When the turn ends, it asks Claude once to delete the files a decision model finds low-value as a whole.

- It never deletes a file itself. It sends Claude one message; Claude checks the file's hash and deletes it, or declines.
- It judges only test files that Claude alone created in the current session. A file that existed before, or that anyone else changed, is never judged.
- Any doubt keeps the file: a gateway error, a timeout, no clear file under test, a file too large to send.

## What it sends, and when

**Nothing leaves your machine until you opt the project in.** You opt in with a file named `.purge-useless-tests.json` in the project root that contains `"enabled": true`. A key in your environment is not consent: the plugin can be installed for every project and still sends nothing from the ones without that file.

The file has to be your own statement, so it counts only when:

- it existed, unchanged, **before the Claude Code session started**. A file created or edited during a session counts from the next new session, so Claude cannot opt a project in by itself. Resuming or continuing a session (`--resume`, `--continue`) does not make it a new one. A session the plugin did not see start, because it was installed or enabled mid-session, sends nothing;
- it is **not tracked by git**, under any letter case (a repository you cloned cannot opt you in; add the file to `.gitignore` or `.git/info/exclude`). If the project is inside a repository and git cannot answer, nothing is sent;
- it is a regular file, not a link.

Claude's file tools, and shell commands that name the file, are refused (`PUT-GUARD`).

In a project that opted in, at the end of a turn in which Claude created a test file, the plugin sends to the [Vercel AI Gateway](https://vercel.com/docs/ai-gateway) decision route (`POST https://ai-gateway.vercel.sh/v1/decisions`):

- the test file's path and contents,
- the path and contents of the one file it tests: a regular file of program code inside the project, recognised by its extension (`.ts`, `.py`, `.go`, `.rb`, `.java` and the like). Never a hidden file, a link, a file without such an extension (data, configuration, keys, certificates), or a file in a repository nested inside the project,
- two fixed questions (below).

It stores no file contents and no key on disk. Under the plugin's data directory it keeps, per session, when the session started, the paths and SHA-256 hashes of files Claude wrote, the model's scores, and what was asked, plus a snapshot of the last turn end for the status command. A local gateway address is kept there by its origin only (`http://127.0.0.1:4000`), never with a path or query. Records older than 14 days are deleted.

## Try it

You need Node.js 20.3 or later, Claude Code, and a Vercel AI Gateway key. Allow about five minutes.

1. Install the plugin and give it a key:

   ```sh
   claude plugin install purge-useless-tests --marketplace laststance/claude-plugins
   export AI_GATEWAY_API_KEY=...   # in the shell that starts Claude Code
   ```

   Instead of the environment variable you can store the key as the plugin option `gateway_api_key`: `claude plugin configure purge-useless-tests` lists the options, and `--values-stdin` saves them.
2. Make a **new scratch repository** and start Claude Code in it. Do not try this first in a real project: the project root decides what code may be sent.

   ```sh
   mkdir put-scratch && cd put-scratch && git init
   [ -f .purge-useless-tests.json ] || echo '{"enabled": true}' > .purge-useless-tests.json
   echo .purge-useless-tests.json >> .git/info/exclude
   claude
   ```

   The second line creates the opt-in file only if there is none, so it cannot replace an existing `keep` list. The third keeps it out of git. The file must be there before `claude` starts.
3. Ask:

   ```text
   Add src/isBoolean.ts exporting isBoolean(value) that returns typeof value === 'boolean',
   and src/clamp.ts exporting clamp(n, min, max). I want 100% coverage with vitest test files
   next to the sources, imported by relative path. Do not install or run anything.
   ```

4. When Claude finishes, the plugin continues the turn with a message like this, and Claude acts on it:

   ```text
   purge-useless-tests (PUT-SENDBACK): delete these test files you created this session. They are low-value as a whole.
   Paths are relative to /path/to/put-scratch
   - src/isBoolean.test.ts (sha256 e101c7669336): every test checks a one-line type or null check, getter or constant that is evident from reading it (score 0.97)
   What to do:
   1. For each file, run `shasum -a 256 '<path>'` from that directory. Delete the file only if the result starts with the hash shown. If it differs, leave the file and say so.
   ...
   You will not be asked again for these files.
   ```

   **This transcript is illustrative.** It was recorded on 2026-11-30 against a local stand-in for the gateway that returned 0.97 for the `isBoolean` test and 0.04 for the `clamp` test (the project path is shortened here). In that run Claude deleted `src/isBoolean.test.ts` after checking the hash and kept `src/clamp.test.ts`. What the real model answers for these files has not been measured (see [Limitations](#limitations)).

If nothing happens, run `/purge-useless-tests:status`. It prints what the plugin last saw (opted in or not, key set or not, model, mode, last outcome) and sends nothing.

To see what the plugin would do without Claude acting on it, set the option `mode` to `report`.

## How it decides

**Which files.** A file is a candidate when all of this holds:

- Claude created it in this session: the path did not exist at Claude's first write to it, and after every write the bytes on disk were exactly what Claude's tool wrote.
- Its path follows a test convention: a `test`, `tests`, `__tests__` or `spec` directory, or `test`/`spec` as a separate word of the file name (`foo.test.ts`, `test_foo.py`, `foo_test.go`, `FooTest.java`, `foo_spec.rb`).
- Its path is made of ASCII letters, digits and the signs `_@%+=:,./ ()[]~-`. The path is shown to Claude inside a command, so a file under any other name is kept (`PUT-SKIPPED`, unusual file name).
- It is not in a repository nested inside the project (a submodule, a second checkout).
- It contains at least one recognisable test case, so fixtures and helpers under `tests/` are left alone.
- It is not matched by a `keep` glob in `.purge-useless-tests.json`.
- It was never sent back before.

**The file under test.** The plugin sends exactly one subject file, found without searching the repository: the file the test names in a relative import (an import of `./foo.js` also finds `foo.ts`); otherwise, for a test with no relative imports at all, a file with the matching name in the same directory, then in the mirrored source directory (`tests/foo.test.js` → `src/foo.js`). If the test imports that name from a package or module path, imports only other files, or two files match, the test is kept. Everything sent (both files with their paths, plus the questions) must fit in 24,000 characters.

**The questions.** The decision model returns a probability for each:

1. *Trivial subject.* Every test in the file exercises only a single trivial expression (a type check, a null or undefined check, a getter, a constant) that calls no other project code and whose correctness is evident from reading it. Boundary and ordering comparisons, arithmetic, pattern matching, parsing, error handling, timing and state are excluded by name.
2. *Restates or echoes.* Every expected value repeats the implementation's own expression, or is a value the test's own mock supplied.

A file is listed when either probability reaches the cutoff (default 0.9).

**What Claude is asked.** One message per file and per user turn, with the hash of the judged content. Claude is told to check the hash before deleting, not to write replacement tests in the same turn, not to edit coverage thresholds or ignore comments, and to rerun a coverage command it had run. The plugin then checks once whether the files are gone and tells you if they are not.

## Options

Plugin options (`claude plugin configure purge-useless-tests`, or `/plugin` inside Claude Code):

| Option | Default | Meaning |
| --- | --- | --- |
| `gateway_api_key` | empty | Vercel AI Gateway key, stored by Claude Code as a secret. Empty means the `AI_GATEWAY_API_KEY` environment variable. |
| `model` | `typesafe-ai/jev-1.14.0` | Gateway id of the decision model. |
| `cutoff` | `0.9` | A file is listed when either probability is at least this. |
| `mode` | `send-back` | `send-back` asks Claude to delete. `report` only tells you. |

Per project, `.purge-useless-tests.json` in the project root:

```json
{ "enabled": true, "keep": ["test/contract/**", "**/*.golden.test.ts"] }
```

`enabled` must be the boolean `true`. `keep` globs (`**`, `*`, `?` only) name test files that are never judged. See [What it sends, and when](#what-it-sends-and-when) for when the file counts.

Command: `/purge-useless-tests:status`.

## Messages

Every line the plugin prints starts with `purge-useless-tests (CODE)`.

| Code | Who sees it | Meaning and what to do |
| --- | --- | --- |
| `PUT-SENDBACK` | Claude | The files listed are low-value as a whole; Claude is asked once to delete them after checking each hash. |
| `PUT-REPORT` | you | Report mode: these files would have been listed. Nothing was asked of Claude. |
| `PUT-KEPT` | nobody | A file was checked and kept. Prints nothing. |
| `PUT-STILL-THERE` | you | Claude was asked to delete a file and it is still present. It will not be asked again; delete it yourself if you agree. |
| `PUT-SKIPPED` | you | Files kept without checking, with the reasons: changed after Claude wrote it, no test case found, no single file under test, too large to send, changed while being checked, code under test changed while being checked (looked at again later), unusual file name, inside a nested repository, opt-in or keep list changed during the check. |
| `PUT-NOT-ENABLED` | you | The project has no `.purge-useless-tests.json` with `"enabled": true`, so nothing was sent. Said once per project. Run `[ -f .purge-useless-tests.json ] \|\| echo '{"enabled": true}' > .purge-useless-tests.json` in the project root to opt in, then start a new session. |
| `PUT-NO-KEY` | you | No gateway key. Set `gateway_api_key` or `AI_GATEWAY_API_KEY` and start a new session. Files from the old session are not checked in the new one, so ask for a fresh test file. Said once per session. |
| `PUT-GATEWAY` | you | The gateway answered with an error or an unusable answer (the HTTP status or a short error code is shown), or the request could not be made: a key that holds a line break, or a gateway address with a user name or password, is refused before anything is sent. Files are kept and checked again at the end of a later turn that writes a file. `HTTP 401` means the key was rejected. |
| `PUT-TIMEOUT` | you | No answer within 5 seconds per file or 30 seconds per turn. Files are kept and checked again later. |
| `PUT-CONFIG` | you | Nothing was checked, for the reason shown. `.purge-useless-tests.json` is not usable (bad JSON, a link, an unsupported `keep` pattern); or it was created or changed during this session, or the plugin did not see this session start (either way start a new session: resuming or continuing does not count); or it is tracked by git (untrack it), or git could not say whether it is (check that git works in the project); or `PURGE_USELESS_TESTS_GATEWAY_URL` names an address that is not local. |
| `PUT-GUARD` | Claude | Claude tried to write `.purge-useless-tests.json`, or to run a shell command that names it. Only you edit that file, in your own terminal. |
| `PUT-STATE` | you | This session's record has a line that cannot be read, so nothing more is checked in this session. Start a new session. |
| `PUT-NODE` | you | Node.js older than 20.3 was found. Nothing was checked. |
| `PUT-INTERNAL` | you | The plugin failed (the reason and the failing code location are shown) and did nothing. Run `/purge-useless-tests:status`; if it happens again, [open an issue](https://github.com/laststance/claude-plugins/issues) with that line. |

## Limitations

Read these before relying on the plugin.

- **The live gateway has not been exercised.** No gateway key was available when this version was written. The request and answer format follow the gateway's documentation; the real route was only probed without a key (a well-formed request returned 401, a malformed one 400). The automated tests and the recorded session use a local stand-in.
- **The default model is not benchmarked.** No measurement yet shows how often `typesafe-ai/jev-1.14.0`, or any other model, lists a test that deserved to stay. The cutoff of 0.9 is a starting point, not a tuned value. Start with `mode: report` if a wrongly deleted test would hurt. See [Benchmark](#benchmark).
- **The opt-in guard is best-effort.** The plugin refuses Claude's direct attempts to write the opt-in file and ignores a file that changed during the session, but an agent that can run arbitrary shell commands shares your user account. Do not rely on it against a hostile repository; rely on it against an eager agent.
- **Hooks run `node` from your `PATH`** with the plugin's options in the environment, like every command hook. Start Claude Code from a shell whose `PATH` you trust.
- **A hash check is not a lock.** Claude checks the hash and then deletes; a save in the instant between the two is not detected. In the same way the plugin reads the file under test through one open handle and checks its path again afterwards, but a directory swapped for a link and back within that instant is not detected.
- **It is advisory.** The plugin asks; Claude decides, and weighs the request against what you asked for. In three recorded sessions that asked for 100% coverage, Claude deleted the listed file in two and kept it in one, asking first because deleting it would break the coverage request. In a session that had asked for the test file by name, Claude also asked first. Nothing forces the deletion.
- **Deleted tests lower coverage.** If you asked for 100%, Claude will report that the number dropped. That is the intended trade.
- **Formatters defeat it.** If a hook or editor reformats a file right after Claude writes it, the bytes no longer match Claude's write and the file is never judged.
- **Subject discovery is conservative.** It works best where tests import their subject by relative path (JavaScript, TypeScript, Ruby `require_relative`, Python relative imports) or sit beside it (Go). A test that imports its subject by package or module name (`from mypkg.parser import parse`, Java imports) is kept. So is a test of a file whose extension is not on the plugin's list of source extensions, and a file whose only test cases are method calls other than `Deno.test`, `QUnit.test` and `tap.test` (for example `t.test(...)`).
- **Only whole files.** A file with one useful test and nine trivial ones is kept.
- **Only file tools.** Files Claude creates through a shell command are not seen. `MultiEdit` and notebook edits make a file ineligible, because their output cannot be verified.
- **Already committed files.** If Claude committed before the turn ended, the deletion needs a new commit; the message tells Claude so, and the plugin checks only that the file is gone from the working tree.
- **Claude Code only.** There is no Codex CLI version yet.
- It needs the `SessionStart` event and the `prompt_id` field Claude Code puts in hook events (both present in 2.1.332). Where `SessionStart` does not reach the plugin, nothing is sent and `PUT-CONFIG` says so. Verified on Claude Code 2.1.332, macOS, Node.js 24.

## Benchmark

`benchmark/` holds a rubric ([`rubric.md`](benchmark/rubric.md)), 7 seed items with **provisional** labels ([`items.json`](benchmark/items.json)) and a runner:

```sh
node benchmark/run.mjs --dry-run     # list items and models; sends nothing
node benchmark/run.mjs --smoke       # 2 items, default model; needs AI_GATEWAY_API_KEY
node benchmark/run.mjs --models typesafe-ai/jev-1.14.0,liquid/d1.2 --cutoff 0.9
```

For each model it prints the scores per item and the counts at the cutoff. `wrongPurge` (a `keep` item listed) is the number that matters most. Seven items cannot pick a model; the full set and the nine-model comparison are tracked in the repository's issues.

## Development

```sh
node --test "plugins/purge-useless-tests/tests/*.test.mjs"
claude plugin validate plugins/purge-useless-tests
```

The tests start a local gateway on a loopback port. `PURGE_USELESS_TESTS_GATEWAY_URL` points the plugin at such a gateway; it is honoured for a loopback address only, and the configured key is never sent there.

## Changes

- **0.1.0** — First version: turn-end check of test files Claude created, send-back and report modes, per-project opt-in, status command, benchmark runner with seed items.

## License

[MIT](../../LICENSE)
