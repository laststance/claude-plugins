"""Behavior tests for the Serena MCP server that the lsp-serena plugin connects.

Each test starts the installed `serena` with the command in plugin.json, as Claude Code
does, and talks MCP to it. Serena gets a home folder of its own, so the person's config,
project list and memories are neither read nor changed. Only the language servers already
downloaded are shared, by symlink; without them Serena downloads the TypeScript one.

Run: python3 -m unittest discover plugins/lsp-serena/tests
"""

import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

PLUGIN_ROOT = Path(__file__).resolve().parents[1]
DOWNLOADED_LANGUAGE_SERVERS = Path.home() / ".serena" / "language_servers"


class SerenaSession:
    """An MCP connection to the plugin's server, started in one folder; a test opens it with `with`."""

    def __init__(self, folder, serena_home):
        """Start the server in `folder`, with its config and memories under `serena_home`."""
        manifest = json.loads((PLUGIN_ROOT / ".claude-plugin" / "plugin.json").read_text())
        server = manifest["mcpServers"]["serena"]
        arguments = [argument.replace("${CLAUDE_PLUGIN_ROOT}", str(PLUGIN_ROOT)) for argument in server["args"]]
        self.process = subprocess.Popen(
            [server["command"], *arguments],
            cwd=folder,
            env={**os.environ, "SERENA_HOME": str(serena_home), "SERENA_USAGE_REPORTING": "false"},
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
        )
        self.last_id = 0

    def __enter__(self):
        client = {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}}
        self.request("initialize", client)
        self.send({"method": "notifications/initialized"})
        return self

    def __exit__(self, *_):
        # A closed stdin ends the server and its language servers
        self.process.stdin.close()
        try:
            self.process.wait(timeout=20)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait()
        self.process.stdout.close()

    def send(self, message):
        """Write one JSON-RPC message."""
        self.process.stdin.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
        self.process.stdin.flush()

    def request(self, method, params):
        """Return the result of one request, past any notification that comes first."""
        self.last_id += 1
        self.send({"id": self.last_id, "method": method, "params": params})
        for line in self.process.stdout:
            message = json.loads(line)
            if message.get("id") == self.last_id:
                return message["result"]
        raise AssertionError(f"Serena exited with code {self.process.wait()} before it answered {method}")

    def tool_names(self):
        """Return the names of the tools the server offers, sorted."""
        return sorted(tool["name"] for tool in self.request("tools/list", {})["tools"])

    def call(self, tool, **arguments):
        """Return the text a tool answers; an error the tool answers fails the test."""
        answer = self.request("tools/call", {"name": tool, "arguments": arguments})
        text = answer["content"][0]["text"]
        if answer.get("isError"):
            raise AssertionError(f"{tool} answered an error: {text}")
        return text

    def call_after_hooks(self, tool, **arguments):
        """Return the text a tool answers when Claude calls it: the plugin's PreToolUse hooks run first."""
        hooks = json.loads((PLUGIN_ROOT / "hooks" / "hooks.json").read_text())["hooks"]["PreToolUse"]
        for entry in hooks:
            # Claude Code matches on the full tool name, with the plugin and the server in it
            if entry["matcher"] != f"mcp__plugin_lsp-serena_serena__{tool}":
                continue
            for hook in entry["hooks"]:
                # Under any other name Claude Code finds no server, and the rename goes on without the hook
                if (hook["type"], hook["server"]) != ("mcp_tool", "plugin:lsp-serena:serena"):
                    raise AssertionError(f"the hook does not call the plugin's own server: {hook}")
                hook_input = {
                    name: arguments[value.removeprefix("${tool_input.").removesuffix("}")]
                    for name, value in hook["input"].items()
                }
                self.call(hook["tool"], **hook_input)
        return self.call(tool, **arguments)


@unittest.skipUnless(shutil.which("serena"), "needs Serena: uv tool install -p 3.13 serena-agent")
class LspSerenaTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name).resolve()
        self.serena_home = root / "serena-home"
        self.serena_home.mkdir()
        # Shared so that a run does not download a language server again
        if DOWNLOADED_LANGUAGE_SERVERS.is_dir():
            (self.serena_home / "language_servers").symlink_to(DOWNLOADED_LANGUAGE_SERVERS)
        self.folder = root / "app"
        self.folder.mkdir()

    def make_project(self):
        """Turn the folder into a TypeScript git project of two files, the second using the first."""
        (self.folder / ".git").mkdir()
        (self.folder / "tsconfig.json").write_text('{ "compilerOptions": { "module": "nodenext" }, "include": ["*.ts"] }\n')
        (self.folder / "price.ts").write_text("export function addTax(price: number): number {\n  return price * 1.1\n}\n")
        (self.folder / "cart.ts").write_text(
            "import { addTax } from './price.js'\n\n// addTax once per cart\nexport const total = addTax(100)\n"
        )

    def test_inside_a_project_only_language_server_tools_are_offered(self):
        # Arrange
        self.make_project()

        # Act
        with SerenaSession(self.folder, self.serena_home) as session:
            tool_names = session.tool_names()

        # Assert
        self.assertEqual(
            tool_names,
            [
                "find_declaration",
                "find_implementations",
                "find_referencing_symbols",
                "find_symbol",
                "get_diagnostics_for_file",
                "get_diagnostics_for_symbol",
                "get_symbols_overview",
                "initial_instructions",
                "insert_after_symbol",
                "insert_before_symbol",
                "rename_symbol",
                "replace_symbol_body",
                "restart_language_server",
                "safe_delete_symbol",
            ],
        )

    def test_outside_a_project_claude_can_still_activate_one(self):
        # Arrange: the folder holds no .git and no .serena/project.yml

        # Act
        with SerenaSession(self.folder, self.serena_home) as session:
            tool_names = session.tool_names()

        # Assert
        self.assertIn("activate_project", tool_names)
        self.assertEqual(len(tool_names), 15)

    def test_a_global_config_that_asks_for_memory_tools_brings_none_in(self):
        # Arrange
        self.make_project()
        (self.serena_home / "serena_config.yml").write_text(
            "projects: []\nfixed_tools: [write_memory, read_memory, list_memories, onboarding, find_symbol]\n"
        )

        # Act
        with SerenaSession(self.folder, self.serena_home) as session:
            tool_names = session.tool_names()

        # Assert
        self.assertEqual([name for name in tool_names if "memor" in name or name == "onboarding"], [])
        self.assertIn("rename_symbol", tool_names)

    def test_the_manual_of_a_project_with_memories_mentions_neither_them_nor_a_tool_that_is_not_offered(self):
        # Arrange
        self.make_project()
        project_memories = self.folder / ".serena" / "memories"
        project_memories.mkdir(parents=True)
        (project_memories / "release_steps.md").write_text("# Release steps\n")
        global_memories = self.serena_home / "memories" / "global"
        global_memories.mkdir(parents=True)
        (global_memories / "code_style.md").write_text("# Code style\n")

        # Act
        with SerenaSession(self.folder, self.serena_home) as session:
            manual = session.call("initial_instructions")

        # Assert
        self.assertIn("This Serena has no memory, file or text-search tools.", manual)
        for unwanted in [
            "release_steps",
            "code_style",
            "write_memory",
            "read_memory",
            "list_memories",
            "onboarding`",
            "replace_content",
            "replace_in_files",
            "search_for_pattern",
            "read_file",
        ]:
            self.assertNotIn(unwanted, manual)

    def test_a_rename_as_the_first_call_of_a_session_reaches_every_file_and_leaves_comments_alone(self):
        # Arrange
        self.make_project()

        # Act
        with SerenaSession(self.folder, self.serena_home) as session:
            session.call_after_hooks("rename_symbol", name_path="addTax", relative_path="price.ts", new_name="withTax")

        # Assert
        self.assertEqual(
            (self.folder / "price.ts").read_text(),
            "export function withTax(price: number): number {\n  return price * 1.1\n}\n",
        )
        self.assertEqual(
            (self.folder / "cart.ts").read_text(),
            "import { withTax } from './price.js'\n\n// addTax once per cart\nexport const total = withTax(100)\n",
        )

    def test_safe_delete_symbol_keeps_a_symbol_that_another_file_still_uses(self):
        # Arrange
        self.make_project()

        # Act
        with SerenaSession(self.folder, self.serena_home) as session:
            answer = session.call_after_hooks("safe_delete_symbol", name_path_pattern="addTax", relative_path="price.ts")

        # Assert
        self.assertIn("cart.ts", answer)
        self.assertEqual(
            (self.folder / "price.ts").read_text(),
            "export function addTax(price: number): number {\n  return price * 1.1\n}\n",
        )


if __name__ == "__main__":
    unittest.main()
