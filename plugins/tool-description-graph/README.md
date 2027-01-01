# tool-description-graph

A Claude Code plugin that graphs the tool descriptions Claude Code sends to Anthropic. It captures the first request of a new session through a local logging proxy, ranks every tool and MCP server by size, and shows each full description. It also shows how much each installed plugin adds to the request through its skills, agents, MCP tools and MCP server instructions.

The first card, **Whole request**, shows where every token of the request goes: tool definitions, system prompt, MCP server instructions, `CLAUDE.md`, auto-memory, hook text, tool names sent by name only, and skills and agents from plugins and outside them. **Everything else** is the prompt, the environment, list headings and request settings. Every size is in tokens.

![/tool-description-graph captures a request, then the graph in Safari ranks sources, plugins and tools by tokens](docs/tool-description-graph.gif)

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

In the graph, open **Table view** and click a column name to sort by it. Numbers start with the largest, Tool and Source with A. Click again for the other order.

The graph (HTML) and its data (JSON) land in `~/.claude/tool-description-graph/`, or under `$CLAUDE_CONFIG_DIR` when you set it. Each run gets its own two files, named for the time it started.

## What it sends and keeps

- A capture sends one real request, `Reply with exactly: ok`, with your own login and model, so it counts toward your usage. `--from` sends nothing.
- The raw log of a capture holds your `CLAUDE.md` and messages. It stays in a private temporary folder, and the script deletes it at the end. A run that was killed (`SIGKILL`) cannot, so the next run deletes the folder it left, unless that run reads the log with `--from`.
- The two saved files hold tool names, descriptions and schemas, and the names and versions of your plugins. They also hold the name and description of every skill and agent in the request, and the instructions of every MCP server. That includes your own, not only those from plugins.
- The saved files hold no text of the system prompt, `CLAUDE.md`, auto-memory, hooks or messages, only sizes. One exception: when a hook's text contains the opening line of one of Claude Code's lists, such as `# MCP Server Instructions`, the script reads what follows as that list.
- The script runs `claude plugin list --json` to learn the plugin names. If that command fails, the graph has no **By plugin** card, and **Whole request** shows all skills as one section and all agents as another.
- Text that a plugin's hook adds counts under **Hook text**, but toward no plugin, because the request does not say which plugin it came from.
- All token counts except the billed input tokens of the whole request are estimates, from the request's own bytes per billed token.

## Verify a checkout

From the repository root:

```sh
claude plugin validate ./plugins/tool-description-graph
python3 -B -m unittest discover -s plugins/tool-description-graph/tests -p 'test_*.py'
```

The tests start a stand-in for `claude` and for agent-proxy. They send nothing.

## License

[MIT](../../LICENSE)
