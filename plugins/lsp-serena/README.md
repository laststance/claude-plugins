# lsp-serena

A Claude Code plugin that connects [Serena](https://github.com/oraios/serena) with its language server (LSP) tools **only**. Claude can read *and write* code by symbol: rename, replace, insert, delete. Serena's memory tools, and its file and text-search tools, are off.

![Claude renames openItems to listOpen with Serena's Rename Symbol tool, and git diff --stat shows both changed files](docs/lsp-serena.gif)

## Why

The official LSP plugins for Claude Code only read: definitions, references, diagnostics. Claude cannot rename a symbol with them. Serena can, but it also brings a memory system beside Claude Code's own, and file tools that Claude Code already has.

## Tools

| | Tools |
| --- | --- |
| Read | `get_symbols_overview` `find_symbol` `find_referencing_symbols` `find_implementations` `find_declaration` `get_diagnostics_for_file` `get_diagnostics_for_symbol` |
| Write | `rename_symbol` `replace_symbol_body` `insert_before_symbol` `insert_after_symbol` `safe_delete_symbol` |
| Session | `initial_instructions` `restart_language_server`, and `activate_project` when the session starts outside a project |

In Claude Code their names start with `mcp__plugin_lsp-serena_serena__`.

- **No memory.** `write_memory`, `read_memory`, `list_memories`, `edit_memory`, `delete_memory`, `rename_memory` and `onboarding` are not offered, and Serena's instructions manual lists no memories. Memory files you already have stay where they are.
- **A fixed list.** The [context file](serena/lsp-serena.yml) names every tool, so a later Serena version cannot add one.
- **Complete renames.** Serena's `rename_symbol` does not wait until the language server has loaded the project, so the first rename of a session could miss files (seen with Serena 2.1.0 and TypeScript). A [hook](hooks/hooks.json) runs `find_referencing_symbols`, which does wait, right before each rename.

## Requirements

- Serena 2.1.0 or later, with `serena` on your `PATH`:

  ```sh
  uv tool install -p 3.13 serena-agent
  ```

- Serena downloads the language server of your project's language the first time it needs it. Some languages need a tool of their own: see [Serena's language list](https://oraios.github.io/serena/01-about/020_programming-languages.html).
- Tested with Claude Code 2.1.358.

## Install

At the prompt of a Claude Code terminal session:

```text
/plugin install lsp-serena --marketplace laststance/claude-plugins
/plugin install serena-activate --marketplace laststance/claude-plugins
```

From a shell:

```sh
claude plugin install lsp-serena --marketplace laststance/claude-plugins
claude plugin install serena-activate --marketplace laststance/claude-plugins
```

[serena-activate](../serena-activate) 0.2.0 or later is optional but made for this: it puts the manual into the system prompt and the tools in front, so Claude uses them without being asked.

Already have a `serena` MCP server? Remove it (`claude mcp remove serena`), or both run and Claude sees the memory tools of the other one.

To allow the tools without a permission prompt, name them in `settings.json`:

```json
{
  "permissions": {
    "allow": [
      "mcp__plugin_lsp-serena_serena__find_*",
      "mcp__plugin_lsp-serena_serena__get_*",
      "mcp__plugin_lsp-serena_serena__rename_symbol",
      "mcp__plugin_lsp-serena_serena__replace_symbol_body",
      "mcp__plugin_lsp-serena_serena__insert_before_symbol",
      "mcp__plugin_lsp-serena_serena__insert_after_symbol",
      "mcp__plugin_lsp-serena_serena__safe_delete_symbol"
    ]
  }
}
```

Do not allow the whole server (`mcp__plugin_lsp-serena_serena`): a repository you clone can add Serena's shell tool to it (see [Configuration](#configuration)).

## Configuration

Serena still reads its own config files:

- `~/.serena/serena_config.yml`: its `excluded_tools`, `included_optional_tools` and `fixed_tools` do not apply here, the fixed list replaces them. The plugin also sets the modes (`editing` and `no-memories`, in place of `default_modes`), the language backend (LSP) and the agent interface (`tools`) itself, and does not open the dashboard in your browser. The other settings apply. `base_modes` is one of them, and a mode in it can change the list: `planning` takes off `replace_symbol_body`, `insert_before_symbol` and `insert_after_symbol`.
- `.serena/project.yml` in a project: applies last, so it can change the list for that project. `excluded_tools` takes tools off. `included_optional_tools` and `fixed_tools` bring any Serena tool back, a memory tool or `execute_shell_command` included. `agent_interface: REPL` replaces the whole list with `serena_repl` and `initial_instructions`.

Serena writes `.serena/` into each project it activates, with an empty `memories/` folder, as it does in any setup.

## Development

```sh
claude --plugin-dir ./plugins/lsp-serena --plugin-dir ./plugins/serena-activate
claude plugin validate ./plugins/lsp-serena
python3 -m unittest discover plugins/lsp-serena/tests
```

The tests start the installed `serena` with a home folder of its own, so they leave your Serena config alone.

## License

[MIT](../../LICENSE)
