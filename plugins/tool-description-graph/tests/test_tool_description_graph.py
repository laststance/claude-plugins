"""Behavior tests for the tool-description-graph script.

Each test runs the script as SKILL.md does. Stand-ins for `claude` and
agent-proxy take the place of the real ones, so nothing is sent.
"""

import datetime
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
# How the texts that Claude Code writes into the messages open.
CLAUDE_MD = "<system-reminder>\nCodebase and user instructions are shown below. Adhere to them.\n\n"
MEMORY = "<system-reminder>\nAuto-memory is shown below.\n\n"
ENVIRONMENT = "# Environment\nYou have been invoked in the following environment: "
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

    def graph_log(self, messages, tools=(), system=None, **variables):
        log = self.root / "one.request.txt"
        request = {"model": "m", "tools": [tool("Bash", "Runs a command — 実行"), *tools], "messages": messages}
        if system:
            request["system"] = system
        log.write_text(json.dumps(request, ensure_ascii=False), encoding="utf-8")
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

    def test_a_tool_a_plugin_registers_itself_and_its_instructions_count_toward_the_plugin(self):
        # Arrange: Claude Code names such a tool like one of a user's own server
        system = (
            f"{DEFERRED}mcp__code-view__find\n\n{SERVERS}## code-view\n"
            "Tools registered by the code-view plugin through $.tool.register.\n\n## serena\nSymbol tools."
        )
        tools = [tool("mcp__code-view__show", "Shows code."), tool("mcp__serena__find", "Finds.")]

        # Act
        plugins = self.plugins_of(system, installed("code-view@m"), tools)

        # Assert
        self.assertEqual(plugins, {"code-view": {
            ("mcp tool", "mcp__code-view__show"): "Shows code.",
            ("mcp server instructions", "code-view"): "Tools registered by the code-view plugin through $.tool.register.",
            ("mcp tool name", "mcp__code-view__find"): "",
        }})

    def test_a_users_own_server_with_the_name_of_a_plugin_is_not_counted_toward_the_plugin(self):
        # Arrange
        system = f"{DEFERRED}mcp__context7__read\n\n{SERVERS}## context7\nFetches docs."

        # Act
        plugins = self.plugins_of(system, installed("context7@m"), [tool("mcp__context7__find", "Finds.")])

        # Assert
        self.assertEqual(plugins, {"context7": {}})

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

    def test_every_byte_of_the_request_counts_in_one_section(self):
        # Arrange: the texts in the order of Claude Code 2.1.358, and two more in a later message
        system_message = (
            "SessionStart:startup hook success: Use the wiki.\n\n# Rules\n\nBe short.\n\n"
            "SessionStart hook additional context: Ready.\n\n"
            f"{ENVIRONMENT}macOS\n\n"
            f"{DEFERRED}CronList\nmcp__serena__read\n\n"
            "The following MCP servers are configured but failed to connect: docs\n\n"
            f"{AGENTS}- demo:reader: Reads one page.\n- Explore: Searches.\n- Plan: Plans the work.\n\n"
            f"{SERVERS}## serena\nSymbol tools.\n\n## plugin:demo:docs\nDemo server.\n\n"
            f"{SKILLS}- demo:search: Searches the docs.\n- run: Launches the app.\n- html\n\n"
            "Today's date is 2027-01-01."
        )
        messages = [
            {"role": "user", "content": [
                {"type": "text", "text": f"{CLAUDE_MD}Use pnpm.\n</system-reminder>"},
                {"type": "text", "text": f"{MEMORY}The user likes tea.\n</system-reminder>"},
                {"type": "text", "text": "Reply with exactly: ok"},
            ]},
            {"role": "system", "content": [{"type": "text", "text": system_message}]},
            {"role": "user", "content": [
                {"type": "text", "text": "<system-reminder>\nUserPromptSubmit hook additional context: Hi.\n</system-reminder>"},
                {"type": "text", "text": f"<system-reminder>\n{DEFERRED}mcp__late__find\n</system-reminder>"},
            ]},
        ]

        # Act
        saved = self.graph_log(
            messages, system=[{"type": "text", "text": "You are Claude Code."}], PLUGINS=json.dumps(installed("demo@m")),
        )

        # Assert
        data = json.loads(saved)
        self.assertEqual([(section["name"], section["bytes"]) for section in data["sections"]], [
            ("Tool names, sent by name only", 227),
            ("Hook text", 206),
            ("CLAUDE.md", 117),
            ("Auto-memory", 91),
            ("Tool definitions", 77),
            ("MCP server instructions", 61),
            ("System prompt", 47),
            ("Agents outside plugins", 47),
            ("Skills from plugins", 35),
            ("Skills outside plugins", 34),
            ("Agents from plugins", 32),
            ("Everything else", 706),
        ])
        self.assertEqual(data["requestBytes"], 1680)  # the sum of the twelve
        self.assertEqual({section["name"]: section["parts"] for section in data["sections"] if section["parts"]}, {
            "MCP server instructions": [
                {"kind": "mcp server instructions", "name": "plugin:demo:docs", "bytes": 35, "text": "Demo server."},
                {"kind": "mcp server instructions", "name": "serena", "bytes": 26, "text": "Symbol tools."},
            ],
            "Agents outside plugins": [
                {"kind": "agent", "name": "Plan", "bytes": 25, "text": "Plans the work."},
                {"kind": "agent", "name": "Explore", "bytes": 22, "text": "Searches."},
            ],
            "Skills outside plugins": [
                {"kind": "skill", "name": "run", "bytes": 26, "text": "Launches the app."},
                {"kind": "skill", "name": "html", "bytes": 8, "text": ""},
            ],
        })

    def test_without_a_plugin_list_all_skills_and_all_agents_are_one_section_each(self):
        # Arrange
        system_message = (
            f"{AGENTS}- demo:reader: Reads one page.\n- Explore: Searches.\n\n"
            f"{SERVERS}## plugin:demo:docs\nDemo server.\n\n{SKILLS}- demo:search: Searches the docs.\n- run: Launches the app."
        )

        # Act
        saved = self.graph_log([{"role": "system", "content": system_message}], PLUGINS_EXIT="1")

        # Assert
        sections = json.loads(saved)["sections"]
        self.assertEqual([(section["name"], section["bytes"]) for section in sections], [
            ("Tool definitions", 77),
            ("Skills", 61),
            ("Agents", 54),
            ("MCP server instructions", 35),
            ("System prompt", 0),
            ("CLAUDE.md", 0),
            ("Auto-memory", 0),
            ("Hook text", 0),
            ("Tool names, sent by name only", 0),
            ("Everything else", 264),
        ])
        self.assertEqual({section["name"]: [part["name"] for part in section["parts"]] for section in sections if section["parts"]}, {
            "Skills": ["demo:search", "run"],
            "Agents": ["demo:reader", "Explore"],
            "MCP server instructions": ["plugin:demo:docs"],
        })

    def test_the_saved_files_hold_no_text_of_the_system_prompt_claude_md_memory_hooks_or_messages(self):
        # Arrange: CLAUDE.md, a hook and a message quote a list too, because the lists are what the files do hold
        quote = f"{SKILLS}- demo:secret: my-private-note"
        system_message = (
            "SessionStart:startup hook success: my-private-note\n\n## serena\n\nmy-private-note\n\n"
            f"{ENVIRONMENT}macOS\n\n{SERVERS}## serena\nSymbol tools.\n\n"
            "SessionStart hook additional context: my-private-note\n\n- demo:secret: my-private-note"
        )
        messages = [
            {"role": "user", "content": [
                {"type": "text", "text": f"{CLAUDE_MD}my-private-note\n\n{quote}\n</system-reminder>"},
                {"type": "text", "text": f"{MEMORY}my-private-note\n\n{quote}\n</system-reminder>"},
                {"type": "text", "text": f"<system-reminder>\nUserPromptSubmit hook additional context: my-private-note\n\n{quote}\n</system-reminder>"},
                {"type": "text", "text": f"my-private-note\n\n{quote}"},
            ]},
            {"role": "system", "content": system_message},
        ]

        # Act
        saved = self.graph_log(
            messages, [tool("mcp__serena__find", "Finds.")], system=f"my-private-note\n\n{quote}", PLUGINS=json.dumps(installed("demo@m")),
        )

        # Assert
        self.assertIn("Symbol tools.", saved)
        self.assertNotIn("my-private-note", saved)
        self.assertNotIn("my-private-note", next((self.root / "out").glob("*.html")).read_text(encoding="utf-8"))

    def test_the_summary_gives_every_size_in_tokens(self):
        # Arrange
        system_message = f"{SKILLS}- demo:search: Searches the docs."
        log = self.root / "one.request.txt"
        request = {"model": "m", "tools": [tool("Bash", "Runs.")], "messages": [{"role": "system", "content": system_message}]}
        log.write_text(json.dumps(request), encoding="utf-8")

        # Act
        printed, _ = self.start("--from", str(log), PLUGINS=json.dumps(installed("demo@m"))).communicate(timeout=30)

        # Assert
        self.assertEqual(printed.split("graph: ")[0], (
            "whole request, about 56 tokens\n"
            "     14 tokens  Tool definitions\n"
            "      9 tokens  Skills from plugins\n"
            "      0 tokens  System prompt\n"
            "      0 tokens  CLAUDE.md\n"
            "      0 tokens  Auto-memory\n"
            "      0 tokens  Hook text\n"
            "      0 tokens  Tool names, sent by name only\n"
            "      0 tokens  Agents from plugins\n"
            "      0 tokens  MCP server instructions\n"
            "      0 tokens  Skills outside plugins\n"
            "      0 tokens  Agents outside plugins\n"
            "     33 tokens  Everything else\n"
            "1 tools in full, about 14 tokens; 0 by name only\n"
            "     14 tokens  Bash\n"
            "1 plugins, about 9 tokens\n"
            "      9 tokens  demo\n"
        ))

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

    def start_until_logged(self):
        """Start a capture whose stand-in for agent-proxy wrote a raw log; return (process, the proxy's id, the folder).

        The log carries no tools, so the capture goes on waiting until the test stops it.
        """
        logging = (
            'import fs from "node:fs"; import http from "node:http"; fs.mkdirSync("logs"); '
            'fs.writeFileSync("logs/1.request.txt", JSON.stringify({ messages: "my-private-note" })); fs.writeFileSync("logs/1.md", ""); '
            'http.createServer().listen(Number(process.env.PORT)); fs.writeFileSync("pid", `${process.pid}\\n`);\n'
        )
        (self.root / "proxy.mjs").write_text(logging, encoding="utf-8")
        process = self.start("--proxy", str(self.root / "proxy.mjs"), "--wait", "20")
        deadline = time.monotonic() + 10
        while not [pid for pid in (self.root / "temp").glob("*/pid") if pid.read_text().endswith("\n")]:
            self.assertLess(time.monotonic(), deadline, "the stand-in for agent-proxy did not start")
            time.sleep(0.05)
        folder = next((self.root / "temp").glob("*/pid")).parent
        return process, int((folder / "pid").read_text()), folder

    def test_the_raw_log_of_a_killed_capture_is_deleted_by_the_next_run(self):
        # Arrange: SIGKILL gives the capture no chance to delete its folder, nor to stop agent-proxy
        process, proxy_pid, folder = self.start_until_logged()
        process.kill()
        process.communicate(timeout=10)
        os.kill(proxy_pid, signal.SIGKILL)
        self.assertTrue((folder / "logs/1.request.txt").exists())

        # Act
        self.graph_log([])

        # Assert
        self.assertEqual(list((self.root / "temp").iterdir()), [])

    def test_a_raw_log_of_a_killed_capture_can_be_graphed_with_from(self):
        # Arrange
        process, proxy_pid, folder = self.start_until_logged()
        process.kill()
        process.communicate(timeout=10)
        os.kill(proxy_pid, signal.SIGKILL)
        log = folder / "logs/1.request.txt"
        log.write_text(json.dumps({"model": "m", "tools": [tool("Bash", "Runs.")], "messages": []}), encoding="utf-8")

        # Act
        run = self.start("--from", str(log))
        printed, errors = run.communicate(timeout=30)

        # Assert
        self.assertEqual(run.returncode, 0, errors)
        self.assertIn("1 tools in full", printed)
        self.assertTrue(log.exists())

    @unittest.skipIf(os.getuid() == 0, "root deletes a file whatever its folder allows")
    def test_a_raw_log_that_could_not_be_deleted_is_deleted_by_a_later_run(self):
        # Arrange: the first run after the kill has no right to delete the log
        process, proxy_pid, folder = self.start_until_logged()
        process.kill()
        process.communicate(timeout=10)
        os.kill(proxy_pid, signal.SIGKILL)
        (folder / "logs").chmod(0o500)
        self.graph_log([])
        self.assertTrue((folder / "logs/1.request.txt").exists())
        (folder / "logs").chmod(0o700)

        # Act
        self.graph_log([])

        # Assert
        self.assertEqual(list((self.root / "temp").iterdir()), [])

    def test_a_run_leaves_the_folder_of_a_capture_that_still_runs(self):
        # Arrange
        process, _, folder = self.start_until_logged()

        # Act
        self.graph_log([])

        # Assert
        self.assertTrue((folder / "logs/1.request.txt").exists())
        process.terminate()
        process.communicate(timeout=10)

    def test_a_run_deletes_a_folder_of_version_0_3_0_once_it_is_a_day_old_and_no_other_folder(self):
        # Arrange: 0.3.0 left no lock; the others are a capture of 0.3.0 that may still run, and folders of someone's own
        temp = self.root / "temp"
        day_ago = time.time() - 25 * 60 * 60
        for name in ("tool-description-graph-old_1234", "tool-description-graph-new_1234", "tool-description-graph-notes", "tool-description-graph-mine1234"):
            (temp / name).mkdir()
            (temp / name / ("notes.md" if name.endswith(("notes", "mine1234")) else "proxy.mjs")).touch()
            if not name.endswith("new_1234"):
                os.utime(temp / name, (day_ago, day_ago))
        (temp / "tool-description-graph-link1234").symlink_to(self.root / "project")
        # A folder of someone's own that has the name of a capture's, and a lock file of another program
        (temp / "tool-description-graph-lock1234").mkdir()
        (temp / "tool-description-graph-lock1234/lock").write_text("4711\n", encoding="utf-8")
        (temp / "tool-description-graph-lock1234/notes.md").touch()

        # Act
        self.graph_log([])

        # Assert
        self.assertTrue((temp / "tool-description-graph-lock1234/notes.md").exists())
        self.assertEqual(
            sorted(path.name for path in temp.iterdir()),
            ["tool-description-graph-link1234", "tool-description-graph-lock1234", "tool-description-graph-mine1234", "tool-description-graph-new_1234", "tool-description-graph-notes"],
        )

    def test_runs_that_finish_in_the_same_second_each_keep_their_own_files(self):
        # Arrange
        logs = []
        for number in range(6):
            log = self.root / f"{number}.request.txt"
            log.write_text(json.dumps({"model": f"model-{number}", "tools": [tool("Bash", "Runs.")], "messages": []}), encoding="utf-8")
            logs.append(log)

        # Act
        processes = [self.start("--from", str(log)) for log in logs]
        printed = [process.communicate(timeout=30)[0] for process in processes]

        # Assert: every run names two files that hold its own request
        expected = ["model-0", "model-1", "model-2", "model-3", "model-4", "model-5"]
        saved = {path.stem: json.loads(path.read_text(encoding="utf-8"))["model"] for path in (self.root / "out").glob("*.json")}
        self.assertEqual(sorted(saved.values()), expected)
        for output, model in zip(printed, expected):
            page = Path(output.split("graph: ")[1].splitlines()[0])
            self.assertEqual(saved[page.stem], model)
            self.assertIn(model, page.read_text(encoding="utf-8"))

    def names_after_results_with(self, *suffixes):
        """Graph a log when every second of the next minute has results with these endings; return the names the run printed."""
        now = datetime.datetime.now()
        earlier = [
            self.root / "out" / f"{now + datetime.timedelta(seconds=second):%Y-%m-%d_%H%M%S}{suffix}"
            for second in range(60) for suffix in suffixes
        ]
        for path in earlier:
            path.write_text("earlier", encoding="utf-8")
        log = self.root / "one.request.txt"
        log.write_text(json.dumps({"model": "m", "tools": [tool("Bash", "Runs.")], "messages": []}), encoding="utf-8")

        printed, errors = self.start("--from", str(log)).communicate(timeout=30)

        self.assertEqual({path.read_text(encoding="utf-8") for path in earlier}, {"earlier"}, errors)
        return printed

    def test_a_run_in_the_second_of_another_takes_the_next_number(self):
        # Act
        second = self.names_after_results_with(".json", ".html")
        third = self.names_after_results_with(".json", ".html", "-2.json", "-2.html")

        # Assert
        self.assertRegex(second, r"graph: .*_\d{6}-2\.html\ndata:  .*_\d{6}-2\.json\n")
        self.assertRegex(third, r"graph: .*_\d{6}-3\.html\ndata:  .*_\d{6}-3\.json\n")

    def test_a_graph_whose_json_was_deleted_is_not_written_over(self):
        # Act
        printed = self.names_after_results_with(".html")

        # Assert
        self.assertRegex(printed, r"graph: .*_\d{6}-2\.html\ndata:  .*_\d{6}-2\.json\n")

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
