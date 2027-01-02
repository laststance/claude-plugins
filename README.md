# Laststance Claude Code Plugins

Claude Code plugins and mods by [Laststance.io](https://github.com/laststance). This repository is a Claude Code plugin marketplace: each plugin lives in its own folder under [`plugins/`](plugins), or in a repository of its own, and installs on its own.

## Plugins

| Plugin | What it does | Commands |
| --- | --- | --- |
| [always-expand](plugins/always-expand) | `/expand` toggles always-expanded tool output and thinking, as ctrl+o shows them | `/expand` |
| [desktop-notification](plugins/desktop-notification) | macOS notification when Claude Code needs you; a click brings your terminal forward | (hook) |
| [disallow-todos-md](plugins/disallow-todos-md) | Refuses writes to `TODOS.md` and `TODO.md`, by file tools, MCP tools and shell commands, and tells Claude to file each follow-up item as an issue in the project's tracker instead | (mod) |
| [lsp-serena](plugins/lsp-serena) | Connects [Serena](https://github.com/oraios/serena) with its language server tools only, so Claude can rename, replace and delete code by symbol. No memory tools; made to run with serena-activate | (MCP server) |
| [open-in-editor](plugins/open-in-editor) | Opens the session's project root in your editor of choice (macOS) | `/vscode` `/cursor` `/devin-desktop` `/webstorm` `/phpstorm` `/zed` |
| [open-repo](plugins/open-repo) | Opens the session's GitHub repository in your default browser, and leaves nothing of it in the conversation (macOS) | `/repo` |
| [serena-activate](plugins/serena-activate) | Briefs Claude on Serena in the system prompt and puts its tools in front, so it is used without being asked | (mod) |
| [show-system-prompt](plugins/show-system-prompt) | Shows the system prompt of the running session, and nothing else | `/show-system-prompt` |
| [sidepanel](plugins/sidepanel) | A side panel run by mouse: the Git diff of your project file by file, and side chats with an agent that knows the main chat. Needs `/tui fullscreen` | `/sidepanel` |
| [swarm-agy](plugins/swarm-agy) | Hands parallel work to Antigravity CLI workers on Gemini models, shows them under the prompt and brings their reports back to Claude | `/swarm-agy` |
| [syntax-highlight](plugins/syntax-highlight) | Colours Claude's Bash commands and what they print (Markdown, JSON, diffs, `ls -l`, `grep -n`, `plutil -p`), and the Markdown that MCP tools return, with your editor's theme | (mod) |
| [task-list](plugins/task-list) | Shows Claude's task list above the prompt while it works, as Claude Desktop does: what is done, what it does now, what is left | (mod) |
| [thinking-log](plugins/thinking-log) | Shows Claude's thinking as dim lines in the normal transcript, above what it led to | (mod) |
| [tool-description-graph](plugins/tool-description-graph) | Graphs the tool descriptions Claude Code sends to Anthropic, ranked by size, so you can see which tool, MCP server or plugin fills the context | `/tool-description-graph` |

## Demos

Recorded with Claude Code 2.1.358 on a small demo project. Waits are shortened.

### [always-expand](plugins/always-expand)

`/expand` unfolds the output, `/expand` again folds it.

![Typing /expand unfolds the output of a Bash call from one line to all twelve; typing it again folds it back](plugins/always-expand/docs/always-expand.gif)

### [desktop-notification](plugins/desktop-notification)

Claude asks for permission while you are in another app. A click on the notification brings the terminal back.

![Claude asks for permission while Safari is in front; a macOS notification slides in, and a click on it brings Terminal back with the question](plugins/desktop-notification/docs/desktop-notification.gif)

### [disallow-todos-md](plugins/disallow-todos-md)

The write to `TODOS.md` is refused, and Claude files a GitHub issue instead.

![A write to TODOS.md is refused, and Claude files the item as a GitHub issue instead](plugins/disallow-todos-md/docs/disallow-todos-md.gif)

### [lsp-serena](plugins/lsp-serena)

One `rename_symbol` call renames a function in every file that uses it. Recorded with serena-activate and Verbose output on.

![Claude renames openItems to listOpen with Serena's Rename Symbol tool, and git diff --stat shows both changed files](plugins/lsp-serena/docs/lsp-serena.gif)

### [open-in-editor](plugins/open-in-editor)

`/vscode` opens the project in Visual Studio Code.

![Typing /vscode opens the project in Visual Studio Code, and a toast in the terminal says so](plugins/open-in-editor/docs/open-in-editor.gif)

### [open-repo](plugins/open-repo)

`/repo` opens the project's GitHub page.

![Typing /repo opens the project's GitHub page in Safari, and a toast in the terminal says so](plugins/open-repo/docs/open-repo.gif)

### [serena-activate](plugins/serena-activate)

The toast `Serena ✓ todo` says Serena is ready, and Claude uses it without being asked. Recorded with lsp-serena.

![The toast Serena ✓ todo appears, and Claude answers where a function is used by calling Serena without being asked](plugins/serena-activate/docs/serena-activate.gif)

### [show-system-prompt](plugins/show-system-prompt)

`/show-system-prompt` opens the prompt in a pane; Esc closes it.

![Typing /show-system-prompt opens a pane with the system prompt, which scrolls and closes with Esc](plugins/show-system-prompt/docs/show-system-prompt.gif)

### [sidepanel](plugins/sidepanel)

The panel opens beside the chat. Changes shows the diff; a side chat answers while the main chat works.

![The panel opens beside the chat; Changes shows the diff and its file tree, then a side chat answers a question while the main chat works](plugins/sidepanel/docs/sidepanel.gif)

### [swarm-agy](plugins/swarm-agy)

Three Gemini workers read one file each, then their reports come back to Claude.

![Claude starts three Gemini workers, one per file; rows under the prompt show what each does, then their reports arrive and Claude sums them up](plugins/swarm-agy/docs/swarm-agy.gif)

### [syntax-highlight](plugins/syntax-highlight)

Commands and their output in colour. Recorded with Verbose output on, the bundled theme, `strength` 0.8 and `outputStrength` 1.

![Claude runs cat, jq and grep; the commands and the Markdown, JSON and grep hits they print are coloured](plugins/syntax-highlight/docs/syntax-highlight.gif)

### [task-list](plugins/task-list)

Claude sends its plan beside its first tool call, and checks off each step as it goes.

![Claude fixes a bug, adds a function and its test, and commits; the steps stand above the prompt and are checked off one after the other](plugins/task-list/docs/task-list.gif)

### [thinking-log](plugins/thinking-log)

Claude's thinking appears above the answer it led to.

![Claude's thinking appears as dim lines above its answer](plugins/thinking-log/docs/thinking-log.gif)

### [tool-description-graph](plugins/tool-description-graph)

`/tool-description-graph` captures one request, then opens the graph in your browser. The request shown here is made up.

![/tool-description-graph captures a request, then the graph shows four numbers and the Whole request card; a click on Tool definitions opens it, a link leads to the Bash tool, and its name stays at the top while its text scrolls by](plugins/tool-description-graph/docs/tool-description-graph.gif)

## Install

At the prompt of a Claude Code terminal session:

```text
/plugin install open-in-editor --marketplace laststance/claude-plugins
```

Answer `y` to add the marketplace, then pick a scope (user scope makes it available in every project).

From a shell:

```sh
claude plugin install open-in-editor --marketplace laststance/claude-plugins
```

In the Claude desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `laststance/claude-plugins`, then **Add plugin**.

Replace `open-in-editor` with any plugin name from the table above. Mods need Claude Code **2.1.287** or later; each mod's README names the version it needs or was tested with, and some need a newer one.

## Adding a plugin

1. Put the plugin in `plugins/<name>/`, with its manifest at `plugins/<name>/.claude-plugin/plugin.json`.
2. Add an entry to [`.claude-plugin/marketplace.json`](.claude-plugin/marketplace.json): `{ "name": "<name>", "source": "./plugins/<name>", "description": "..." }`.
3. Run `claude plugin validate plugins/<name>` and, for a mod with tests, `claude plugin test plugins/<name>`.
4. Add a row to the table above, and a GIF of the plugin at work (`plugins/<name>/docs/<name>.gif`) to [Demos](#demos) and to its README.

## License

[MIT](LICENSE)

## Changelog

[CHANGELOG.md](CHANGELOG.md) lists what each plugin version changed.
