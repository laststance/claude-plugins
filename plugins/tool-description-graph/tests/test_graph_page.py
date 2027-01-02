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


def long_tool(name, word, lines=100):
    """Return a tool whose description is many lines of text: `word line 1`, `word line 2` and so on."""
    return {"name": name, "description": "\n".join(f"{word} line {number}" for number in range(1, lines + 1)), "input_schema": {}}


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
        self.wait_until(f"document.readyState === 'complete' && location.href === {json.dumps(page.as_uri())}")

    def wait_until(self, condition):
        """Wait until this JavaScript is true, or fail after 10 seconds."""
        deadline = time.monotonic() + 10
        while not self.run(condition):
            if time.monotonic() > deadline:
                raise RuntimeError(f"the page did not get there: {condition}")
            time.sleep(0.02)

    def click(self, x, y):
        for kind in ("mousePressed", "mouseReleased"):
            self.send("Input.dispatchMouseEvent", type=kind, x=x, y=y, button="left", clickCount=1)
        self.wait_for_drawing()

    def press(self, key, code, text="", modifiers=0):
        """Press one key. `modifiers` is 8 for Shift."""
        self.send("Input.dispatchKeyEvent", type="keyDown", key=key, code=key if key != " " else "Space", windowsVirtualKeyCode=code, text=text, modifiers=modifiers)
        self.send("Input.dispatchKeyEvent", type="keyUp", key=key, code=key if key != " " else "Space", windowsVirtualKeyCode=code, modifiers=modifiers)
        self.wait_for_drawing()

    def wait_for_drawing(self):
        """Wait until the browser has drawn the page once more. The page measures its rows when it is drawn."""
        self.send("Runtime.evaluate", expression="new Promise((done) => requestAnimationFrame(() => setTimeout(done)))", awaitPromise=True)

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
        self.click_middle(f"""[...document.querySelectorAll("summary")].find((row) => row.querySelector(".name").textContent === {json.dumps(name)})""")

    def click_link(self, name, place=0):
        """Click the link to an item of the open section. `place` tells links with the same name apart."""
        self.click_middle(f"""[...document.querySelectorAll("details[open] a")].filter((link) => link.firstChild.textContent === {json.dumps(name)})[{place}]""")

    def click_middle(self, node):
        """Scroll the node that this JavaScript returns into the window and click its middle."""
        x, y = self.browser.run(f"""(() => {{
            const node = {node};
            node.scrollIntoView({{ block: "nearest" }});
            const box = node.getBoundingClientRect();
            return [box.x + box.width / 2, box.y + box.height / 2];
        }})()""")
        self.browser.click(x, y)

    def shown_links(self):
        """Return what each link on the screen reads."""
        return self.browser.run("[...document.querySelectorAll('details[open] a')].filter((link) => link.offsetHeight).map((link) => link.innerText.replace('\\n', ' | '))")

    def text_at(self, *heights):
        """Return the text a person sees in the left column at each height of the window: of a row, or of one line of a long text."""
        return self.browser.run(f"""{json.dumps(heights)}.map((y) => {{
            const spot = document.caretRangeFromPoint(document.querySelector("details[open] table").getBoundingClientRect().x + 4, y);
            const line = spot.startContainer.data ?? spot.startContainer.textContent, start = line.lastIndexOf("\\n", spot.startOffset - 1) + 1;
            return line.slice(start).split("\\n")[0];
        }})""")

    def named_item(self):
        """Return the name and the tokens that the row of the open section shows in place of its bar, or None while the bar shows."""
        return self.browser.run("""(() => {
            const plot = document.querySelector("details[open] .plot");
            return plot.offsetHeight && plot.dataset.item !== undefined ? [plot.dataset.item, plot.dataset.tokens] : null;
        })()""")

    def scroll(self, pixels):
        """Scroll the page and wait until it is drawn."""
        self.browser.run(f"scrollBy(0, {pixels})")
        self.browser.wait_for_drawing()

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
        self.assertIn(f"{long_word} | 181 tokens", self.shown_links())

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

    def test_a_section_longer_than_the_window_opens_with_a_link_to_each_item_with_its_name_and_tokens(self):
        # Arrange
        self.open_graph([{"role": "user", "content": "Hi"}], [long_tool("Edit", "Replace"), long_tool("mcp__docs__read", "Read", lines=50)])

        # Act
        self.click_section("Tool definitions")

        # Assert
        self.assertEqual(self.shown_links(), ["Edit | 435 tokens", "mcp__docs__read | 188 tokens", "Bash | 20 tokens"])

    def test_a_section_shows_no_links_when_it_fits_the_window_or_has_one_item(self):
        # Arrange
        long_hook = "SessionStart:startup hook success: " + "Use the wiki.\n" * 200
        for height, section, links in (
            (800, "Tool definitions", []),
            (100, "Tool definitions", ["Bash | 20 tokens", "Edit | 16 tokens"]),
            (100, "Hook text", []),
        ):
            with self.subTest(height=height, section=section):
                self.open_graph([{"role": "system", "content": long_hook}], [long_tool("Edit", "Replace", lines=1)], height=height)

                # Act
                self.click_section(section)

                # Assert
                self.assertEqual(self.shown_links(), links)

    def test_a_click_on_a_link_brings_its_item_to_the_top_of_the_window_below_the_row_of_its_section(self):
        # In the last case the name of the section takes two lines. Each `seen` reads (height in the window, what stands there).
        names = "The following deferred tools are now available via ToolSearch. Load them first:\n" + "\n".join(f"Cron{number}" for number in range(100, 200))
        for width, section, name, seen in (
            (1280, "Tool definitions", "Grep", [(14, "Tool definitions"), (49, "Grep"), (76, "description"), (97, "Search line 1")]),
            (375, "Tool definitions", "Grep", [(16, "Tool definitions"), (54, "Grep")]),
            (320, "Tool names, sent by name only", "Cron150", [(37, "Tool names, sent by name only"), (80, "Cron150")]),
        ):
            with self.subTest(width=width):
                # Arrange
                self.open_graph([{"role": "system", "content": names}], [long_tool("Edit", "Replace"), long_tool("Grep", "Search", lines=99)], width=width)
                self.click_section(section)

                # Act
                self.click_link(name)

                # Assert
                self.assertEqual(self.text_at(*[height for height, _ in seen]), [text for _, text in seen])
                gap = self.browser.run(f"""[...document.querySelectorAll("details[open] tbody")].find((item) => item.rows[0].cells[0].innerText.trim() === {json.dumps(name)})
                    .getBoundingClientRect().top - document.querySelector("details[open] summary").getBoundingClientRect().bottom""")
                self.assertAlmostEqual(gap, 0, delta=1)

    def test_two_items_with_the_same_name_have_a_link_each(self):
        for place, first_line in ((0, "First line 1"), (1, "Second line 1")):
            with self.subTest(place=place):
                # Arrange
                self.open_graph([{"role": "user", "content": "Hi"}], [long_tool("Edit", "First"), long_tool("Edit", "Second", lines=90)])
                self.click_section("Tool definitions")

                # Act
                self.click_link("Edit", place)

                # Assert
                self.assertEqual(self.text_at(49, 109), ["Edit", first_line])

    def test_tab_reaches_the_links_and_enter_goes_to_the_item(self):
        # Arrange
        self.open_graph([{"role": "user", "content": "Hi"}], [long_tool("Edit", "Replace"), long_tool("Grep", "Search", lines=99)])

        # Act
        for key, code, text in (("Tab", 9, ""), ("Enter", 13, "\r"), ("Tab", 9, ""), ("Tab", 9, ""), ("Enter", 13, "\r")):
            self.browser.press(key, code, text)

        # Assert
        self.assertEqual(self.text_at(14, 49, 109), ["Tool definitions", "Grep", "Search line 1"])

    def test_the_address_of_a_link_opens_its_section_at_the_item(self):
        names = "The following deferred tools are now available via ToolSearch. Load them first:\n" + "\n".join(f"Cron{number}" for number in range(100, 200))
        for width in (1280, 641, 375, 320, 260):  # the name of the section takes one, two or three lines
            with self.subTest(width=width):
                # Arrange
                self.open_graph([{"role": "system", "content": names}], width=width)
                address = self.browser.run("location.href + '#' + [...document.querySelectorAll('tbody')].find((item) => item.rows[0].cells[0].textContent.trim() === 'Cron150').id")

                # Act
                self.browser.send("Page.navigate", url="about:blank")
                self.browser.send("Page.navigate", url=address)
                self.browser.wait_until("document.readyState === 'complete' && document.querySelector('details[open]') && scrollY > 0")
                self.browser.wait_for_drawing()

                # Assert
                self.assertEqual(self.open_sections(), ["Tool names, sent by name only"])
                gap = self.browser.run("document.querySelector(':target').getBoundingClientRect().top - document.querySelector('details[open] summary').getBoundingClientRect().bottom")
                self.assertAlmostEqual(gap, 0, delta=1)

    def test_text_the_browser_finds_in_a_closed_section_opens_it_with_its_links(self):
        # Arrange: an address with a text to look for goes the way of the browser's own search, which no test can start
        self.open_graph([{"role": "user", "content": "Hi"}], [long_tool("Edit", "Replace"), long_tool("Grep", "Search")])
        address = self.browser.run("location.href")

        # Act
        self.browser.send("Page.navigate", url="about:blank")
        self.browser.send("Page.navigate", url=f"{address}#:~:text=Search%20line%2077")
        self.browser.wait_until("document.querySelector('details[open]') && scrollY > 0")
        self.browser.wait_for_drawing()

        # Assert: the hit stands in the middle of the window
        self.assertEqual(self.open_sections(), ["Tool definitions"])
        self.assertEqual(self.shown_links(), ["Edit | 435 tokens", "Grep | 410 tokens", "Bash | 20 tokens"])
        self.assertEqual(self.text_at(400), ["Search line 77"])

    def test_the_row_of_a_section_names_the_item_whose_text_is_read(self):
        for width in (1280, 641):
            with self.subTest(width=width):
                # Arrange
                self.open_graph([{"role": "user", "content": "Hi"}], [long_tool("Edit", "Replace"), long_tool("mcp__docs__read", "Read", lines=90)], width=width)
                self.click_section("Tool definitions")
                self.click_link("Edit")
                at_its_own_row = self.named_item()

                # Act
                self.scroll(1040)
                in_the_first = self.named_item()
                self.scroll(2080)
                in_the_second = self.named_item()
                self.browser.run("scrollTo(0, 0)")
                self.browser.wait_for_drawing()

                # Assert
                self.assertEqual(at_its_own_row, None)
                self.assertEqual(in_the_first, ["Edit", "435 tokens"])
                self.assertEqual(in_the_second, ["mcp__docs__read", "328 tokens"])
                self.assertEqual(self.named_item(), None)

    def test_the_row_of_a_section_has_room_for_the_name_of_an_mcp_tool_in_a_window_of_660_px(self):
        # Arrange
        name = "mcp__plugin_notes_notes__search"
        self.open_graph([{"role": "user", "content": "Hi"}], [long_tool(name, "Search")], width=660)
        self.click_section("Tool definitions")
        self.click_link(name)

        # Act
        self.scroll(1040)

        # Assert
        self.assertEqual(self.named_item(), [name, "417 tokens"])
        room, needed = self.browser.run("""(() => {
            const widthOf = (cell) => { const text = document.createRange(); text.selectNodeContents(cell); return text.getBoundingClientRect().width; };
            const plot = document.querySelector("details[open] .plot"), [name, , tokens] = document.querySelector("details[open] tbody").rows[0].cells;
            return [plot.clientWidth - parseFloat(getComputedStyle(plot).paddingLeft), widthOf(name) + parseFloat(getComputedStyle(plot).columnGap) + widthOf(tokens)];
        })()""")
        self.assertGreaterEqual(room, needed)

    def test_a_section_that_was_closed_in_the_middle_of_a_text_opens_without_the_name_of_that_item(self):
        # Arrange
        self.open_graph([{"role": "user", "content": "Hi"}], [long_tool("Edit", "Replace"), long_tool("Grep", "Search", lines=99)], height=300)
        self.click_section("Tool definitions")
        self.click_link("Grep")
        self.scroll(1040)
        self.assertEqual(self.named_item(), ["Grep", "406 tokens"])

        # Act
        self.click_section("Tool definitions")
        self.click_section("Tool definitions")

        # Assert
        first_item_top = self.browser.run("document.querySelector('details[open] tbody').getBoundingClientRect().top")
        self.assertGreater(first_item_top, 28)
        self.assertEqual(self.named_item(), None)

    def test_only_the_open_section_that_is_read_names_an_item(self):
        # Arrange
        self.open_graph([{"role": "user", "content": "Hi\n" * 200}], [long_tool("Edit", "Replace")])
        self.click_section("Tool definitions")
        self.click_section("Everything else")

        # Act
        self.click_link("Edit")
        self.scroll(1040)

        # Assert
        self.assertEqual(self.browser.run("[...document.querySelectorAll('.plot')].filter((plot) => plot.dataset.item !== undefined).length"), 1)
        self.assertEqual(self.named_item(), ["Edit", "435 tokens"])

    def test_a_long_name_in_the_row_of_a_section_takes_one_line(self):
        # Arrange
        long_name = "mcp__docs__" + "x" * 300
        self.open_graph([{"role": "user", "content": "Hi"}], [long_tool(long_name, "Long")], width=660)
        self.click_section("Tool definitions")
        self.click_link(long_name)

        # Act
        self.scroll(1000)

        # Assert
        self.assertEqual(self.named_item(), [long_name, "437 tokens"])
        self.assertEqual(self.browser.run("document.querySelector('details[open] summary').offsetHeight"), 28)
        self.assertEqual(self.browser.run("document.documentElement.scrollWidth - document.documentElement.clientWidth"), 0)

    def test_page_down_in_a_long_text_skips_no_line(self):
        for width in (1280, 641):
            with self.subTest(width=width):
                # Arrange
                name = "mcp__plugin_issue_tracker__create_many_issues"
                self.open_graph([{"role": "user", "content": "Hi"}], [long_tool(name, "Create", lines=300)], width=width)
                self.click_section("Tool definitions")
                self.click_link(name)
                self.scroll(600)
                last_line = int(self.text_at(789)[0].removeprefix("Create line "))

                # Act
                before = self.browser.run("scrollY")
                self.browser.press("PageDown", 34)
                self.browser.wait_until(f"scrollY - {before} >= 700")

                # Assert: 11 px below the row of the section stands a line that was there before, or the next one
                self.assertLessEqual(int(self.text_at(39)[0].removeprefix("Create line ")), last_line + 1)

    def test_text_found_in_the_row_of_an_item_above_is_on_the_screen(self):
        # Arrange
        self.open_graph([{"role": "user", "content": "Hi"}], [long_tool("Edit", "Replace"), long_tool("Grep", "Search", lines=99)])
        self.click_section("Tool definitions")
        self.click_link("Grep")
        self.scroll(1040)

        # Act: backwards from the middle of the text of Grep to the row of Edit
        found = self.browser.run("""(() => {
            getSelection().collapse(document.querySelectorAll("details[open] tbody")[1].querySelector("pre").firstChild, 1000);
            return [find("Built-in tool", false, true), find("Built-in tool", false, true)];
        })()""")
        self.browser.wait_for_drawing()

        # Assert
        self.assertEqual(found, [True, True])
        self.assertEqual(self.browser.run("""(() => {
            const box = getSelection().getRangeAt(0).getBoundingClientRect();
            return document.elementFromPoint(box.left + 3, box.top + 5).closest("tbody")?.rows[0].innerText.split("\\t");
        })()"""), ["Edit", "Built-in tool", "435 tokens"])

    def test_the_links_follow_the_height_of_the_window(self):
        # Arrange
        self.open_graph([{"role": "user", "content": "Hi"}], [long_tool("Edit", "Replace", lines=20)], height=1200)
        self.click_section("Tool definitions")
        links = []

        # Act: the last change comes while the section is closed
        for height, is_closed in ((1200, False), (400, False), (1200, False), (400, True)):
            if is_closed:
                self.click_section("Tool definitions")
            self.browser.send("Emulation.setDeviceMetricsOverride", width=1280, height=height, deviceScaleFactor=1, mobile=False)
            self.browser.wait_for_drawing()
            if is_closed:
                self.click_section("Tool definitions")
            links.append(len(self.shown_links()))

        # Assert
        self.assertEqual(links, [0, 2, 0, 2])

    def test_the_row_of_a_section_names_the_right_item_after_the_window_changed_its_width(self):
        # Arrange: a browser that does not keep the place of the text, as Safari before version 27
        wide = {"name": "Edit", "description": "Replaces one text with another. " * 200, "input_schema": {}}
        self.open_graph([{"role": "user", "content": "Hi"}], [wide, long_tool("Grep", "Search")])
        self.browser.run("document.documentElement.style.overflowAnchor = 'none'")
        self.click_section("Tool definitions")
        self.click_link("Grep")
        self.scroll(100)
        self.assertEqual(self.named_item(), ["Grep", "410 tokens"])

        # Act: the text of Edit takes more lines now, and nothing scrolls
        self.browser.send("Emulation.setDeviceMetricsOverride", width=660, height=800, deviceScaleFactor=1, mobile=False)
        self.browser.wait_for_drawing()

        # Assert
        self.assertIn("Replaces one text", self.text_at(400)[0])
        self.assertEqual(self.named_item(), ["Edit", "1,613 tokens"])

    def test_a_link_with_the_focus_is_never_behind_the_row_of_its_section(self):
        # Arrange: links that fill more than the window, and the last one has the focus
        names = "The following deferred tools are now available via ToolSearch. Load them first:\n" + "\n".join(f"Cron{number}" for number in range(100, 500))
        self.open_graph([{"role": "system", "content": names}], height=300)
        self.click_section("Tool names, sent by name only")
        self.browser.run("[...document.querySelectorAll('details[open] a')].at(-1).focus()")
        covered = []

        # Act
        for _ in range(200):
            self.browser.press("Tab", 9, modifiers=8)
            covered += self.browser.run("""(() => {
                const box = document.activeElement.getBoundingClientRect();
                return document.elementFromPoint(box.left + 3, box.top + box.height / 2).closest("summary") ? [document.activeElement.innerText] : [];
            })()""")

        # Assert
        self.assertEqual(covered, [])

    def test_a_name_is_one_line_in_its_link_and_as_it_was_sent_in_the_table(self):
        # Arrange
        self.open_graph([{"role": "user", "content": "a    b\tc"}], height=100)

        # Act
        self.click_section("Everything else")

        # Assert
        self.assertEqual(self.shown_links(), ["Request settings and JSON frame | 20 tokens", "a b c | 2 tokens"])
        self.assertEqual(self.browser.run("[...document.querySelectorAll('details[open] tbody th')].map((name) => name.innerText)"), ["Request settings and JSON frame", "a    b\tc"])

    def test_a_name_never_becomes_html_or_an_id_of_the_page(self):
        # Arrange: `sections` is the id of the box around all sections
        tag = "<b>bold</b><img src=x onerror=\"document.title='run'\">"
        self.open_graph([{"role": "user", "content": "Hi"}], [long_tool(tag, "Tag"), long_tool("sections", "Search", lines=99)])
        self.click_section("Tool definitions")

        # Act
        self.click_link("sections")

        # Assert
        self.assertEqual(self.text_at(49, 109), ["sections", "Search line 1"])
        self.assertEqual(self.shown_links(), ["sections | 407 tokens", f"{tag} | 348 tokens", "Bash | 20 tokens"])
        self.assertEqual(self.browser.run("document.querySelectorAll('#sections b, #sections img').length"), 0)
        self.assertEqual(self.browser.run("document.title"), "Tool descriptions sent to Anthropic")
        self.assertEqual(self.browser.run("document.querySelectorAll('#sections').length"), 1)


if __name__ == "__main__":
    unittest.main()
