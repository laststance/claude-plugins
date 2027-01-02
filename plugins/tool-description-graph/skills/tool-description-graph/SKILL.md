---
name: tool-description-graph
description: |
  Graph the tool descriptions Claude Code sends to Anthropic. Captures the first request of a new session through the local agent-proxy, shows where every token of the request goes with the text of every item, ranks tools and plugins by size, and saves an HTML graph and a JSON file in ~/.claude/tool-description-graph/.
  Use when: the user wants to see which tool, MCP server or plugin fills the context, read the tool descriptions that are really sent, or compare them before and after a settings change.
  Keywords: tool description, tool definitions, agent-proxy, context usage per tool, MCP tool size, ツールデスクリプション, ツール定義のサイズ, ツールをグラフで表示.
argument-hint: "[--from <log>.request.txt] [--model <model>]"
---

# Tool Description Graph

<essential_principles>
- **Run it in the folder the user asks about.** MCP servers, plugins and permissions differ per project, and so do the tools.
- **A capture is one real request.** It sends `Reply with exactly: ok` with the user's own login and model, so it counts toward their usage. `--from` sends nothing.
- **Never paste a raw agent-proxy log, the graph or the JSON file.** Each holds the text of the whole request: the system prompt, CLAUDE.md, auto-memory, hook text, messages, tools, skills, agents, MCP server instructions, the user's own included, and the request settings with the account and device IDs.
</essential_principles>

## 1. Capture

A capture takes about 15 seconds.

```bash
python3 -I "${CLAUDE_SKILL_DIR}/scripts/tool_description_graph.py"
```

It opens the graph in the browser and prints every section of the request, the ten largest tools, the five largest plugins and both file paths.

| Option | Does |
|---|---|
| `--from <log>.request.txt` | Graphs a request agent-proxy already logged |
| `--model <model>` | Captures with another model; Claude Code changes some tools per model |
| `--proxy <proxy.mjs>` | Uses agent-proxy from another place than `~/.claude/tools/agent-proxy/proxy.mjs` (under `$CLAUDE_CONFIG_DIR` when set) |
| `--out <folder>` | Saves somewhere else |
| `--wait <seconds>` | Gives slow MCP servers more than 12 seconds to connect |
| `--no-open` | Leaves the browser closed |

When it stops with a message, do what the message says. For an untrusted folder, an open approval or a menu that opens again, ask the user to open `claude` there once: the answer is their choice.

## 2. Report

Tell the user, in their language:

- the tokens of the whole request and of every section the script printed, largest first,
- the share of the tool definitions in the request,
- the largest tools, and the largest MCP servers: add up the `bytes` of the JSON file's `tools` by `source` and divide by `bytesPerToken`,
- the largest plugins,
- the path of the graph.

Give every size in tokens, and write the word each time: "7,289 tokens", not "7,289". All of them are estimates from this request's own bytes per billed token, except the billed total of the whole request. Say so.

**Everything else** is the prompt, the environment, list headings and request settings.

In the graph, a click on a section shows every item in it with its name, its tokens and its text as it was sent. A long section starts with a link to each item, and its row names the item being read. In the JSON file the items are the `parts` of each entry in `sections`.

Text that a plugin's hook adds counts under **Hook text**, but toward no plugin, because the request does not say which plugin it came from. When the script says `claude plugin list` failed, tell the user that the graph shows all skills as one section and all agents as another.

A tool under **Tool names, sent by name only** costs little: tool search holds its description back. If an MCP server the user expects is in neither list, it had not connected; run again with a longer `--wait`.

To compare two settings, capture before and after, then compare the `sections`, `tools` and `plugins` arrays of the two JSON files by `name` and `bytes`.
