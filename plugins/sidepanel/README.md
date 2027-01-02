# sidepanel

A Claude Code mod that adds a side panel to the terminal, run by mouse. It has tabs, and each tab holds one of two tools:

- **Changes**: the Git diff of your project, file by file, with a file tree.
- **Side chat**: a chat with an agent that knows your main chat, while the main chat goes on undisturbed.

![The panel opens beside the chat; Changes shows the diff and its file tree, then a side chat answers a question while the main chat works](docs/sidepanel.gif)

## Install

At the prompt of a Claude Code terminal session:

```text
/plugin install sidepanel --marketplace laststance/claude-plugins
```

From a shell:

```sh
claude plugin install sidepanel --marketplace laststance/claude-plugins
```

The panel needs [fullscreen rendering](https://code.claude.com/docs/en/fullscreen), since Claude Code takes no mouse input without it. Turn it on once:

```text
/tui fullscreen
```

Tested with Claude Code 2.1.358 on macOS. `Last turn` needs Git 2.34 or later.

## Open it

Click `[▢]` at the right of the row under the prompt, press ctrl+x s, or type `/sidepanel`. The same again hides it. Tabs, chats and the places you were reading come back.

A new tab asks what you want in it: `Changes` or `Side chat`. `+` adds a tab, `×` closes the one that shows. `⤢` gives the panel the whole window, and Esc brings it back; the text in your prompt waits meanwhile.

Claude Code gives a panel at most 45% of the terminal's width. Drag its border to change that. Claude Code remembers one width for the panels of all mods, so if you have ever dragged one, this one opens just as wide. In a terminal under 110 columns it stands above the prompt.

## Changes

- `Branch` compares your branch and your uncommitted edits with the base branch, `Unstaged` and `Staged` do what Git calls them. The base is the default branch of `origin`; click it to pick another.
- `Commit` shows one commit: the newest one until you click it and pick another from the list. `Commit` picked once more in the first menu brings the newest one back.
- `Last turn` shows what the newest turn of your main chat changed, with whatever tool, commits and subagents included. It knows that also when Changes was closed meanwhile.
- New rows appear as Claude works, and the line you read stays where it is.
- Click a bar of `unmodified lines` to open them. Click a line that ends in `…` to see all of it.
- `⟳` reads again, `◧` switches between unified and split, `≡` collapses all files, `▥` shows and hides the file tree.
- `Open PR` opens the branch's pull request in your browser. It needs the [GitHub CLI](https://cli.github.com).

Changes only reads: no commit, no staging, no `git fetch`. It reads from a copy of the Git index in a temporary folder, so it does not lock yours, and deletes the copy right after. In a partial clone Git itself downloads the contents of files it needs for the diff, as it does for every `git diff`. Edits made outside Claude Code show after `⟳`.

For `Last turn` the mod records your files at the start of each turn, and again at its end when a tool may have changed something. It copies changed files that are not staged and untracked files, but none that Git ignores, into a temporary folder that only you can read. The next turn, `/clear` and leaving Claude Code delete it. If Claude Code is killed, the system deletes it with its other temporary files. Your repository stays as it is.

## Side chat

- The agent starts as a copy of your main chat: the same messages, tools, model and permission mode. But it cannot change your files.
- Your main chat can work at the same time, and learns nothing of the side chat.
- A new chat takes the keys at once. If your prompt holds text, Claude Code leaves them there: click the field first.
- Enter sends, `\` then Enter starts a new line. A question you send while an answer runs waits for its turn. `■` stops an answer.
- You can have several. `claude --resume` brings them back with the session.
- `×` closes a chat for good. To keep it, hide the panel.
- When you leave Claude Code or type `/clear`, questions that still wait go back into the field, over the text you have not sent. They come back with the session, and none goes out by itself.
- `■`, `×` and `/clear` also stop the subagents of a chat. A command or a workflow goes on, and has its own line under the prompt. Turning the plugin off stops the commands too.

### It changes none of your files

This holds in every permission mode, also with `bypassPermissions`, and for the subagents, workflows and skills of a side chat. Your main chat edits as before.

- Skills work, and can save what they make. `/learn-html`, for example, writes its page to `/tmp`. A new `.html` page can go to any folder that is neither in the project nor in another Git repository, and every other file to temporary folders (`/tmp` and `$TMPDIR`).
- Any other `Write` or `Edit` is refused, and so is every other tool that Claude Code does not mark as reading. For a tool of an MCP server the mark comes from the server, so one that only reads but does not say so is refused too.
- A command that only reads, such as `git log`, runs as in the main chat.
- Any other command runs with its writes locked by macOS: `gh pr view` works, and a write outside temporary folders fails with `Operation not permitted`. The scripts of skills run this way too. `ps` and `sudo` do not work there.
- A side chat can send messages only to agents it started, not to your main chat. After a restart of Claude Code it has to start new ones.

What the lock does not cover:

- The commands that Claude Code runs while it loads a skill, written as `` !`command` `` in its text. They come from the skill's author. The side chat can only add plain arguments.
- A program that a command asks to do something: an app that `open` starts, or a tmux server or Docker that runs already.
- Things that are no files on your Mac: `gh pr merge` works.
- Git repositories in temporary folders, for commands. `Write` and `Edit` are refused there too.
- The worktrees that a workflow or an agent's own definition asks for. They are made in `.claude/worktrees` and removed afterwards.

On Linux there is no such lock, so a command that could write is refused. The same goes for macOS when you have turned on the sandbox of Claude Code (`sandbox.enabled`): then these commands fail with `sandbox_apply: Operation not permitted`.

## What it costs

- Changes: no tokens.
- The record for `Last turn`: a turn does not wait for it, but its first tool call that may write does. That is a few hundredths of a second in a small repository and about 0.6 seconds in one with 60,000 files. After 5 seconds the tool goes on, and that turn has no record.
- Side chat: each question is a request that carries the main chat's conversation up to the point where the side chat began, and the side chat itself. The title of a chat is one short request to Haiku.

## Only in the terminal

The desktop app, VS Code and `claude -p` stay as they are: the mod registers and draws nothing there.

## Limits

- Claude Code does not wrap the text in the field of a side chat: a long line moves sideways while you type.
- `Last turn` has no record with more than 10,000 changed and untracked files, with more than 256 MiB of them, or with more than 200 that are over 4 MiB each. The panel says so. An edit deep inside another Git repository in your project does not show. When a command that Claude left in the background ends, your own edits since the turn count too.
- Unmodified lines do not open in files that Git changes on their way to the disk, as with Git LFS. The panel says so.
- After `/compact` during an answer the main chat shows a line `Task "" still running in background`. Claude does not get it, only you see it.
- While a side chat answers, the row under the prompt says `/tasks to see subagents`.
- Side chat needs Claude's Agent tool. Without it, as with `--tools Read`, a question ends with `Failed`.

## Development

```sh
claude --plugin-dir ./plugins/sidepanel   # load from source
claude plugin validate ./plugins/sidepanel
claude plugin test ./plugins/sidepanel
node ./plugins/sidepanel/tests/independence.mjs        # each tool without the other
node ./plugins/sidepanel/tests/writeLock.mjs           # what the write lock lets through, on macOS
node ./plugins/sidepanel/tests/fixtures/recordGit.mjs  # record Git's output for the tests again
```

The design is in [docs/designs/sidepanel.md](../../docs/designs/sidepanel.md).

## License

[MIT](../../LICENSE)
