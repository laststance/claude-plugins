"""Behavior tests for the tool-description-graph script.

Each test runs the script as SKILL.md does. Stand-ins for `claude` and
agent-proxy take the place of the real ones, so nothing is sent.
"""

import datetime
import json
import os
import re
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
    maxDiff = None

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
        request = {"model": "m", "tools": [tool("Bash", "Runs a command — 実行"), *tools], "messages": messages}
        if system:
            request["system"] = system
        return self.graph_body(json.dumps(request, ensure_ascii=False), **variables)

    def graph_body(self, body, **variables):
        """Graph a request given as the JSON that was sent; return the text of the JSON file."""
        log = self.root / "one.request.txt"
        log.write_text(body, encoding="utf-8")
        process = self.start("--from", str(log), LC_ALL="C", **variables)
        _, errors = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 0, errors)
        return next((self.root / "out").glob("*.json")).read_text(encoding="utf-8")

    def data_in_page(self):
        """Return the data that the HTML file of the last graph holds."""
        page = next((self.root / "out").glob("*.html")).read_text(encoding="utf-8")
        return json.loads(re.search(r'<script type="application/json" id="data">(.*?)</script>', page, re.S)[1])

    def joined_texts(self, data):
        """Return {path: text} from the items of all sections, sorted by where they stood and joined."""
        items = [item for section in data["sections"] for item in section["parts"] if "at" in item]
        texts = {}
        for item in sorted(items, key=lambda item: (item["at"]["path"], item["at"]["position"])):
            before = texts.get(item["at"]["path"], "")
            self.assertEqual(item["at"]["position"], len(before), item)
            texts[item["at"]["path"]] = before + item["text"]
        return texts

    def assert_sizes_add_up(self, data, body):
        """Assert that the items add up to their section and the sections to the bytes that were sent."""
        for section in data["sections"]:
            self.assertEqual(sum(item["bytes"] for item in section["parts"]), section["bytes"], section["name"])
        self.assertEqual(sum(section["bytes"] for section in data["sections"]), len(body.encode()))
        self.assertEqual(data["requestBytes"], len(body.encode()))

    def items_of(self, saved):
        """Return {section: [(kind, name, text)]} for the sections that have items, without the frame."""
        sections = {}
        for section in json.loads(saved)["sections"]:
            items = [(item["kind"], item["name"], item.get("text")) for item in section["parts"] if item["kind"] != "frame"]
            if items:
                sections[section["name"]] = items
        return sections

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

    def test_a_tool_list_quoted_in_a_message_shows_as_the_message_and_counts_no_tool(self):
        # Arrange
        quote = "The following deferred tools are now available via ToolSearch.\nmy-note"

        # Act
        saved = self.graph_log([{"role": "user", "content": quote}])

        # Assert
        self.assertEqual(json.loads(saved)["deferred"], [])
        self.assertEqual(self.items_of(saved)["Everything else"], [
            ("text", "The following deferred tools are now available via ToolSearch.", quote),
        ])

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
        self.assertEqual((demo["name"], demo["version"], demo["bytes"]), ("demo", "1.2.0", 236))
        self.assertEqual(
            [(part["kind"], part["name"], part["bytes"], part["text"]) for part in demo["parts"]],
            [
                ("mcp tool", "mcp__plugin_demo_docs__find", 79, "Finds."),
                ("skill", "search", 44, "- demo:search (search): Searches the docs.\n"),
                ("mcp server instructions", "plugin:demo:docs", 37, "## plugin:demo:docs\nDemo server.\n\n"),
                ("agent", "reader", 32, "- demo:reader: Reads one page.\n"),
                ("mcp tool name", "mcp__plugin_demo_docs__read", 31, "mcp__plugin_demo_docs__read\n\n"),
                ("skill", "list", 13, "- demo:list\n"),
            ],
        )

    def test_a_users_own_skill_with_a_colon_in_its_name_is_not_taken_for_a_plugin(self):
        # Arrange
        system = f"{SKILLS}- sc:research: Researches a topic.\n- pstack:how: Explains code."

        # Act
        plugins = self.plugins_of(system, installed("pstack@pstack-claude"))

        # Assert
        self.assertEqual(plugins, {"pstack": {("skill", "how"): "- pstack:how: Explains code."}})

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
            "- Explore: Read-only search. (Tools: Read)\n"
            "- other:writer: Writes pages\nand keeps a log. (Tools: All tools)\n"
            "- last:checker: Checks.\n\nThen reports. (Tools: All tools)\n\n"
            "When you launch multiple agents for independent work, send them in one message."
        )

        # Act
        plugins = self.plugins_of(system, installed("demo-docs@m", "other@m", "last@m"))

        # Assert
        self.assertEqual(plugins, {
            "demo-docs": {
                ("agent", "reader"):
                    "- demo-docs:reader: Reads one page.\n\nSecond paragraph of the agent description. (Tools: All tools)\n"
            },
            "other": {("agent", "writer"): "- other:writer: Writes pages\nand keeps a log. (Tools: All tools)\n"},
            "last": {("agent", "checker"): "- last:checker: Checks.\n\nThen reports. (Tools: All tools)\n\n"},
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
            "## plugin:demo-docs:docs_api\nDemo server.\n\n## Usage\n\nCall find first.\n\n## plugin_setup\n\nTen calls.\n\n",
        )

    def test_a_plugin_that_claude_does_not_list_is_found_through_its_mcp_server(self):
        # Arrange
        system = f"{AGENTS}- demo-docs:reader: Reads.\n\n{SKILLS}- demo-docs:lookup: Looks up."

        # Act
        plugins = self.plugins_of(system, [], [tool("mcp__plugin_demo-docs_docs_api__find", "Finds.")])

        # Assert
        self.assertEqual(plugins, {"demo-docs": {
            ("mcp tool", "mcp__plugin_demo-docs_docs_api__find"): "Finds.",
            ("skill", "lookup"): "- demo-docs:lookup: Looks up.",
            ("agent", "reader"): "- demo-docs:reader: Reads.\n\n",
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
            ("mcp server instructions", "code-view"):
                "## code-view\nTools registered by the code-view plugin through $.tool.register.\n\n",
            ("mcp tool name", "mcp__code-view__find"): "mcp__code-view__find\n\n",
        }})

    def test_a_users_own_server_with_the_name_of_a_plugin_is_not_counted_toward_the_plugin(self):
        # Arrange
        system = f"{DEFERRED}mcp__context7__read\n\n{SERVERS}## context7\nFetches docs."

        # Act
        plugins = self.plugins_of(system, installed("context7@m"), [tool("mcp__context7__find", "Finds.")])

        # Assert
        self.assertEqual(plugins, {"context7": {}})

    def test_a_list_quoted_by_a_person_a_file_or_a_hook_shows_where_it_stands_and_counts_as_no_list(self):
        # Arrange
        quote = f"{DEFERRED}mcp__plugin_demo_docs__read\n\n{SKILLS}- demo:quoted: Quoted."
        messages = [{"role": "user", "content": [
            {"type": "text", "text": f"{CLAUDE_MD}{quote}\n</system-reminder>"},
            {"type": "text", "text": f"{MEMORY}{quote}\n</system-reminder>"},
            {"type": "text", "text": f"<system-reminder>\nUserPromptSubmit hook additional context: {quote}\n</system-reminder>"},
            {"type": "text", "text": f"Look at this.\n\n{quote}"},
        ]}]

        # Act
        saved = self.graph_log(messages, system=f"You are Claude Code.\n\n{quote}", PLUGINS=json.dumps(installed("demo@m")))

        # Assert
        self.assertEqual(json.loads(saved)["deferred"], [])
        self.assertEqual(json.loads(saved)["plugins"][0]["parts"], [])
        sections = self.items_of(saved)
        del sections["Tool definitions"]
        self.assertEqual(sections, {
            "System prompt": [("system prompt", "You are Claude Code.", f"You are Claude Code.\n\n{quote}")],
            "CLAUDE.md": [("text", "CLAUDE.md", f"{CLAUDE_MD}{quote}\n</system-reminder>")],
            "Auto-memory": [("text", "Auto-memory", f"{MEMORY}{quote}\n</system-reminder>")],
            "Hook text": [(
                "hook", "UserPromptSubmit hook additional context",
                f"<system-reminder>\nUserPromptSubmit hook additional context: {quote}\n</system-reminder>",
            )],
            "Everything else": [("text", "Look at this.", f"Look at this.\n\n{quote}")],
        })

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
        self.assertEqual(
            [(part["kind"], part["text"]) for part in parts],
            [("skill", "- demo:search: Searches.\n"), ("agent", "- demo:reader: Reads.\n")],
        )

    def test_every_section_lists_its_items_with_the_text_that_was_sent(self):
        # Arrange: the texts in the order of Claude Code 2.1.358, and two more in a later message
        system_message = (
            "SessionStart:startup hook success: Use the wiki.\n\n# Rules\n\nBe short.\n\n"
            "SessionStart hook additional context: Ready.\n\n"
            f"{ENVIRONMENT}macOS\n\n"
            f"{DEFERRED}CronList\nmcp__serena__read: Reads a file\n\n"
            "The following MCP servers are configured but failed to connect: docs\n\n"
            f"{AGENTS}- demo:reader: Reads one page.\n- Explore: Searches.\n- Plan: Plans the work.\n\nWhen you launch multiple agents, do it at once.\n\n"
            f"{SERVERS}## serena\nSymbol tools.\n\n## plugin:demo:docs\nDemo server.\n\n"
            f"{SKILLS}- demo:search: Searches the docs.\n- run: Launches the app.\n- html\n\n"
            "Today's date is 2027-01-01."
        )
        messages = [
            {"role": "user", "content": [
                {"type": "text", "text": (
                    f"{CLAUDE_MD}Contents of /home/me/.claude/CLAUDE.md (user's private global instructions for all projects):\n\nUse pnpm.\n\n"
                    "Contents of /work (old)/CLAUDE.md (project instructions, checked into the codebase):\n\nRun the tests.\n</system-reminder>"
                )},
                {"type": "text", "text": f"{MEMORY}The user likes tea.\n</system-reminder>"},
                {"type": "text", "text": "Reply with exactly: ok"},
            ]},
            {"role": "system", "content": [{"type": "text", "text": system_message}]},
            {"role": "user", "content": [
                {"type": "text", "text": "<system-reminder>\nUserPromptSubmit hook additional context: Hi.\n</system-reminder>"},
                {"type": "text", "text": f"<system-reminder>\n{DEFERRED}mcp__late__find\n</system-reminder>"},
            ]},
        ]
        system = [
            {"type": "text", "text": "You are Claude Code."},
            {"type": "text", "text": "Help the user.\n\n# Tone\n\nBe brief.\n\n## Words\n\nFew.\n\n# Tools\n\nUse them."},
        ]

        # Act
        saved = self.graph_log(messages, system=system, PLUGINS=json.dumps(installed("demo@m")))

        # Assert
        data = json.loads(saved)
        self.assertEqual(self.items_of(saved), {
            "CLAUDE.md": [
                ("file", "/work (old)/CLAUDE.md", "Contents of /work (old)/CLAUDE.md (project instructions, checked into the codebase):\n\nRun the tests.\n</system-reminder>"),
                ("file", "/home/me/.claude/CLAUDE.md", "Contents of /home/me/.claude/CLAUDE.md (user's private global instructions for all projects):\n\nUse pnpm.\n\n"),
                ("opening text", "Opening text", "<system-reminder>\nCodebase and user instructions are shown below. Adhere to them.\n\n"),
            ],
            "Hook text": [
                ("hook", "UserPromptSubmit hook additional context", "<system-reminder>\nUserPromptSubmit hook additional context: Hi.\n</system-reminder>"),
                ("hook", "SessionStart:startup hook success", "SessionStart:startup hook success: Use the wiki.\n\n# Rules\n\nBe short.\n\n"),
                ("hook", "SessionStart hook additional context", "SessionStart hook additional context: Ready.\n\n"),
            ],
            "Tool names, sent by name only": [
                ("opening text", "Opening text", "<system-reminder>\nThe following deferred tools are now available via ToolSearch. Load them first:\n"),
                ("opening text", "Opening text", "The following deferred tools are now available via ToolSearch. Load them first:\n"),
                ("mcp tool name", "mcp__serena__read", "mcp__serena__read: Reads a file\n\n"),
                ("mcp tool name", "mcp__late__find", "mcp__late__find\n"),
                ("built-in tool name", "CronList", "CronList\n"),
            ],
            "System prompt": [
                ("system prompt", "# Tone", "# Tone\n\nBe brief.\n\n## Words\n\nFew.\n\n"),
                ("system prompt", "You are Claude Code.", "You are Claude Code."),
                ("system prompt", "# Tools", "# Tools\n\nUse them."),
                ("system prompt", "Help the user.", "Help the user.\n\n"),
            ],
            "Auto-memory": [
                ("text", "Auto-memory", "<system-reminder>\nAuto-memory is shown below.\n\nThe user likes tea.\n</system-reminder>"),
            ],
            "Tool definitions": [("built-in tool", "Bash", "Runs a command — 実行")],
            "MCP server instructions": [
                ("mcp server instructions", "plugin:demo:docs", "## plugin:demo:docs\nDemo server.\n\n"),
                ("mcp server instructions", "serena", "## serena\nSymbol tools.\n\n"),
            ],
            "Agents outside plugins": [
                ("agent", "Plan", "- Plan: Plans the work.\n\n"),
                ("agent", "Explore", "- Explore: Searches.\n"),
            ],
            "Skills outside plugins": [
                ("skill", "run", "- run: Launches the app.\n"),
                ("skill", "html", "- html\n\n"),
            ],
            "Skills from plugins": [("skill", "demo:search", "- demo:search: Searches the docs.\n")],
            "Agents from plugins": [("agent", "demo:reader", "- demo:reader: Reads one page.\n")],
            "Everything else": [
                ("text", "# MCP Server Instructions", "# MCP Server Instructions\n\nThe following MCP servers have provided instructions:\n\n"),
                ("text", "# Environment", "# Environment\nYou have been invoked in the following environment: macOS\n\n"),
                ("text", "The following MCP servers are configured but failed to connect: docs", "The following MCP servers are configured but failed to connect: docs\n\n"),
                ("text", "The following skills are available for use with the Skill tool:", "The following skills are available for use with the Skill tool:\n\n"),
                ("text", "When you launch multiple agents, do it at once.", "When you launch multiple agents, do it at once.\n\n"),
                ("text", "Available agent types for the Agent tool:", "Available agent types for the Agent tool:\n"),
                ("text", "Today's date is 2027-01-01.", "Today's date is 2027-01-01."),
                ("text", "Reply with exactly: ok", "Reply with exactly: ok"),
                ("text", "</system-reminder>", "</system-reminder>"),
            ],
        })
        self.assertEqual([(section["name"], section["bytes"]) for section in data["sections"]], [
            ("CLAUDE.md", 318),
            ("Tool names, sent by name only", 243),
            ("Hook text", 208),
            ("System prompt", 101),
            ("Auto-memory", 89),
            ("Tool definitions", 75),
            ("MCP server instructions", 65),
            ("Agents outside plugins", 49),
            ("Skills outside plugins", 36),
            ("Skills from plugins", 35),
            ("Agents from plugins", 32),
            ("Everything else", 804),
        ])
        self.assertEqual(data["requestBytes"], 2055)  # the sum of the twelve

    def test_no_character_of_a_difficult_text_gets_lost_and_every_byte_counts_once(self):
        # Arrange
        difficult = "\ttab \r\nCRLF\r\n\r\n\n\n\"quotes\" \\ back\\n 日本語 🧑‍💻 \u0000\u001b[0m\u007f\u2028 </script><b> … trailing  \n\n "
        system_message = (
            f"SessionStart hook additional context:  {difficult}\n"
            f"{DEFERRED}  CronList\r\n\tMonitor: {difficult}\n\n{difficult}\n"
            f"{AGENTS}\n- Explore: {difficult}\n- Plan: x (Tools: *)  \n\n{difficult}\n"
            f"{SERVERS}## docs\n{difficult}\n## Not a server\n{difficult}\n"
            f"{SKILLS}{difficult}\n- run: {difficult}\n- html\n\n\n{difficult}"
        )
        request = {
            "model": "m",
            "messages": [
                {"role": "user", "content": [
                    {"type": "text", "text": f"{CLAUDE_MD}{difficult}\nContents of /a/CLAUDE.md:\n{difficult}</system-reminder>\n"},
                    {"type": "text", "text": difficult},
                    {"type": "text", "text": ""},
                    {"type": "text", "text": "…"},
                    {"type": "text", "text": " \n\t"},
                ]},
                {"role": "system", "content": system_message},
            ],
            "system": [{"type": "text", "text": f"{difficult}\n# One\n{difficult}\n# Two"}],
            "tools": [tool("Bash", difficult), tool("mcp__docs__find", "…")],
        }
        body = json.dumps(request, ensure_ascii=False, separators=(",", ":"))

        # Act
        in_file = json.loads(self.graph_body(body))
        in_page = self.data_in_page()

        # Assert
        for data in (in_file, in_page):
            self.assertEqual(self.joined_texts(data), {
                "messages[0].content[0]": f"{CLAUDE_MD}{difficult}\nContents of /a/CLAUDE.md:\n{difficult}</system-reminder>\n",
                "messages[0].content[1]": difficult,
                "messages[0].content[3]": "…",
                "messages[0].content[4]": " \n\t",
                "messages[1].content": system_message,
                "system[0]": f"{difficult}\n# One\n{difficult}\n# Two",
            })
            tools = next(section["parts"] for section in data["sections"] if section["name"] == "Tool definitions")
            self.assertEqual({item["name"]: item["text"] for item in tools}, {"Bash": difficult, "mcp__docs__find": "…"})
            self.assert_sizes_add_up(data, body)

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
            ("Tool definitions", 75),
            ("Skills", 59),
            ("Agents", 56),
            ("MCP server instructions", 37),
            ("System prompt", 0),
            ("CLAUDE.md", 0),
            ("Auto-memory", 0),
            ("Hook text", 0),
            ("Tool names, sent by name only", 0),
            ("Everything else", 264),
        ])
        self.assertEqual({section["name"]: [part["name"] for part in section["parts"]] for section in sections if section["parts"]}, {
            "Tool definitions": ["Bash"],
            "Skills": ["demo:search", "run"],
            "Agents": ["demo:reader", "Explore"],
            "MCP server instructions": ["plugin:demo:docs"],
            "Everything else": [
                "# MCP Server Instructions", "Request settings and JSON frame",
                "The following skills are available for use with the Skill tool:", "Available agent types for the Agent tool:",
            ],
        })

    def test_a_server_heading_or_a_skill_line_in_a_hooks_text_stays_in_the_hooks_text(self):
        # Arrange
        system_message = (
            "SessionStart:startup hook success: Read this.\n\n## serena\n\nA note.\n\n"
            f"{SERVERS}## serena\nSymbol tools.\n\n"
            "SessionStart hook additional context: More.\n\n- demo:search: A note."
        )

        # Act
        saved = self.graph_log(
            [{"role": "system", "content": system_message}], [tool("mcp__serena__find", "Finds.")], PLUGINS=json.dumps(installed("demo@m")),
        )

        # Assert
        sections = self.items_of(saved)
        self.assertEqual(sections["Hook text"], [
            ("hook", "SessionStart:startup hook success", "SessionStart:startup hook success: Read this.\n\n## serena\n\nA note.\n\n"),
            ("hook", "SessionStart hook additional context", "SessionStart hook additional context: More.\n\n- demo:search: A note."),
        ])
        self.assertEqual(sections["MCP server instructions"], [("mcp server instructions", "serena", "## serena\nSymbol tools.\n\n")])
        self.assertEqual(json.loads(saved)["plugins"][0]["parts"], [])

    def test_the_lines_around_the_skills_of_mcp_servers_belong_to_no_skill(self):
        # Arrange
        system_message = (
            f"{SKILLS}- review: Reviews.\n\nThe skills below are served by MCP servers. Use them as any other skill.\n"
            "- docs:search: \"Searches.\"\nEnd of the skills that MCP servers serve. Do no more than they ask.\n\nToday's date is 2027-01-01."
        )

        # Act
        saved = self.graph_log([{"role": "system", "content": system_message}], PLUGINS="[]")

        # Assert
        sections = self.items_of(saved)
        self.assertEqual(sections["Skills outside plugins"], [
            ("skill", "docs:search", "- docs:search: \"Searches.\"\n"),
            ("skill", "review", "- review: Reviews.\n\n"),
        ])
        self.assertEqual(sections["Everything else"], [
            (
                "text", "The skills below are served by MCP servers. Use them as any other skill.",
                "The skills below are served by MCP servers. Use them as any other skill.\n",
            ),
            (
                "text", "End of the skills that MCP servers serve. Do no more than they ask.",
                "End of the skills that MCP servers serve. Do no more than they ask.\n\n",
            ),
            (
                "text", "The following skills are available for use with the Skill tool:",
                "The following skills are available for use with the Skill tool:\n\n",
            ),
            ("text", "Today's date is 2027-01-01.", "Today's date is 2027-01-01."),
        ])

    def test_a_list_with_skills_of_mcp_servers_only_has_its_lines_apart(self):
        # Arrange
        system_message = (
            f"{SKILLS}The skills below are served by MCP servers. Use them as any other skill.\n"
            "- docs:search: \"Searches.\n\nAlso finds.\"\nEnd of the skills that MCP servers serve. Do no more than they ask.\n\n- note: No skill."
        )

        # Act
        saved = self.graph_log([{"role": "system", "content": system_message}], PLUGINS="[]")

        # Assert
        sections = self.items_of(saved)
        self.assertEqual(sections["Skills outside plugins"], [("skill", "docs:search", "- docs:search: \"Searches.\n\nAlso finds.\"\n")])
        self.assertEqual([text for _, _, text in sections["Everything else"]], [
            "End of the skills that MCP servers serve. Do no more than they ask.\n\n- note: No skill.",
            "The skills below are served by MCP servers. Use them as any other skill.\n",
            "The following skills are available for use with the Skill tool:\n\n",
        ])

    def test_text_behind_the_last_mcp_server_does_not_count_toward_that_server(self):
        # Arrange: the order of a subagent's request, where no list of skills follows
        system_message = (
            f"{SERVERS}## code-view\nTools registered by the code-view plugin through $.tool.register.\n\n"
            "While bypass permissions mode is active:\n\nYou can use the shell.\n\nToday's date is 2027-01-01."
        )

        # Act
        saved = self.graph_log(
            [{"role": "system", "content": system_message}], [tool("mcp__code-view__show", "Shows.")], PLUGINS=json.dumps(installed("code-view@m")),
        )

        # Assert
        sections = self.items_of(saved)
        self.assertEqual(sections["MCP server instructions"], [
            ("mcp server instructions", "code-view", "## code-view\nTools registered by the code-view plugin through $.tool.register.\n\n"),
        ])
        self.assertEqual(sections["Everything else"][1:], [
            ("text", "While bypass permissions mode is active:", "While bypass permissions mode is active:\n\nYou can use the shell.\n\n"),
            ("text", "Today's date is 2027-01-01.", "Today's date is 2027-01-01."),
        ])

    def test_a_date_in_the_instructions_of_a_mcp_server_stays_with_the_server(self):
        # Arrange
        system_message = (
            f"{SERVERS}## calendar\nToday's date is 2027-01-02.\nUse it for appointments.\n\n## docs\nSearch first.\n\nToday's date is 2027-01-02.\n"
        )
        tools = [tool("mcp__calendar__find", "Finds."), tool("mcp__docs__find", "Finds.")]

        # Act
        saved = self.graph_log([{"role": "system", "content": system_message}], tools)

        # Assert
        self.assertEqual(self.items_of(saved)["MCP server instructions"], [
            ("mcp server instructions", "calendar", "## calendar\nToday's date is 2027-01-02.\nUse it for appointments.\n\n"),
            ("mcp server instructions", "docs", "## docs\nSearch first.\n\n"),
        ])

    def test_a_list_in_the_description_of_an_agent_is_no_agent_of_its_own(self):
        # Arrange
        reader = "- demo:reader: Reads one page. Use it for:\n\n- Examples: a manual\n- Notes\n\nNot for code. (Tools: Read, Grep)\n"
        system_message = f"{AGENTS}{reader}- Explore: Searches. (Tools: *)\n\nWhen you launch agents:\n\n- Parallel: at once."

        # Act
        saved = self.graph_log([{"role": "system", "content": system_message}], PLUGINS=json.dumps(installed("demo@m")))

        # Assert
        sections = self.items_of(saved)
        self.assertEqual(sections["Agents from plugins"], [("agent", "demo:reader", reader)])
        self.assertEqual(sections["Agents outside plugins"], [("agent", "Explore", "- Explore: Searches. (Tools: *)\n\n")])
        self.assertIn(("text", "When you launch agents:", "When you launch agents:\n\n- Parallel: at once."), sections["Everything else"])

    def test_items_of_the_same_size_keep_the_order_of_the_request(self):
        # Arrange: each of the three takes 24 bytes
        messages = [
            {"role": "user", "content": "First, twenty-four bytes"},
            {"role": "assistant", "content": [{"type": "new", "value": 1}]},
            {"role": "user", "content": "Third, twenty-four bytes"},
        ]

        # Act
        saved = self.graph_log(messages)

        # Assert
        parts = json.loads(saved)["sections"][-1]["parts"]
        self.assertEqual([(part["name"], part["bytes"]) for part in parts if part["kind"] != "frame"], [
            ("First, twenty-four bytes", 24), ("new in messages[1].content[0]", 24), ("Third, twenty-four bytes", 24),
        ])

    def test_a_plugins_tool_without_a_description_has_an_empty_text(self):
        # Arrange
        tools = [{"name": "mcp__plugin_demo_docs__find", "input_schema": {}}]

        # Act
        plugins = self.plugins_of("", installed("demo@m"), tools)

        # Assert
        self.assertEqual(plugins, {"demo": {("mcp tool", "mcp__plugin_demo_docs__find"): ""}})

    def test_a_tool_name_in_two_lists_shows_twice_and_a_tool_sent_in_full_is_not_deferred(self):
        # Arrange
        lists = f"{DEFERRED}Monitor\nmcp__plugin_demo_docs__find\n\n{DEFERRED}Monitor\nmcp__plugin_demo_docs__find"

        # Act
        saved = self.graph_log(
            [{"role": "system", "content": lists}], [tool("mcp__plugin_demo_docs__find", "Finds.")], PLUGINS=json.dumps(installed("demo@m")),
        )

        # Assert
        data = json.loads(saved)
        self.assertEqual(data["deferred"], ["Monitor"])
        self.assertEqual([name for _, name, _ in self.items_of(saved)["Tool names, sent by name only"]], [
            "Opening text", "Opening text", "mcp__plugin_demo_docs__find", "mcp__plugin_demo_docs__find", "Monitor", "Monitor",
        ])
        self.assertEqual(
            [(part["kind"], part["bytes"]) for part in data["plugins"][0]["parts"]],
            [("mcp tool", 79), ("mcp tool name", 31), ("mcp tool name", 27)],
        )

    def test_a_block_that_is_no_text_is_one_item_and_the_frame_shows_every_other_key(self):
        # Arrange: a later request of a session, as --from reads it
        body = json.dumps({
            "model": "m",
            "messages": [
                {"role": "user", "content": [{"type": "text", "text": "Hi", "cache_control": {"type": "ephemeral"}}]},
                {"role": "assistant", "content": [
                    {"type": "thinking", "thinking": "Hm.", "signature": "c2ln"},
                    {"type": "tool_use", "id": "1", "name": "Bash", "input": {"command": "ls"}},
                ]},
                {"role": "user", "content": [
                    {"type": "tool_result", "tool_use_id": "1", "content": [{"type": "text", "text": f"{SKILLS}- demo:quoted: Quoted."}]},
                    {"type": "brand_new", "value": 1},
                ]},
            ],
            "system": "You are Claude Code.",
            "tools": [tool("Bash", "Runs.")],
            "max_tokens": 64000,
            "stream": True,
        }, separators=(",", ":"))

        # Act
        data = json.loads(self.graph_body(body, PLUGINS=json.dumps(installed("demo@m"))))

        # Assert
        rest = {item["name"]: item for item in data["sections"][-1]["parts"]}
        self.assertEqual(sorted(rest), [
            "Hi", "Request settings and JSON frame", "brand_new in messages[2].content[1]", "thinking in messages[1].content[0]",
            "tool_result in messages[2].content[0]", "tool_use in messages[1].content[1]",
        ])
        self.assertEqual(
            rest["tool_use in messages[1].content[1]"]["json"],
            '{\n  "type": "tool_use",\n  "id": "1",\n  "name": "Bash",\n  "input": {\n    "command": "ls"\n  }\n}',
        )
        self.assertIn("- demo:quoted: Quoted.", rest["tool_result in messages[2].content[0]"]["json"])
        self.assertEqual(json.loads(rest["Request settings and JSON frame"]["json"]), {
            "model": "m",
            "messages": [
                {"role": "user", "content": [{"type": "text", "text": "…", "cache_control": {"type": "ephemeral"}}]},
                {"role": "assistant", "content": ["…", "…"]},
                {"role": "user", "content": ["…", "…"]},
            ],
            "system": "…",
            "tools": "…",
            "max_tokens": 64000,
            "stream": True,
        })
        self.assertEqual(data["plugins"][0]["parts"], [])
        self.assert_sizes_add_up(data, body)

    def test_every_key_of_a_tool_shows_also_without_a_description(self):
        # Arrange
        tools = [
            {"name": "Bash", "description": "Runs.", "input_schema": {"type": "object"}, "strict": True},
            {"name": "web_search", "type": "web_search_20250305"},
            {"name": "Empty", "description": "", "input_schema": {}},
        ]
        body = json.dumps({"model": "m", "tools": tools, "messages": []}, separators=(",", ":"))

        # Act
        data = json.loads(self.graph_body(body))

        # Assert
        items = {item["name"]: (item.get("text"), json.loads(item["json"])) for item in data["sections"][0]["parts"]}
        self.assertEqual(items, {
            "Bash": ("Runs.", {"name": "Bash", "input_schema": {"type": "object"}, "strict": True}),
            "web_search": (None, {"name": "web_search", "type": "web_search_20250305"}),
            "Empty": (None, {"name": "Empty", "description": "", "input_schema": {}}),
        })
        self.assert_sizes_add_up(data, body)

    def test_a_decimal_number_shows_as_it_was_sent(self):
        # Arrange
        body = '{"model":"m","tools":[{"name":"Bash","description":"Runs.","input_schema":{"minimum":0.00001,"maximum":1.50}}],"messages":[],"temperature":0.10}'

        # Act
        saved = self.graph_body(body)

        # Assert
        data = json.loads(saved)
        self.assertEqual(
            data["sections"][0]["parts"][0]["json"],
            '{\n  "name": "Bash",\n  "input_schema": {\n    "minimum": 0.00001,\n    "maximum": 1.50\n  }\n}',
        )
        self.assertIn('"temperature": 0.10', data["sections"][-1]["parts"][0]["json"])
        self.assertIn('"minimum": 0.00001', saved.split('"deferred"')[0])
        self.assert_sizes_add_up(data, body)

    def test_half_an_emoji_left_by_a_cut_text_does_not_stop_the_graph(self):
        # Arrange
        body = (
            '{"model":"m","tools":[{"name":"Bash","description":"Runs.","input_schema":{}}],"messages":[{"role":"user","content":['
            '{"type":"text","text":"Cut here: \\ud83d"},{"type":"tool_result","tool_use_id":"1","content":"\\udc4d and there"}]}]}'
        )

        # Act
        data = json.loads(self.graph_body(body))

        # Assert
        rest = {item["name"]: item for item in data["sections"][-1]["parts"]}
        self.assertEqual(rest["Cut here: \ud83d"]["text"], "Cut here: \ud83d")
        self.assertIn('"content": "\\udc4d and there"', rest["tool_result in messages[0].content[1]"]["json"])
        self.assert_sizes_add_up(data, body)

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
            "      8 tokens  Skills from plugins\n"
            "      0 tokens  System prompt\n"
            "      0 tokens  CLAUDE.md\n"
            "      0 tokens  Auto-memory\n"
            "      0 tokens  Hook text\n"
            "      0 tokens  Tool names, sent by name only\n"
            "      0 tokens  Agents from plugins\n"
            "      0 tokens  MCP server instructions\n"
            "      0 tokens  Skills outside plugins\n"
            "      0 tokens  Agents outside plugins\n"
            "     34 tokens  Everything else\n"
            "1 tools in full, about 14 tokens; 0 by name only\n"
            "     14 tokens  Bash\n"
            "1 plugins, about 8 tokens\n"
            "      8 tokens  demo\n"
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

    def test_only_the_user_who_ran_it_can_read_the_saved_request(self):
        # Arrange
        messages = [{"role": "user", "content": "Hi"}]

        # Act
        self.graph_log(messages)

        # Assert
        self.assertEqual({path.suffix: path.stat().st_mode & 0o777 for path in (self.root / "out").iterdir()}, {".json": 0o600, ".html": 0o600})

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
