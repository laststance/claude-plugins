# tool-description-graph

A Claude Code plugin that graphs the tool descriptions Claude Code sends to Anthropic. It captures the first request of a new session through a local logging proxy and shows where every token of it goes.

The card **Whole request** has a section for each part of the request: tool definitions, system prompt, MCP server instructions, `CLAUDE.md`, auto-memory, hook text, tool names sent by name only, and skills and agents from plugins and outside them. **Everything else** is the prompt, the environment, list headings and request settings. Click a section to see every item in it, largest first: its name, its tokens and its text as it was sent. Nothing counts twice and nothing is left out.

In the terminal, the script also prints the ten largest tools and the five largest plugins. A plugin's size is that of its skills, agents, MCP tools and MCP server instructions.

![/tool-description-graph captures a request, then the graph shows four numbers and the Whole request card; a click on Tool definitions opens it, a link leads to the Bash tool, and its name stays at the top while its text scrolls by](docs/tool-description-graph.gif)

The request in this recording is made up, and waits are shortened.

## Install

At the prompt of a Claude Code terminal session:

```text
/plugin install tool-description-graph --marketplace laststance/claude-plugins
```

From a shell:

```sh
claude plugin install tool-description-graph --marketplace laststance/claude-plugins
```

If you installed the skill from `laststance/skills` before, remove that copy, or Claude Code lists the skill twice:

```sh
npx skills remove tool-description-graph --global
```

## Requirements

- macOS or Linux
- Claude Code 2.1.304 or later. Earlier versions turn tool search off behind agent-proxy, so the graph would show more tools in full than your sessions send.
- A direct connection to Anthropic's API. agent-proxy forwards to `api.anthropic.com` only, so a capture stops when `ANTHROPIC_BASE_URL` points to a gateway.
- [agent-proxy](https://gist.github.com/mattpocock/5b3d76ea21f5f698aefded47a9cea3b1): save its `proxy.mjs` as `~/.claude/tools/agent-proxy/proxy.mjs`, or as `$CLAUDE_CONFIG_DIR/tools/agent-proxy/proxy.mjs` when you set that variable
- [Node.js](https://nodejs.org/) 18 or later
- Python 3.9 or later

## Use

Run it in the project you want to look at. MCP servers, plugins and permissions differ per project, and so do the tools.

```text
/tool-description-graph
```

You can also ask in your own words, such as "which MCP server or plugin fills my context?". If another command already has that name, type `/tool-description-graph:tool-description-graph`.

| Option | Does |
| --- | --- |
| `--from <log>.request.txt` | Graphs a request agent-proxy already logged |
| `--model <model>` | Captures with another model; Claude Code changes some tools per model |
| `--proxy <proxy.mjs>` | Uses agent-proxy from another place |
| `--out <folder>` | Saves somewhere else |
| `--wait <seconds>` | Gives slow MCP servers more than 12 seconds to connect |
| `--no-open` | Leaves the browser closed |

In the graph, the row of an open section stays at the top of the window while you read. Click it to close the section.

When a section does not fit the window, it starts with a link to each of its items. Click one to go to that item. The links stay out where they would be nearly as long as the items themselves, as in a list of names on a phone. In a window wider than 640 px, the row of the section also names the item you are reading, with its tokens.

The graph (HTML) and its data (JSON) land in `~/.claude/tool-description-graph/`, or under `$CLAUDE_CONFIG_DIR` when you set it. Each run gets its own two files, named for the time it started.

## What it sends and keeps

- A capture sends one real request, `Reply with exactly: ok`, with your own login and model, so it counts toward your usage. `--from` sends nothing.
- The raw log of a capture holds your `CLAUDE.md` and messages. It stays in a private temporary folder, and the script deletes it at the end. A run that was killed (`SIGKILL`) cannot, so the next run deletes the folder it left, unless that run reads the log with `--from`.
- The two saved files hold the text of the whole request: the system prompt, `CLAUDE.md`, auto-memory, hook text, messages, tools, skills, agents, MCP server instructions, and the request settings with your account and device IDs. They also hold the names and versions of your plugins. The script sends them nowhere, and only your user can read them.
- When a hook's text stands in a system message and contains the opening line of one of Claude Code's lists, such as `# MCP Server Instructions`, the script reads what follows as that list.
- The script runs `claude plugin list --json` to learn the plugin names. If that command fails, the graph shows all skills as one section and all agents as another.
- Text that a plugin's hook adds counts under **Hook text**, but toward no plugin, because the request does not say which plugin it came from.
- All token counts except the billed input tokens of the whole request are estimates, from the request's own bytes per billed token.

## Verify a checkout

From the repository root:

```sh
claude plugin validate ./plugins/tool-description-graph
python3 -B -m unittest discover -s plugins/tool-description-graph/tests -p 'test_*.py'
```

The tests start a stand-in for `claude` and for agent-proxy. They send nothing. `test_graph_page.py` uses the page in a headless Chrome or Chromium and is skipped without one; set `CHROME` to the path of a browser in another place.

## License

[MIT](../../LICENSE)
