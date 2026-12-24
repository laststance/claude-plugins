"""Behavior tests for the tool-description-graph script.

Each test runs the script as SKILL.md does. Stand-ins for `claude` and
agent-proxy take the place of the real ones, so nothing is sent.
"""

import json
import os
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "skills/tool-description-graph/scripts/tool_description_graph.py"
PROXY = 'import http from "node:http"; http.createServer().listen(Number(process.env.PORT));\n'
# Answers `plugin list --json` with $PLUGINS and exits with $PLUGINS_EXIT. Otherwise it acts as a session:
# writes every key it gets to $RECEIVED and shows $DIALOG at once, or after the first key when $LATE is set.
# It shows it byte by byte, because a read of the real screen can end inside a character.
CLAUDE = f"""#!{sys.executable}
import os, sys, time, tty
if sys.argv[1:] == ["plugin", "list", "--json"]:
    print(os.environ.get("PLUGINS", "[]"))
    sys.exit(int(os.environ.get("PLUGINS_EXIT", "0")))
tty.setraw(0)
def show():
    for byte in os.environ.get("DIALOG", "").encode():
        os.write(1, bytes([byte]))
        time.sleep(0.001)
late = "LATE" in os.environ
late or show()
with open(os.environ["RECEIVED"], "ab", buffering=0) as received:
    while True:
        received.write(os.read(0, 1))
        if late:
            late = False
            show()
"""
# The headers of the lists, as Claude Code writes them.
AGENTS = "Available agent types for the Agent tool:\n"
SERVERS = "# MCP Server Instructions\n\nThe following MCP servers have provided instructions:\n\n"
SKILLS = "The following skills are available for use with the Skill tool:\n\n"
DEFERRED = "The following deferred tools are now available via ToolSearch. Load them first:\n"


def installed(*ids, enabled=True):
    """Return `claude plugin list --json` entries for `name@marketplace` ids, for the stand-in to print."""
    return [{"id": plugin_id, "version": "1.2.0", "scope": "user", "enabled": enabled} for plugin_id in ids]


def tool(name, description):
    """Return one tool definition of a request."""
    return {"name": name, "description": description, "input_schema": {}}


class ToolDescriptionGraphTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        for name in ("bin", "config", "project/.claude", "temp", "out"):
            (self.root / name).mkdir(parents=True)
        (self.root / "proxy.mjs").write_text(PROXY, encoding="utf-8")
        (self.root / "bin/claude").write_text(CLAUDE, encoding="utf-8")
        (self.root / "bin/claude").chmod(0o755)
        self.received = self.root / "received"
        self.received.touch()
        self.env = {key: value for key, value in os.environ.items() if key != "ANTHROPIC_BASE_URL"}
        self.env.update(
            PATH=f"{self.root / 'bin'}{os.pathsep}{os.environ['PATH']}", CLAUDE_CONFIG_DIR=str(self.root / "config"),
            TMPDIR=str(self.root / "temp"), RECEIVED=str(self.received),
        )

    def start(self, *arguments, **variables):
        return subprocess.Popen(
            [sys.executable, "-I", str(SCRIPT), "--no-open", "--out", str(self.root / "out"), *arguments],
            cwd=self.root / "project", env={**self.env, **variables}, text=True,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )

    def capture(self, **variables):
        process = self.start("--proxy", str(self.root / "proxy.mjs"), "--wait", "1", **variables)
        _, errors = process.communicate(timeout=30)
        return process.returncode, errors

    def keys_until_enter(self, **variables):
        """Run a capture until it presses Enter or 10 seconds pass, stop it, and return the keys it sent."""
        process = self.start("--proxy", str(self.root / "proxy.mjs"), "--wait", "1", **variables)
        deadline = time.monotonic() + 10
        while b"\r" not in self.received.read_bytes() and process.poll() is None and time.monotonic() < deadline:
            time.sleep(0.05)
        process.terminate()
        process.communicate(timeout=10)
        return self.received.read_bytes()

    def graph_log(self, messages, tools=(), **variables):
        log = self.root / "one.request.txt"
        tools = [tool("Bash", "Runs a command — 実行"), *tools]
        log.write_text(json.dumps({"model": "m", "tools": tools, "messages": messages}, ensure_ascii=False), encoding="utf-8")
        process = self.start("--from", str(log), LC_ALL="C", **variables)
        _, errors = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 0, errors)
        return next((self.root / "out").glob("*.json")).read_text(encoding="utf-8")

    def plugins_of(self, system_text, plugins, tools=()):
        """Graph a request with one system message; return {plugin name: {(kind, part name): text}}."""
        saved = self.graph_log([{"role": "system", "content": system_text}], tools, PLUGINS=json.dumps(plugins))
        return {
            plugin["name"]: {(part["kind"], part["name"]): part["text"] for part in plugin["parts"]}
            for plugin in json.loads(saved)["plugins"]
        }

    def test_tools_of_a_server_that_connected_late_are_listed_as_sent_by_name_only(self):
        # Arrange
        first = "The following deferred tools are now available via ToolSearch. Load them first:\nCronList\nMonitor: Waits"
        late = "The following deferred tools are now available via ToolSearch. Load them first:\nMonitor: Waits\nmcp__late__find"

        # Act
        saved = self.graph_log([
            {"role": "system", "content": [{"type": "text", "text": first}]},
            {"role": "user", "content": f"<system-reminder>\n{late}\n</system-reminder>"},
        ])

        # Assert
        self.assertEqual(json.loads(saved)["deferred"], ["CronList", "Monitor", "mcp__late__find"])

    def test_a_message_that_quotes_a_tool_list_stays_out_of_the_saved_files(self):
        # Arrange
        quote = "The following deferred tools are now available via ToolSearch.\nmy-private-note"

        # Act
        saved = self.graph_log([{"role": "user", "content": quote}])

        # Assert
        self.assertNotIn("my-private-note", saved)

    def test_a_plugins_skills_agents_mcp_tools_and_server_instructions_count_toward_it(self):
        # Arrange
        system = (
            f"{DEFERRED}mcp__plugin_demo_docs__read\n\n"
            f"{AGENTS}- demo:reader: Reads one page.\n- Explore: Searches.\n\n"
            f"{SERVERS}## plugin:demo:docs\nDemo server.\n\n"
            f"{SKILLS}- demo:search (search): Searches the docs.\n- demo:list\n- run: Launches the app."
        )

        # Act
        saved = self.graph_log(
            [{"role": "system", "content": system}], [tool("mcp__plugin_demo_docs__find", "Finds.")],
            PLUGINS=json.dumps(installed("demo@market")),
        )

        # Assert
        demo = json.loads(saved)["plugins"][0]
        self.assertEqual((demo["name"], demo["version"], demo["bytes"]), ("demo", "1.2.0", 232))
        self.assertEqual(
            [(part["kind"], part["name"], part["bytes"], part["text"]) for part in demo["parts"]],
            [
                ("mcp tool", "mcp__plugin_demo_docs__find", 79, "Finds."),
                ("skill", "search", 44, "Searches the docs."),
                ("mcp server instructions", "plugin:demo:docs", 35, "Demo server."),
                ("agent", "reader", 32, "Reads one page."),
                ("mcp tool name", "mcp__plugin_demo_docs__read", 29, ""),
                ("skill", "list", 13, ""),
            ],
        )

    def test_a_users_own_skill_with_a_colon_in_its_name_is_not_taken_for_a_plugin(self):
        # Arrange
        system = f"{SKILLS}- sc:research: Researches a topic.\n- pstack:how: Explains code."

        # Act
        plugins = self.plugins_of(system, installed("pstack@pstack-claude"))

        # Assert
        self.assertEqual(plugins, {"pstack": {("skill", "how"): "Explains code."}})

    def test_an_enabled_plugin_with_nothing_is_listed_and_a_disabled_or_built_in_one_is_not(self):
        # Arrange
        plugins = installed("quiet@market") + installed("off@market", enabled=False) + installed("own@builtin")

        # Act
        saved = self.graph_log([], PLUGINS=json.dumps(plugins))

        # Assert
        self.assertEqual(
            json.loads(saved)["plugins"],
            [{"name": "quiet", "version": "1.2.0", "bytes": 0, "tokens": 0, "parts": []}],
        )

    def test_a_description_with_line_breaks_or_a_blank_line_is_whole_and_keeps_the_next_plugin(self):
        # Arrange
        system = (
            f"{AGENTS}- demo-docs:reader: Reads one page.\n\n"
            "Second paragraph of the agent description. (Tools: All tools)\n"
            "- Explore: Read-only search.\n"
            "- other:writer: Writes pages\nand keeps a log. (Tools: All tools)\n"
            "- last:checker: Checks.\n\nThen reports. (Tools: All tools)\n\n"
            "When you launch multiple agents for independent work, send them in one message."
        )

        # Act
        plugins = self.plugins_of(system, installed("demo-docs@m", "other@m", "last@m"))

        # Assert
        self.assertEqual(plugins, {
            "demo-docs": {
                ("agent", "reader"): "Reads one page.\n\nSecond paragraph of the agent description. (Tools: All tools)"
            },
            "other": {("agent", "writer"): "Writes pages\nand keeps a log. (Tools: All tools)"},
            "last": {("agent", "checker"): "Checks.\n\nThen reports. (Tools: All tools)"},
        })

    def test_server_instructions_with_their_own_headings_are_counted_whole(self):
        # Arrange
        system = (
            f"{SERVERS}## plugin:demo-docs:docs_api\nDemo server.\n\n## Usage\n\nCall find first.\n\n"
            "## plugin_setup\n\nTen calls.\n\n## serena\nSymbol tools."
        )
        tools = [tool("mcp__plugin_demo-docs_docs_api__find", "Finds."), tool("mcp__serena__find", "Finds.")]

        # Act
        plugins = self.plugins_of(system, installed("demo-docs@m"), tools)

        # Assert
        self.assertEqual(
            plugins["demo-docs"][("mcp server instructions", "plugin:demo-docs:docs_api")],
            "Demo server.\n\n## Usage\n\nCall find first.\n\n## plugin_setup\n\nTen calls.",
        )

    def test_a_plugin_that_claude_does_not_list_is_found_through_its_mcp_server(self):
        # Arrange
        system = f"{AGENTS}- demo-docs:reader: Reads.\n\n{SKILLS}- demo-docs:lookup: Looks up."

        # Act
        plugins = self.plugins_of(system, [], [tool("mcp__plugin_demo-docs_docs_api__find", "Finds.")])

        # Assert
        self.assertEqual(plugins, {"demo-docs": {
            ("mcp tool", "mcp__plugin_demo-docs_docs_api__find"): "Finds.",
            ("skill", "lookup"): "Looks up.",
            ("agent", "reader"): "Reads.",
        }})

    def test_a_message_that_quotes_a_skill_list_stays_out_of_the_saved_files(self):
        # Arrange
        quote = f"{SKILLS}- demo:secret: my-private-note"

        # Act
        saved = self.graph_log([{"role": "user", "content": quote}], PLUGINS=json.dumps(installed("demo@m")))

        # Assert
        self.assertNotIn("my-private-note", saved)
        self.assertNotIn("my-private-note", next((self.root / "out").glob("*.html")).read_text(encoding="utf-8"))

    def test_a_skill_list_quoted_in_claude_md_stays_out_of_the_saved_files(self):
        # Arrange
        reminder = f"<system-reminder>\nContents of /project/CLAUDE.md:\n\n{SKILLS}- demo:secret: my-private-note\n</system-reminder>"

        # Act
        saved = self.graph_log([{"role": "user", "content": reminder}], PLUGINS=json.dumps(installed("demo@m")))

        # Assert
        self.assertNotIn("my-private-note", saved)

    def test_plugins_of_an_older_version_that_sends_each_list_in_a_reminder_are_counted(self):
        # Arrange
        reminders = [
            {"type": "text", "text": f"<system-reminder>\n{AGENTS}- demo:reader: Reads.\n</system-reminder>"},
            {"type": "text", "text": f"<system-reminder>\n{SKILLS}- demo:search: Searches.\n</system-reminder>"},
        ]

        # Act
        saved = self.graph_log([{"role": "user", "content": reminders}], PLUGINS=json.dumps(installed("demo@m")))

        # Assert
        parts = json.loads(saved)["plugins"][0]["parts"]
        self.assertEqual([(part["kind"], part["text"]) for part in parts], [("skill", "Searches."), ("agent", "Reads.")])

    def test_a_failing_plugin_list_still_gives_a_graph_without_plugins(self):
        # Arrange
        failing_list = {"PLUGINS_EXIT": "1"}

        # Act
        saved = self.graph_log([], **failing_list)

        # Assert
        data = json.loads(saved)
        self.assertIsNone(data["plugins"])
        self.assertEqual([entry["name"] for entry in data["tools"]], ["Bash"])
        self.assertEqual(len(list((self.root / "out").glob("*.html"))), 1)

    def test_a_capture_behind_a_gateway_stops_before_claude_starts(self):
        # Arrange
        settings = self.root / "project/.claude/settings.json"
        settings.write_text('{"env": {"ANTHROPIC_BASE_URL": "https://gateway.example.com"}}', encoding="utf-8")

        # Act
        code, errors = self.capture()

        # Assert
        self.assertEqual(code, 1)
        self.assertIn("is not Anthropic's API", errors)
        self.assertEqual(self.received.read_bytes(), b"")

    def test_an_open_mcp_server_approval_gets_no_keystroke(self):
        # Arrange
        dialog = "New MCP server found in this project: docs"

        # Act
        code, errors = self.capture(DIALOG=dialog)

        # Assert
        self.assertEqual(code, 1)
        self.assertIn("asks for an approval", errors)
        self.assertEqual(self.received.read_bytes(), b"")

    def test_a_trust_dialog_that_opens_after_typing_is_not_accepted(self):
        # Arrange
        dialog = "Yes, I trust this folder"

        # Act
        code, errors = self.capture(DIALOG=dialog, LATE="1")

        # Assert
        self.assertEqual(code, 1)
        self.assertIn("does not trust", errors)
        self.assertNotIn(b"\r", self.received.read_bytes())

    def test_an_offer_that_opens_after_typing_is_not_accepted(self):
        # Arrange
        offer = "Turn on cloud memory for local sessions?\r\n\x1b[36m❯ \x1b[3GYes, turn on\x1b[m\r\n  Not now"

        # Act
        code, errors = self.capture(DIALOG=offer, LATE="1")

        # Assert
        self.assertEqual(code, 1)
        self.assertIn("Enter could have picked an option", errors)
        self.assertNotIn(b"\r", self.received.read_bytes())

    def test_an_offer_that_was_open_before_typing_does_not_stop_the_capture(self):
        # Arrange
        offer = "Turn on cloud memory for local sessions?\r\n❯ Yes, turn on\r\n  Not now"

        # Act
        keys = self.keys_until_enter(DIALOG=offer)

        # Assert
        self.assertEqual(keys, b"Reply with exactly: ok\r")

    def test_a_question_that_leaves_the_keys_to_the_prompt_box_does_not_stop_the_capture(self):
        # Arrange
        question = "Which one?\r\n  1. First\r\nSend or clear your message to answer\r\n❯\u00a0Reply with exactly: ok"

        # Act
        keys = self.keys_until_enter(DIALOG=question, LATE="1")

        # Assert
        self.assertEqual(keys, b"Reply with exactly: ok\r")

    def test_a_terminated_capture_leaves_no_raw_log_behind(self):
        # Arrange
        process = self.start("--proxy", str(self.root / "proxy.mjs"), "--wait", "20")
        deadline = time.monotonic() + 10
        while not list((self.root / "temp").glob("*/proxy.mjs")) and time.monotonic() < deadline:
            time.sleep(0.05)
        self.assertEqual(len(list((self.root / "temp").glob("*/proxy.mjs"))), 1)

        # Act
        process.send_signal(signal.SIGTERM)
        process.communicate(timeout=10)

        # Assert
        self.assertEqual(process.returncode, 143)
        self.assertEqual(list((self.root / "temp").iterdir()), [])

    def test_a_capture_stopped_while_agent_proxy_starts_leaves_no_proxy_running(self):
        # Arrange
        never_ready = 'import fs from "node:fs"; fs.writeFileSync(process.env.RECEIVED, `${process.pid}\\n`); setInterval(() => {}, 1000);\n'
        (self.root / "proxy.mjs").write_text(never_ready, encoding="utf-8")
        process = self.start("--proxy", str(self.root / "proxy.mjs"))
        deadline = time.monotonic() + 10
        while not self.received.read_text().endswith("\n") and time.monotonic() < deadline:
            time.sleep(0.05)
        proxy_pid = int(self.received.read_text())

        # Act
        process.send_signal(signal.SIGTERM)
        process.communicate(timeout=10)

        # Assert
        with self.assertRaises(ProcessLookupError):
            while time.monotonic() < deadline:  # the system needs a moment to clear a killed process
                os.kill(proxy_pid, 0)
                time.sleep(0.05)


if __name__ == "__main__":
    unittest.main()
