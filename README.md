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
| [swarm-agy](plugins/swarm-agy) | Hands parallel work to Antigravity CLI workers on Gemini models, shows them under the prompt and brings their reports back to Claude | `/swarm-agy` |
| [syntax-highlight](plugins/syntax-highlight) | Colours Claude's Bash commands and what they print (Markdown, JSON, diffs, `ls -l`, `grep -n`, `plutil -p`), and the Markdown that MCP tools return, with your editor's theme | (mod) |
| [thinking-log](plugins/thinking-log) | Shows Claude's thinking as dim lines in the normal transcript, above what it led to | (mod) |
| [tool-description-graph](plugins/tool-description-graph) | Graphs the tool descriptions Claude Code sends to Anthropic, ranked by size, so you can see which tool, MCP server or plugin fills the context | `/tool-description-graph` |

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
4. Add a row to the table above.

## License

[MIT](LICENSE)

## Changelog

[CHANGELOG.md](CHANGELOG.md) lists what each plugin version changed.
