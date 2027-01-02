"""Behavior tests for the graph page, in a headless browser.

Each test makes the page with the script, as SKILL.md does, and uses it with
real clicks and keys. They need Chrome or Chromium and are skipped without one;
`CHROME` names one in another place. The browser gets an empty profile and
reads one local file, so nothing is sent.
"""

import json
import os
import select
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "skills/tool-description-graph/scripts/tool_description_graph.py"
BROWSERS = (
    os.environ.get("CHROME", ""),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "google-chrome", "google-chrome-stable", "chromium", "chromium-browser",
)
BROWSER = next(filter(None, map(shutil.which, filter(None, BROWSERS))), None)
# Answers `plugin list --json` in place of the real `claude`.
CLAUDE = f"""#!{sys.executable}
import os, sys
print('[{{"id": "demo@market", "version": "1.2.0", "enabled": true}}]')
sys.exit(int(os.environ.get("PLUGINS_EXIT", "0")))
"""
SYSTEM_MESSAGE = (
    "SessionStart:startup hook success: Use the wiki.\n\n"
    "The following deferred tools are now available via ToolSearch. Load them first:\nCronList\nmcp__docs__read: Reads\n\n"
    "Available agent types for the Agent tool:\n- demo:reader: Reads one page.\n- Explore: Searches.\n\n"
    "# MCP Server Instructions\n\n## docs\nSearch first.\n\n"
    "The following skills are available for use with the Skill tool:\n\n- demo:search: Searches the docs.\n- run: Launches the app."
)
SECTIONS = [
    "Agents from plugins", "Agents outside plugins", "Auto-memory", "CLAUDE.md", "Everything else", "Hook text", "MCP server instructions",
    "Skills from plugins", "Skills outside plugins", "System prompt", "Tool definitions", "Tool names, sent by name only",
]


class Browser:
    """A headless browser with one page, run over Chrome's own protocol on two pipes. `GraphPageTests` starts one for all its tests."""

    def __init__(self, profile):
        commands, self.commands = os.pipe()
        self.answers, answers = os.pipe()

        def connect():  # Chrome reads commands from file descriptor 3 and writes answers to 4
            for number, pipe in ((3, commands), (4, answers)):
                os.dup2(pipe, number)
                os.set_inheritable(number, True)  # `dup2` leaves a pipe that already has the number closed on exec

        sandbox = ["--no-sandbox"] if os.getuid() == 0 else []  # Chrome does not start for root with one
        self.process = subprocess.Popen(
            [BROWSER, *sandbox, "--headless=new", "--remote-debugging-pipe", "--no-first-run", "--no-default-browser-check",
             "--disable-background-networking", "--disable-component-update", f"--user-data-dir={profile}"],
            preexec_fn=connect, close_fds=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        os.close(commands)
        os.close(answers)
        self.number, self.received, self.session = 0, b"", None
        target = self.send("Target.createTarget", url="about:blank")["targetId"]
        self.session = self.send("Target.attachToTarget", targetId=target, flatten=True)["sessionId"]
        self.send("Emulation.setFocusEmulationEnabled", enabled=True)

    def send(self, method, **parameters):
        """Send one command and return its result, or fail after 20 seconds. Events that arrive before it are of no use here."""
        self.number += 1
        session = {"sessionId": self.session} if self.session else {}
        os.write(self.commands, json.dumps({"id": self.number, "method": method, "params": parameters, **session}).encode() + b"\0")
        deadline = time.monotonic() + 20
        while True:
            while b"\0" not in self.received:
                ready, _, _ = select.select([self.answers], [], [], max(0, deadline - time.monotonic()))
                if not ready:
                    self.process.kill()
                    raise RuntimeError(f"the browser did not answer {method}")
                chunk = os.read(self.answers, 1 << 20)
                if not chunk:
                    raise RuntimeError("the browser ended")
                self.received += chunk
            answer, _, self.received = self.received.partition(b"\0")
            answer = json.loads(answer)
            if answer.get("id") == self.number:
                if "error" in answer:
                    raise RuntimeError(f"{method}: {answer['error']}")
                return answer["result"]

    def run(self, script):
        """Run JavaScript in the page and return its value."""
        answer = self.send("Runtime.evaluate", expression=script, returnByValue=True)
        if "exceptionDetails" in answer:
            raise RuntimeError(answer["exceptionDetails"]["exception"]["description"])
        return answer["result"].get("value")

    def open(self, page, width, height):
        self.send("Emulation.setDeviceMetricsOverride", width=width, height=height, deviceScaleFactor=1, mobile=False)
        self.send("Page.navigate", url=page.as_uri())
        deadline = time.monotonic() + 10
        while not self.run(f"document.readyState === 'complete' && location.href === {json.dumps(page.as_uri())}"):
            if time.monotonic() > deadline:
                raise RuntimeError("the page did not load")
            time.sleep(0.02)

    def click(self, x, y):
        for kind in ("mousePressed", "mouseReleased"):
            self.send("Input.dispatchMouseEvent", type=kind, x=x, y=y, button="left", clickCount=1)

    def press(self, key, code, text=""):
        self.send("Input.dispatchKeyEvent", type="keyDown", key=key, code=key if key != " " else "Space", windowsVirtualKeyCode=code, text=text)
        self.send("Input.dispatchKeyEvent", type="keyUp", key=key, code=key if key != " " else "Space", windowsVirtualKeyCode=code)

    def close(self):
        self.process.kill()
        self.process.wait()
        os.close(self.commands)
        os.close(self.answers)


@unittest.skipUnless(BROWSER, "no Chrome or Chromium found; set CHROME to its path")
class GraphPageTests(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        profile = tempfile.mkdtemp()
        cls.addClassCleanup(shutil.rmtree, profile, ignore_errors=True)
        cls.browser = Browser(profile)
        cls.addClassCleanup(cls.browser.close)

    def open_graph(self, messages, tools=(), width=1280, height=800, **variables):
        """Graph a request with the script, open the page and return the data of the JSON file."""
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name).resolve()
        (root / "claude").write_text(CLAUDE, encoding="utf-8")
        (root / "claude").chmod(0o755)
        bash = {"name": "Bash", "description": "Runs a command.", "input_schema": {"type": "object"}}
        request = {"model": "m", "messages": messages, "system": "You are Claude Code.", "tools": [bash, *tools]}
        (root / "one.request.txt").write_text(json.dumps(request), encoding="utf-8")
        environment = {**os.environ, "PATH": f"{root}{os.pathsep}{os.environ['PATH']}", "TMPDIR": str(root), **variables}
        subprocess.run(
            [sys.executable, "-I", str(SCRIPT), "--no-open", "--from", str(root / "one.request.txt"), "--out", str(root / "out")],
            env=environment, check=True, capture_output=True, timeout=30,
        )
        self.browser.open(next((root / "out").glob("*.html")), width, height)
        return json.loads(next((root / "out").glob("*.json")).read_text(encoding="utf-8"))

    def open_sections(self):
        """Return the names of the sections that are open, sorted."""
        return self.browser.run("[...document.querySelectorAll('details[open] .name')].map((name) => name.textContent).sort()")

    def click_section(self, name):
        """Click the middle of the row of a section, where it is in the window now."""
        x, y = self.browser.run(f"""(() => {{
            const row = [...document.querySelectorAll("summary")].find((row) => row.querySelector(".name").textContent === {json.dumps(name)});
            row.scrollIntoView({{ block: "nearest" }});
            const box = row.getBoundingClientRect();
            return [box.x + box.width / 2, box.y + box.height / 2];
        }})()""")
        self.browser.click(x, y)

    def shown_items(self):
        """Return {section: [[name, kind, tokens, [every text as sent]]]} read from the rows of the page.

        An item with no text below its name has the whole text in place of the name.
        """
        return self.browser.run("""Object.fromEntries([...document.querySelectorAll("details")].map((fold) => [
            fold.querySelector(".name").textContent,
            [...fold.querySelectorAll("tbody")].map((item) => [
                ...[...item.rows[0].cells].map((cell) => cell.textContent),
                [...item.querySelectorAll("pre")].map((text) => text.textContent),
            ]),
        ]))""")

    def test_the_whole_request_card_is_the_last_thing_on_the_page(self):
        # Arrange
        messages = [{"role": "system", "content": SYSTEM_MESSAGE}]

        # Act
        self.open_graph(messages)

        # Assert
        self.assertEqual(self.browser.run("[...document.querySelectorAll('h1, h2')].map((heading) => heading.textContent)"), [
            "Tool descriptions sent to Anthropic", "Whole request",
        ])
        self.assertEqual(self.browser.run("document.querySelectorAll('.tile').length"), 4)
        self.assertTrue(self.browser.run("document.querySelector('main').lastElementChild.contains(document.querySelector('#sections'))"))
        self.assertEqual(self.browser.run("document.querySelector('#sections').nextElementSibling"), None)

    def test_a_click_opens_every_section_and_a_second_click_closes_it(self):
        # Arrange
        self.open_graph([{"role": "system", "content": SYSTEM_MESSAGE}])
        self.assertEqual(self.open_sections(), [])

        # Act
        for name in SECTIONS:
            self.click_section(name)
        opened = self.open_sections()
        for name in SECTIONS:
            self.click_section(name)

        # Assert
        self.assertEqual(opened, SECTIONS)
        self.assertEqual(self.open_sections(), [])

    def test_all_ten_sections_open_when_claude_cannot_list_the_plugins(self):
        # Arrange
        self.open_graph([{"role": "system", "content": SYSTEM_MESSAGE}], PLUGINS_EXIT="1")
        names = [
            "Agents", "Auto-memory", "CLAUDE.md", "Everything else", "Hook text", "MCP server instructions",
            "Skills", "System prompt", "Tool definitions", "Tool names, sent by name only",
        ]

        # Act
        for name in names:
            self.click_section(name)

        # Assert
        self.assertEqual(self.open_sections(), names)

    def test_tab_reaches_every_section_and_enter_or_space_opens_and_closes_it(self):
        for key, code, text in (("Enter", 13, "\r"), (" ", 32, " ")):
            with self.subTest(key=key):
                # Arrange
                self.open_graph([{"role": "system", "content": SYSTEM_MESSAGE}])

                # Act
                for _ in SECTIONS:
                    self.browser.press("Tab", 9)
                    self.browser.press(key, code, text)
                opened = self.open_sections()
                self.browser.press(key, code, text)

                # Assert
                self.assertEqual(opened, SECTIONS)
                self.assertEqual(self.open_sections(), [name for name in SECTIONS if name != "Everything else"])

    def test_an_open_section_shows_name_kind_tokens_and_the_text_that_was_sent(self):
        # Arrange
        messages = [{"role": "system", "content": SYSTEM_MESSAGE}]

        # Act
        self.open_graph(messages)

        # Assert
        shown = self.shown_items()
        frame = shown["Everything else"].pop(0)
        self.assertEqual(frame[:3], ["Request settings and JSON frame", "Request settings", "20 tokens"])
        self.assertEqual(shown, {
            "Tool definitions": [["Bash", "Built-in tool", "20 tokens", [
                "Runs a command.", '{\n  "name": "Bash",\n  "input_schema": {\n    "type": "object"\n  }\n}',
            ]]],
            "Tool names, sent by name only": [
                ["Opening text", "Opening text", "20 tokens", ["The following deferred tools are now available via ToolSearch. Load them first:\n"]],
                ["mcp__docs__read", "MCP tool, sent by name only", "7 tokens", ["mcp__docs__read: Reads\n\n"]],
                ["CronList\n", "Built-in tool, sent by name only", "3 tokens", []],
            ],
            "Hook text": [["SessionStart:startup hook success", "Hook", "13 tokens", ["SessionStart:startup hook success: Use the wiki.\n\n"]]],
            "Skills from plugins": [["demo:search", "Skill", "9 tokens", ["- demo:search: Searches the docs.\n"]]],
            "Agents from plugins": [["demo:reader", "Agent", "8 tokens", ["- demo:reader: Reads one page.\n"]]],
            "MCP server instructions": [["docs", "MCP server instructions", "7 tokens", ["## docs\nSearch first.\n\n"]]],
            "Skills outside plugins": [["run", "Skill", "6 tokens", ["- run: Launches the app."]]],
            "Agents outside plugins": [["Explore", "Agent", "6 tokens", ["- Explore: Searches.\n\n"]]],
            "System prompt": [["You are Claude Code.", "System prompt", "5 tokens", []]],
            "CLAUDE.md": [],
            "Auto-memory": [],
            "Everything else": [
                ["The following skills are available for use with the Skill tool:\n\n", "Text", "17 tokens", []],
                ["Available agent types for the Agent tool:\n", "Text", "11 tokens", []],
                ["# MCP Server Instructions\n\n", "Text", "7 tokens", []],
            ],
        })

    def test_a_section_without_items_says_so(self):
        # Arrange
        self.open_graph([{"role": "user", "content": "Hi"}])

        # Act
        self.click_section("Auto-memory")

        # Assert
        self.assertEqual(self.browser.run("document.querySelector('details[open] .detail').innerText"), "Nothing in this request.")

    def test_tags_and_difficult_characters_show_as_the_text_that_was_sent(self):
        # Arrange
        text = "</script><b>bold</b><img src=x onerror=\"document.title='run'\">\r\n\ttab  \r\n\r\n日本語 🧑‍💻 \x1b[0m\u2028\\ &amp; …\n\n "

        # Act
        self.open_graph([{"role": "user", "content": text}], [{"name": "Edit", "description": text, "input_schema": {"title": text}}])

        # Assert
        shown = self.shown_items()
        edit = next(item for item in shown["Tool definitions"] if item[0] == "Edit")
        message = next(item for item in shown["Everything else"] if item[1] == "Text")
        self.assertEqual(message[3], [text])
        self.assertEqual(edit[3][0], text)
        self.assertEqual(json.loads(edit[3][1])["input_schema"]["title"], text)
        self.assertEqual(self.browser.run("document.querySelectorAll('#sections b, #sections img').length"), 0)
        self.assertEqual(self.browser.run("document.title"), "Tool descriptions sent to Anthropic")

    def test_a_phone_shows_every_item_without_scrolling_sideways_or_cutting_text(self):
        # Arrange
        long_word = "mcp__plugin_" + "x" * 300
        nested = {"a": {"b": {"c": {"d": {"e": {"f": {"g": {"h": long_word}}}}}}}}
        self.open_graph(
            [{"role": "system", "content": SYSTEM_MESSAGE}, {"role": "user", "content": f"{long_word}\n{' ' * 200}{'	' * 40}end"}],
            [{"name": long_word, "description": "Finds.", "input_schema": nested}], width=375, height=800,
        )

        # Act
        for name in SECTIONS:
            self.click_section(name)

        # Assert: a scrollbar that takes up space, as on Linux, leaves less than 375
        self.assertEqual(self.open_sections(), SECTIONS)
        self.assertEqual(self.browser.run("innerWidth"), 375)
        self.assertEqual(self.browser.run("document.documentElement.scrollWidth - document.documentElement.clientWidth"), 0)
        self.assertEqual(self.browser.run("""[...document.querySelectorAll("#sections *")].filter((node) => {
            const style = getComputedStyle(node), box = node.getBoundingClientRect();
            const hidden = style.overflow !== "visible" || style.textOverflow !== "clip" || style.visibility !== "visible";
            return hidden || box.right > document.documentElement.clientWidth || box.left < 0;
        }).map((node) => node.outerHTML.slice(0, 200))"""), [])

    def test_a_text_of_one_line_keeps_its_spaces_on_the_screen(self):
        # Arrange
        self.open_graph([{"role": "user", "content": text} for text in ("a    b\tc", "    indented", "ends with  \t\r\n")])

        # Act
        self.click_section("Everything else")

        # Assert
        shown = self.browser.run("document.querySelector('details[open]').innerText")
        self.assertIn("a    b\tc", shown)
        self.assertIn("    indented", shown)
        self.assertIn("ends with  \t\r\n", [item[0] for item in self.shown_items()["Everything else"]])

    def test_one_click_in_the_middle_of_a_long_text_closes_its_section_and_keeps_its_row_in_view(self):
        # The row stays at the top of the window, unless the closed page is too short to scroll that far: 1280 by 800 shows all of it.
        for width, height, lowest in ((1280, 300, 0), (375, 300, 0), (1280, 800, 772)):
            with self.subTest(width=width, height=height):
                # Arrange
                long_text = "".join(f"Line {number} of a long description.\n" for number in range(1000))
                tools = [{"name": "Edit", "description": long_text, "input_schema": {}}]
                self.open_graph([{"role": "user", "content": "Hi"}], tools, width=width, height=height)
                self.click_section("Tool definitions")
                self.browser.run("scrollTo(0, 9000)")
                row = "document.querySelector('summary')"
                self.assertEqual(self.browser.run(f"[scrollY, {row}.querySelector('.name').textContent, {row}.getBoundingClientRect().top]"), [9000, "Tool definitions", 0])

                # Act
                self.browser.click(width / 2, 10)

                # Assert
                self.assertEqual(self.open_sections(), [])
                top = self.browser.run(f"{row}.getBoundingClientRect().top")
                self.assertGreaterEqual(top, 0)
                self.assertLessEqual(top, lowest)


if __name__ == "__main__":
    unittest.main()
