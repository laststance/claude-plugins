# disallow-todos-md

A Claude Code mod that keeps follow-up work out of a `TODOS.md` file. It refuses any write that would create or change a file named `TODOS.md` or `TODO.md` (any directory, any letter case), by a file tool, an MCP tool or a shell command, and tells Claude to file the item as an issue in the project's tracker instead.

![A write to TODOS.md is refused, and Claude files the item as a GitHub issue instead](docs/disallow-todos-md.gif)

```
⏺ Write(TODOS.md)
  ⎿  disallow-todos-md: refusing to write /repo/TODOS.md. Follow-up work is tracked in the project's issue
     tracker, never in a TODOS.md or TODO.md file. File each item as an issue instead (on GitHub:
     `gh issue create --title "..." --body "..."`) and link the pull request to it. If the repository already
     has a TODOS.md, move its open items to issues and delete the file (`git rm`); reading, searching,
     deleting and renaming it away are still allowed.
```

## Why

Follow-up work belongs in the project's issue tracker (for a GitHub repository, GitHub Issues), not in a file that goes stale in the repository. Agent workflows (gstack's `/ship` and `/review` among them) still like to write their deferred findings into a `TODOS.md`. A rule in a prompt is easy to forget by the time the write happens, so this mod answers at the tool call, where the agent can still do the right thing.

## What it refuses

A tool call is read before it runs. Nothing else of a call is touched.

| Tool | Refused |
| --- | --- |
| `Write`, `Edit`, `MultiEdit`, `NotebookEdit` | a path whose last component is `TODOS.md` or `TODO.md` |
| MCP tools (`mcp__*`) | a path in the input whose last component is `TODOS.md` or `TODO.md`, unless the tool only reads or deletes (below) |
| `Bash`, `PowerShell`, `Monitor` | a command that creates or changes such a file, in any of the forms below |

An MCP tool is read by its input, not by what its server does: a path field (`path`, `file_path`, `filePath`, `relative_path`, `filename`, `name`, `target`, `to`, `destination`, `output`, `uri`, …), a path inside a list or object of the input (`files: [{ path, content }]`), or a key of a map under a path field (`files: { 'TODOS.md': … }`). The tool is let through when a word of its own name, the server's name left out, starts with a reading verb (`read`, `get`, `list`, `search`, `find`, `view`, `show`, `describe`, `query`, `inspect`, `parse`, `check`, `fetch`, …) or with `delete` or `remove`, and no word starts with a writing verb (`write`, `create`, `update`, `put`, `append`, `patch`, `replace`, `edit`, `insert`, `save`, `push`, `upload`, `modify`, `overwrite`, `rename`, `move`, `copy`): `search_and_replace` and `get_or_create_file` write. A tool that writes something that is not a file (`add_comment_to_pending_review`, `create_pull_request_review`: its `path` is the line a comment is left on) is let through too, unless its name also names a file. A move, rename or copy tool is read like `mv`: its source (`from`, `source`, or `path` beside a `new_path` or `to`) is not written, and a source moved into a directory keeps its name. A field that holds a shell command line (`command`, `cmd`, `script`), as the tools that run one for Claude have, is read as a shell command whatever the tool is called, once as a POSIX shell line and once as a PowerShell one. A note named without its extension (Serena's `memory_name: 'TODOS'`) is the file `TODOS.md`. So Serena's `create_text_file`, `replace_content` and `replace_in_files`, GitHub's `create_or_update_file` and `push_files`, and Obsidian's `obsidian_put_content`, `obsidian_append_content` and `obsidian_patch_content` are refused on `TODOS.md`, and `get_file_contents` and `obsidian_delete_file` are not.

| Form of a shell command | Examples |
| --- | --- |
| Redirection | `> TODOS.md`, `>> ./TODOS.md`, `>| TODOS.md`, `&> TODOS.md`, `2> TODOS.md`, `3<> TODOS.md`, `: > TODOS.md` |
| Heredoc, here-string | `cat >> TODOS.md <<'EOF' … EOF`, `cat <<EOF >> TODOS.md … EOF`, `cat <<< 'x' > TODOS.md` |
| `tee`, `sponge`, `touch`, `truncate`, `ed`, `sort -o` | `… \| tee -a TODOS.md`, `touch TODOS.md`, `truncate -s 0 TODOS.md`, `sort -u -o TODOS.md TODOS.md` |
| `cp`, `mv`, `ln`, `install`, `rsync`, `git mv` onto the name | `cp notes.md TODOS.md`, `mv notes.md TODOS.md`, `ln -s notes.md TODOS.md`, `rsync -a notes.md TODOS.md`, `git mv notes.md TODOS.md` (a `git mv -n` only shows the move) |
| The same into a directory, which keeps the name | `cp /tmp/TODOS.md .`, `cp -t docs /tmp/TODOS.md`, `mv TODOS.md docs/` |
| In-place editors, and the `w` command of sed | `sed -i`, `sed -i ''`, `sed --in-place`, `perl -pi -e`, `perl -i.bak`, `ruby -i`, `awk -i inplace`, `sed -n 'w TODOS.md'` |
| Downloads, `dd`, `git --output` and `gh api` | `curl -o TODOS.md`, `wget -O TODOS.md`, `dd of=TODOS.md`, `git diff --output=TODOS.md`, `gh api -X PUT repos/o/r/contents/TODOS.md -f content=…` (a `GET` reads it); also `curl -O URL/TODOS.md` and a plain `wget URL/TODOS.md`, which save the download under the name the URL ends in (the refusal names that file, never the URL, which may carry a signature), and the cookie jar, header dump and log of `curl -c`, `curl -D` and `wget -o` |
| An interpreter one-liner, or a script it reads from a heredoc | `python3 -c "open('TODOS.md', 'a')…"`, `python3 - <<'PY' … Path('TODOS.md').write_text(…) … PY`, `node -e "fs.appendFileSync('TODOS.md', …)"`, `ruby -e`, `perl -e`, `php -r`, `deno eval`, `bun -e`, `awk 'BEGIN { print > "TODOS.md" }'` |
| Behind another command or shell | `sudo tee …`, `env`, `env -S '…'`, `time`, `timeout 5`, `nohup`, `flock FILE …`, `xargs`, `bash -c '…'`, `su -c '…'`, `watch '…'`, `find … -exec sh -c '…' \;`, `eval '…'`, `bash <<EOF … EOF`, `$( … )` (also in an unquoted heredoc), backticks, `( … )`, `FILE=TODOS.md; echo x >> "$FILE"`, `export FILE=TODOS.md; bash -c 'echo x >> "$FILE"'`, `FILE=TODOS.md bash -c 'echo x >> "$FILE"'`, `bash -c 'echo x > "$1"' _ TODOS.md`, `for f in TODOS.md; do … >> "$f"`, `echo x > "${OUT:-TODOS.md}"`, `touch {TODOS,x}.md`, `echo x >! TODOS.md` |
| PowerShell, cmd | `> TODOS.md`, `Out-File`, `Set-Content`, `Add-Content`, `Clear-Content`, `New-Item`, `Tee-Object`, `Copy-Item`, `Move-Item`, `Rename-Item` onto the name, `Invoke-WebRequest -OutFile` (also abbreviated: `-o`, `-Pa`), a list `Set-Content notes.md, TODO.md`, `$r = Invoke-WebRequest … -OutFile TODO.md`, `[IO.File]::WriteAllText('TODOS.md', …)` (in any letter case), `iex '…'`, `cmd /c "echo x > TODOS.md"` |

## What it allows

| Allowed | Examples |
| --- | --- |
| Reading and searching it | `Read`, `Grep`, `Glob`, an MCP tool such as GitHub's `get_file_contents`, `cat TODOS.md`, `grep -n TODO TODOS.md`, `sed -n '1,20p' TODOS.md`, `git log -p -- TODOS.md`, `gh issue create --body-file TODOS.md` |
| Deleting it | `rm TODOS.md`, `git rm TODOS.md`, `unlink`, `find . -name TODOS.md -delete`, `Remove-Item`, an MCP tool such as `obsidian_delete_file` |
| Moving or copying it away from the name | `git mv TODOS.md BACKLOG.md`, `mv TODOS.md docs/backlog.md`, `cp TODOS.md TODOS.md.bak` |
| Another file | `MY_TODOS.md.bak`, `TODOS.md.bak`, `TODOS.mdx`, `TODO`, `TODOS.txt`, `.TODOS.md`, `docs/TODOS.md/notes.txt` |
| Text that only mentions it | `git commit -m "Move TODOS.md to issues"`, `echo "see TODOS.md" > notes.txt`, a heredoc body that `cat`, `git` or `gh` takes as data |

## Edge cases

- **A name inside another word is another file.** Only the last component of a path counts, and it has to be the whole name: `docs/Todos.MD` is refused, `MY_TODOS.md.bak` is not.
- **A path is read as the shell reads it.** Quotes, `./`, `$PWD/`, `~/` and a name split by quotes or escapes (`TO''DOS.md`) all spell the same file, so all are refused. So are the spellings Windows treats as the same file: `TODOS.md.`, `TODOS.md::$DATA`.
- **The name the file ends up with decides.** `mv TODOS.md BACKLOG.md` is allowed, `mv notes.md TODOS.md` and `mv TODOS.md docs/` are not (the name is kept). A plain word with no extension (`mv TODOS.md archive`) may be a directory that only the file system knows, so it is refused too; give the new name an extension. `touch -r TODOS.md other.md` only reads it for its time, so it runs.
- **A variable the command line assigned is followed**, one set anywhere else is not known. `FILE=a cmd` sets it for `cmd` alone, as the shell does, what a subshell `( … )` or `$( … )` assigns is gone when it ends, and a `$` in single quotes or after a backslash is text, not a variable. `eval` and `bash -c` read the variables of the shell around them (all of them, not only the exported ones).
- **A script is judged by its writes.** One that reads `TODOS.md` and writes another file, or copies or moves it to another name, runs. One in which the name is the whole argument of a write (`open(…, 'w')`, `writeFileSync`, `Path(…).write_text`, `Path(…).rename('TODOS.md')`, `file_put_contents`, a copy onto it, a `>` in front of it, also in a shell command inside a string) does not. A variable that holds the name stands for it until the script gives it another value. An interpreter runs the code it is given (`-c`, `-e`, a heredoc), not the arguments it passes on: `python3 -c 'print(sys.argv[1])' "open('TODOS.md', 'w')"` runs.
- **A repository that already has a `TODOS.md` can still be cleaned up.** Read it, file each open item as an issue, then `git rm` it.

## Install

At the prompt of a Claude Code terminal session:

```text
/plugin install disallow-todos-md@laststance
```

The `laststance` marketplace has to be added first (`/plugin marketplace add laststance/claude-plugins`); this adds it when it is missing:

```text
/plugin install disallow-todos-md --marketplace laststance/claude-plugins
```

From a shell:

```sh
claude plugin install disallow-todos-md@laststance
```

Pick a scope (user scope covers every project).

## Requirements

- Claude Code 2.1.287 or later (the tests pass on 2.1.287 and on 2.1.335).

Nothing else: the mod runs inside Claude Code, on every platform it runs on.

## Limits

This is a guardrail against a habit, not a security boundary.

- It goes by name. `TODO.txt`, `TODO`, `docs/backlog.md` and any other file that holds follow-up work are not refused.
- Only the tools above are read. A write by an editor you start, or through a tool that is neither a file tool, a shell tool nor an `mcp__*` tool, is not seen.
- An MCP tool is read by names. One that takes the path in a field not named like a path (`path`, `file_path`, `filePath`, `relative_path`, `filename`, `name`, `target`, `to`, `destination`, `output`, `uri`, …) is not seen, and an input nested more than 16 levels is not read. A tool whose name says it uploads or sends a file (`upload_file`, `send_file`) is read as one that writes it, though it may only read the local file, and a tool that navigates to a `uri` is read as one that writes it too: those refusals are the price of not missing `create_or_update_file`. A text field that only mentions the file (`content`, `message`) is not read.
- A shell command is read as text and never run, so a path that is only known at run time is not known: a variable set elsewhere, `"$(…)"`, a glob such as `TODO*.md`, or a script file (`python3 migrate.py`) are not looked into. Code piped into an interpreter (`cat script.py | python3`) is not read, nor a wrapper beyond the usual ones (`uv run`, `npx`, `parallel`, `docker exec`, `ssh`). A name that arrives on standard input (`echo TODOS.md | xargs touch`) is not known.
- An interpreter's flags end at the script file it is given (`python3 tool.py -c '…'` runs `tool.py`), which the reader knows by its extension (`.py`, `.js`, `.rb`, …); a script with another name keeps its arguments read as flags.
- Programs that write a file but are not in the lists above are not read: archive extractors (`tar -x`, `unzip`), formatters and fixers with a write flag (`prettier --write`, `eslint --fix`), editors you start. Only the ones above are.
- A command line that assigns more than 200 variables keeps the first 200, and up to 200 more that hold a protected name; one whose variables would expand to more than a million characters is read with the rest left unexpanded. A word with more than 8 braces, or that would spell out more than 64 words, is read as it is written.
- The name match is global and has no switch: a file called `todo.md` or `TODO.md` in any directory and letter case is refused, including ones that are not a backlog (`.claude/commands/todo.md`, `.github/ISSUE_TEMPLATE/todo.md`, a test fixture). Write such a file under another name, or turn the plugin off for the work.
- A script is read as text too. A path built by joining or dividing (`os.path.join(root, 'TODOS.md')`, `Path('docs') / 'TODOS.md'`, `path.join(dir, 'TODOS.md')`) is known; one built by adding strings (`'docs/' + name`) is not. A shell command spelled inside a script's string is read only for a `>` or `>>` in front of the name, and a markdown quote written like one (`print('see > TODOS.md')`) is read as a redirection too. Nor does the reader tell code from text in a script: one that only prints an example of a write (`print("open('TODO.md', 'w')")`) is refused like one that does it, and a write that is built inside a string and run (`exec("open('TODOS.md', 'w')")`) is read all the same.
- A `cp` or `mv` of a protected file to a plain word that has an extension (`docs.d`) is taken for a file, though it may be a directory; one to a plain word with none (`archive`) is taken for a directory, so it is refused.
- A PowerShell parameter abbreviation is read as a path parameter when it starts one (`-Pa`, `-o`), even when another parameter of that cmdlet starts the same way.
- Bringing a committed copy back (`git checkout -- TODOS.md`, `git restore`, `git stash pop`) is not looked at: it restores content the repository already has. Nor is a patch that changes the file (`git apply`, `patch`), whose text is not read.
- A command of more than 2,000,000 characters, or inside five or more shells (`bash -c "bash -c '…'"`), is passed on unread.
- A hook that fails is passed by, as Claude Code does for any hook: a guard that breaks does not stop your commands and edits. Run `claude --debug` to see whether one did.

## How it works

A `tool.call` hook reads each call before it runs. A file tool is judged by the path in its input, an MCP tool by the path fields of its input and by whether its name says it only reads or deletes. A shell command is split into its commands the way a shell does, with its quotes, heredocs, `$( )`, `;`, `&&` and `|` (PowerShell has its own quoting and cmdlets), and each command by what it writes. When one writes a protected file, the hook answers `{ deny }` with the text above, and the tool never runs. Nothing is stored or sent anywhere.

## Development

```sh
claude --plugin-dir ./plugins/disallow-todos-md
claude plugin validate ./plugins/disallow-todos-md
claude plugin test ./plugins/disallow-todos-md
```

The shell rules are in [`hooks/utils/findShellWrite.ts`](hooks/utils/findShellWrite.ts), the reader that splits a command line in [`hooks/utils/parseCommands.ts`](hooks/utils/parseCommands.ts), and the script patterns in [`hooks/utils/findScriptWrite.ts`](hooks/utils/findScriptWrite.ts). Each form has a test in [`tests/`](tests).

## License

[MIT](../../LICENSE)
