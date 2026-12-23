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
# Writes every key it gets to $RECEIVED. Shows $DIALOG at once, or after the first key when $LATE is set.
CLAUDE = f"""#!{sys.executable}
import os, sys, tty
tty.setraw(0)
show = lambda: os.write(1, os.environ.get("DIALOG", "").encode())
late = "LATE" in os.environ
late or show()
with open(os.environ["RECEIVED"], "ab", buffering=0) as received:
    while True:
        received.write(os.read(0, 1))
        if late:
            late = False
            show()
"""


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

    def graph_log(self, messages):
        log = self.root / "one.request.txt"
        tools = [{"name": "Bash", "description": "Runs a command — 実行", "input_schema": {}}]
        log.write_text(json.dumps({"model": "m", "tools": tools, "messages": messages}, ensure_ascii=False), encoding="utf-8")
        process = self.start("--from", str(log), LC_ALL="C")
        _, errors = process.communicate(timeout=30)
        self.assertEqual(process.returncode, 0, errors)
        return next((self.root / "out").glob("*.json")).read_text(encoding="utf-8")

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


if __name__ == "__main__":
    unittest.main()
