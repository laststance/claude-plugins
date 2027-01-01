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

Tested with Claude Code 2.1.358 on macOS.

## Open it

Click `[▢]` at the right of the row under the prompt, press ctrl+x s, or type `/sidepanel`. The same again hides it. Tabs, chats and the places you were reading come back.

A new tab asks what you want in it: `Changes` or `Side chat`. `+` adds a tab, `×` closes the one that shows. `⤢` gives the panel the whole window, and Esc brings it back; the text in your prompt waits meanwhile.

Claude Code gives a panel at most 45% of the terminal's width. Drag its border to change that. Claude Code remembers one width for the panels of all mods, so if you have ever dragged one, this one opens just as wide. In a terminal under 110 columns it stands above the prompt.

## Changes

- `Branch` compares your branch and your uncommitted edits with the base branch, `Unstaged` and `Staged` do what Git calls them. The base is the default branch of `origin`; click it to pick another.
- New rows appear as Claude works, and the line you read stays where it is.
- Click a bar of `unmodified lines` to open them. Click a line that ends in `…` to see all of it.
- `⟳` reads again, `◧` switches between unified and split, `≡` collapses all files, `▥` shows and hides the file tree.
- `Open PR` opens the branch's pull request in your browser. It needs the [GitHub CLI](https://cli.github.com).

Changes only reads: no commit, no staging, no `git fetch`. In a partial clone Git itself downloads the contents of files it needs for the diff, as it does for every `git diff`. Edits made outside Claude Code show after `⟳`.

## Side chat

- The agent starts as a copy of your main chat: the same messages, tools, model and permission mode.
- Your main chat can work at the same time, and learns nothing of the side chat.
- A new chat takes the keys at once. If your prompt holds text, Claude Code leaves them there: click the field first.
- Enter sends, `\` then Enter starts a new line. A question you send while an answer runs waits for its turn. `■` stops an answer.
- You can have several. `claude --resume` brings them back with the session.
- `×` closes a chat for good. To keep it, hide the panel.
- When you leave Claude Code or type `/clear`, questions that still wait go back into the field, over the text you have not sent. They come back with the session, and none goes out by itself.
- `×` and `/clear` also stop the subagents of a chat. When only a command still runs, it goes on, as `1 shell` under the prompt. Turning the plugin off stops both.

A side chat has the rights of the main chat and works on the same files. With `bypassPermissions` it edits without asking, as the main chat does.

## What it costs

- Changes: no tokens.
- Side chat: each question is a request that carries the main chat's conversation up to the point where the side chat began, and the side chat itself. The title of a chat is one short request to Haiku.

## Only in the terminal

The desktop app, VS Code and `claude -p` stay as they are: the mod registers and draws nothing there.

## Limits

- Claude Code does not wrap the text in the field of a side chat: a long line moves sideways while you type.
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
node ./plugins/sidepanel/tests/fixtures/recordGit.mjs  # record Git's output for the tests again
```

The design is in [docs/designs/sidepanel.md](../../docs/designs/sidepanel.md).

## License

[MIT](../../LICENSE)
