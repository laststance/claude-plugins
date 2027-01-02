#!/usr/bin/env python3
"""Graph the tool descriptions Claude Code sends to Anthropic.

Runs one interactive Claude Code turn through agent-proxy, cuts the logged
request into items, groups them by section and by plugin, and writes an HTML
graph plus a JSON file. Every byte of the request is in one item.
SKILL.md of tool-description-graph runs it. Standard library only.
"""

import argparse
import codecs
import contextlib
import datetime
import fcntl
import itertools
import json
import os
import pty
import re
import select
import shutil
import signal
import socket
import stat
import struct
import subprocess
import sys
import tempfile
import termios
import time
import typing
import urllib.parse
import uuid
from pathlib import Path

CONFIG_DIR = Path(os.environ.get("CLAUDE_CONFIG_DIR") or "~/.claude").expanduser()
DEFAULT_PROXY = CONFIG_DIR / "tools/agent-proxy/proxy.mjs"
PROXY_SOURCE = "https://gist.github.com/mattpocock/5b3d76ea21f5f698aefded47a9cea3b1"
DEFAULT_OUT = CONFIG_DIR / "tool-description-graph"
TEMPLATE = Path(__file__).resolve().parent.parent / "templates/graph.html"
PROMPT = "Reply with exactly: ok"
FOLDER_PREFIX = "tool-description-graph-"
# A capture's temporary folder: the prefix and the eight characters `tempfile.mkdtemp` adds.
CAPTURE_FOLDER = re.compile(rf"{re.escape(FOLDER_PREFIX)}[a-z0-9_]{{8}}")
# Held locked in that folder for as long as its capture runs; the system lets go of it however the capture ends.
LOCK_NAME = "lock"
# What the lock file says, so a folder of someone's own that holds some `lock` is never taken for a capture's.
LOCK_TEXT = "The folder of a tool-description-graph capture. The next run deletes it once the capture has ended.\n"
# 0.3.0 and older left no lock. No capture runs this long, so an older folder of theirs is a leftover.
UNLOCKED_LEFTOVER_SECONDS = 24 * 60 * 60
# Managed settings on macOS and on Linux.
MANAGED_SETTINGS = (
    Path("/Library/Application Support/ClaudeCode/managed-settings.json"),
    Path("/etc/claude-code/managed-settings.json"),
)
# Approvals Claude Code can ask for at startup, as they read on screen without spaces.
STARTUP_APPROVALS = re.compile(
    r"newmcpservers?foundinthisproject|allowexternalclaude\.mdfileimports|detectedacustomapikey", re.I
)
# The mark on the selected option of a menu, read without spaces. The prompt box has the same mark before its text.
MENU_MARK = re.compile(rf"❯(?!{re.escape(PROMPT.replace(' ', ''))})")
# Variables a running Claude Code session hands to its child processes. A capture
# that kept them would describe a child session, not the one the user opens.
SESSION_VARIABLES = {
    "AI_AGENT", "CLAUDECODE", "CLAUDE_PID", "CLAUDE_EFFORT", "CLAUDE_CODE_ENTRYPOINT",
    "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_CHILD_SESSION", "CLAUDE_CODE_SESSION_ATTENDED",
    "CLAUDE_CODE_MESSAGING_SOCKET", "CLAUDE_CODE_MESSAGING_TOKEN", "CLAUDE_CODE_EXECPATH",
    "CLAUDE_CODE_CHILD_NOTES_DIR", "CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS",
}
NAME_ONLY = "Tool names, sent by name only"
REST = "Everything else"
REMINDER = "<system-reminder>"
# Stands before a decimal number of the request until `to_json` writes it. Random, so no text holds it by chance.
DECIMAL = uuid.uuid4().hex
# How each text that Claude Code writes into the messages opens, by kind. One ends where the next one starts.
TEXT_OPENINGS = {
    "CLAUDE.md": r"Codebase and user instructions are shown below\.",
    "Auto-memory": r"Auto-memory is shown below\.",
    "Hook text": r"\w+(?::\S+)? hook (?:success|additional context|blocking error from command): ",
    NAME_ONLY: r"The following deferred tools are now available via ToolSearch\.",
    "agent": r"Available agent types for the Agent tool:$",
    "mcp server instructions": r"# MCP Server Instructions$",
    "skill": r"The following skills are available for use with the Skill tool:$",
    "other": (
        r"# Environment\nYou have been invoked|The following MCP servers are configured but"
        r"|While bypass permissions mode is active:$|Today's date is \d{4}-\d\d-\d\d\.\s*\Z"
    ),
}
TEXT_START = re.compile(rf"^(?:<system-reminder>\n)?(?:{'|'.join(f'({opening})' for opening in TEXT_OPENINGS.values())})", re.M)
# Kinds that have a reminder of their own, so a list inside one is a quote.
ALONE_IN_REMINDER = ("CLAUDE.md", "Auto-memory", "Hook text")
# A line in the list of tools sent by name only: `name`, or `name: what it is for`.
TOOL_NAME = re.compile(r"^\s*([\w-]+)\s*(?::|$)", re.M | re.A)
# How each file opens in the texts of CLAUDE.md and auto-memory: `Contents of <path> (<whose it is>):`.
FILE_LINE = re.compile(r"^Contents of (.+?)(?: \([^()\n]*\))?:$", re.M)
HEADING = re.compile(r"^# .+", re.M)
# What Claude Code writes around the skills of MCP servers, which follow the others in the same list.
MCP_SKILLS_START = "The skills below are served by MCP servers."
MCP_SKILLS_END = "End of the skills that MCP servers serve."
AROUND_MCP_SKILLS = re.compile(rf"^(?:{re.escape(MCP_SKILLS_START)}|{re.escape(MCP_SKILLS_END)})", re.M)
# An agent or a skill: `- name:`, `- name (alias):` or `- name`. A plugin's own reads `plugin:name`.
LIST_ENTRY = re.compile(r"^- ([\w./-]+(?::[\w./-]+)*)(?: \([^)\n]*\))?(?::(?=\s|$)|$)", re.M)
# The server instructions Claude Code writes for the tools a plugin registers itself: the server, then the plugin.
REGISTERED = re.compile(r"^## (.+)\nTools registered by the (.+) plugin through \$\.tool\.register\.", re.M)


def fail(message):
    """Stop with one line the agent can act on. Every step that cannot go on calls it."""
    sys.exit(f"tool-description-graph: {message}")


def to_json(value, indent=None):
    """Return `value` as JSON: compact, the form Claude Code sends, or with an indent to read.

    Python alone spells the number `0.00001` as `1e-05` and stops at half an
    emoji, which is left where a text was cut. Every size and both saved files
    come from here, so they say what was sent.
    """
    text = json.dumps(value, ensure_ascii=False, indent=indent, separators=None if indent else (",", ":"))
    text = re.sub(rf'"{DECIMAL}([^"]*)"', r"\1", text)
    return re.sub("[\ud800-\udfff]", lambda half: f"\\u{ord(half[0]):04x}", text)


def byte_size(value):
    """Return the bytes `value` takes in the request."""
    return len(to_json(value).encode())


def text_size(text):
    """Return the bytes `text` takes in the request without the quotes around it, so the sizes of its pieces add up."""
    return byte_size(text) - 2


def source_of(tool_name):
    """Return the MCP server a tool comes from, or `built-in`. `summarize` and `request_items` call it."""
    parts = tool_name.split("__")
    return parts[1] if parts[0] == "mcp" and len(parts) > 2 else "built-in"


class Piece(typing.NamedTuple):
    """A part of one text of the request, and where it stood.

    Every text is cut by position and never trimmed, so its pieces joined in
    order are the text again. `request_texts` and `cut_text` make them.
    """

    path: str  # the text it was cut from, such as `messages[1].content[0]`
    position: int  # of its first character in that text
    text: str

    def split(self, *positions):
        """Return the piece before the first of `positions` and the one that starts at each of them. Any can be empty."""
        edges = (0, *positions, len(self.text))
        return [Piece(self.path, self.position + start, self.text[start:end]) for start, end in zip(edges, edges[1:])]

    def split_behind(self, end):
        """Return the piece up to `end` with the white space that follows, and the rest."""
        return self.split(len(self.text) - len(self.text[end:].lstrip()))


def is_text(block):
    """Tell whether a block of the system prompt or of a message is a text. Any other block is one item as a whole."""
    return isinstance(block, dict) and block.get("type") == "text" and isinstance(block.get("text"), str)


def request_blocks(request):
    """Yield (path, role, block) for every block of `system`, with the role `system prompt`, and of the messages.

    A plain string counts as one text block. `request_texts` and `request_items` call it.
    """
    contents = [("system", "system prompt", request.get("system"))]
    for number, message in enumerate(request.get("messages", [])):
        contents.append((f"messages[{number}].content", message.get("role"), message.get("content")))
    for path, role, content in contents:
        if isinstance(content, str):
            yield path, role, {"type": "text", "text": content}
        elif isinstance(content, list):
            for number, block in enumerate(content):
                yield f"{path}[{number}]", role, block


def request_texts(request):
    """Return [(kind, piece)] for all text of `system` and the messages, cut where a text of Claude Code starts.

    The kinds are those of `TEXT_OPENINGS`, and `system prompt`. What Claude Code
    did not write is `other`: a user can quote a list, in a message or in
    CLAUDE.md, and the quote must not count as the list. A person who types a
    whole reminder that opens like one of these texts still passes, and so does
    the opening line of a list inside a hook's text, because the request looks
    the same. `main` calls it.
    """
    texts = []
    kinds = list(TEXT_OPENINGS)  # in the order of the groups of `TEXT_START`
    for path, role, block in request_blocks(request):
        if not is_text(block):
            continue
        whole = Piece(path, 0, block["text"])
        if role == "system prompt":
            texts.append((role, whole))
            continue
        starts = list(TEXT_START.finditer(whole.text))
        # Newer versions send the lists in a system message, older ones each in a reminder.
        if role != "system":
            if not starts or starts[0].start() > 0 or not whole.text.startswith(REMINDER):
                starts = []
            elif kinds[starts[0].lastindex - 1] in ALONE_IN_REMINDER:
                starts = starts[:1]
        before, *pieces = whole.split(*(start.start() for start in starts))
        texts.append(("other", before))
        for start, piece in zip(starts, pieces):
            kind = kinds[start.lastindex - 1]
            if kind == NAME_ONLY:
                # The names end at a blank line. What follows can open in a way this script does not know.
                piece, rest = piece.split_behind(re.search(r"\n\n|\n</|\Z", piece.text).start())
                texts += [(kind, piece), ("other", rest)]
            else:
                texts.append((kind, piece))
    return [(kind, piece) for kind, piece in texts if piece.text]


def tool_name_lines(text):
    """Return a match for each name in one list of tools sent by name only. The names start below its opening line."""
    return list(TOOL_NAME.finditer(text, text.find("\n") + 1 or len(text)))


def deferred_names(texts):
    """Return the tools sent by name only, each once.

    Tool search keeps these out of the `tools` array, so without this list it
    would look as if their MCP servers were missing. A later message lists the
    tools of a server that connected late, so every list counts.
    """
    names = [line[1] for kind, piece in texts if kind == NAME_ONLY for line in tool_name_lines(piece.text)]
    return list(dict.fromkeys(names))


def summarize(request, texts, input_tokens, captured_at):
    """Return the first part of the data that the graph and the JSON file share: the sizes, the tools, the deferred names.

    @param texts - What `request_texts` returned for the same request.
    @param input_tokens - Billed input tokens of the whole request, or None when the reply had no usage.
    """
    request_bytes = byte_size(request)
    # The request's own bytes-per-token ratio beats a fixed one; 4 is the usual rule of thumb.
    bytes_per_token = request_bytes / input_tokens if input_tokens else 4
    tools = []
    for tool in request["tools"]:
        description = tool.get("description", "")
        size = byte_size(tool)
        description_bytes = byte_size(description)
        tools.append({
            "name": tool["name"],
            "source": source_of(tool["name"]),
            "bytes": size,
            "descriptionBytes": description_bytes,
            "parametersBytes": size - description_bytes,
            "tokens": round(size / bytes_per_token),
            "description": description,
            "input_schema": tool.get("input_schema", {}),
        })
    tools.sort(key=lambda tool: -tool["bytes"])
    # Claude Code also lists always-loaded MCP tools as deferred; those are already in `tools`.
    in_full = {tool["name"] for tool in tools}
    return {
        "capturedAt": captured_at,
        "model": request.get("model"),
        "inputTokens": input_tokens,
        "requestBytes": request_bytes,
        "bytesPerToken": bytes_per_token,
        "tools": tools,
        "deferred": [name for name in deferred_names(texts) if name not in in_full],
    }


def installed_plugins():
    """Return {name: {"version", "enabled"}} from `claude plugin list`, or None when it cannot run.

    A request shows a plugin only as a name prefix, which a user's own skill can
    carry too, so the names come from Claude Code. `main` calls it once it holds
    a request.
    """
    env = {key: value for key, value in os.environ.items() if key not in SESSION_VARIABLES}
    try:
        listing = subprocess.run(
            ["claude", "plugin", "list", "--json"], env=env, stdin=subprocess.DEVNULL,
            capture_output=True, encoding="utf-8", timeout=30, check=True,
        ).stdout
        plugins = {}
        for entry in json.loads(listing):
            name, _, marketplace = entry["id"].partition("@")
            if marketplace == "builtin":  # Claude Code's own
                continue
            # A plugin has one entry per scope; an enabled one holds the version in use.
            if name not in plugins or entry["enabled"]:
                plugins[name] = {"version": entry.get("version"), "enabled": entry["enabled"]}
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError) as error:
        print(f"tool-description-graph: skills and agents are one section each, because `claude plugin list` failed: {error}", file=sys.stderr)
        return None
    return plugins


def as_in_tool_names(name):
    """Return a server or plugin name the way Claude Code writes it inside a tool name.

    Links a `## <server>` heading and a listed plugin to `mcp__<server>__<tool>`.
    """
    return re.sub(r"[^A-Za-z0-9_-]", "_", name)


def registered_servers(texts):
    """Return {MCP server: plugin} for the plugins that register tools with `$.tool.register`.

    Claude Code names such a tool `mcp__<plugin>__<tool>`. A user's own server can
    have that name too, so only the instructions Claude Code writes for the server
    tell that it belongs to the plugin. `request_items` calls it.
    """
    return {
        as_in_tool_names(server): plugin
        for kind, piece in texts if kind == "mcp server instructions" for server, plugin in REGISTERED.findall(piece.text)
    }


def plugin_of_server(source, installed, registered):
    """Return the plugin that runs the MCP server `source`, or None when no plugin does.

    A plugin's server reads `plugin_<plugin>_<server>`. `request_items` calls it
    for every MCP tool and every block of server instructions.

    @param registered - What `registered_servers` returned.
    """
    if source in registered:
        return registered[source]
    if not source.startswith("plugin_"):
        return None
    listed = [name for name in installed if source.startswith(f"plugin_{as_in_tool_names(name)}_")]
    # A plugin can be missing from the list; its name then ends at the next `_`.
    return max(listed, key=len) if listed else source.split("_")[1]


def cut_list(piece, kind):
    """Yield (name, piece) for each entry in one list of agents or skills, and (None, piece) for the text around them.

    An entry runs to the next one, blank lines included, because an agent's
    description keeps them. `cut_text` calls it.
    """
    lists = piece.split(*(line.start() for line in AROUND_MCP_SKILLS.finditer(piece.text))) if kind == "skill" else [piece]
    for part in lists:
        # No skill follows that line, whatever the text behind it looks like.
        starts = [] if part.text.startswith(MCP_SKILLS_END) else list(LIST_ENTRY.finditer(part.text))
        if kind == "agent" and "(Tools: " in part.text:
            # Claude Code closes each agent with its tools. A line before that is part of a description, also when it looks like an entry.
            closed = {closing.end() for closing in re.finditer(r"\(Tools: [^\n]*\)\s+", part.text)}
            starts = [start for start in starts if start is starts[0] or start.start() in closed]
        heading, *entries = part.split(*(start.start() for start in starts))
        yield None, heading
        for start, entry in zip(starts, entries):
            end = len(entry.text)
            # Other text follows the last entry, such as `When you launch multiple agents`.
            if part is lists[-1] and start is starts[-1]:
                # An agent closes with its tools, after any blank line of its own.
                closing = re.search(r"\(Tools: [^\n]*\)(?=\n\n|\n</|\s*\Z)", entry.text) if kind == "agent" else None
                end = closing.end() if closing else re.search(r"\n\n|\n</|\Z", entry.text).start()
            entry, rest = entry.split_behind(end)
            yield start[1], entry
            yield None, rest


def cut_servers(piece, sources):
    """Yield (server name, piece) for each block in one list of MCP server instructions, and (None, piece) for the text around them.

    A server's text can hold `## ` headings of its own, so a block ends only at a
    heading that names a server. `cut_text` calls it.

    @param sources - Servers that sent or registered tools, as written in the tool names.
    """
    headings = [
        heading for heading in re.finditer(r"^## (.+)$", piece.text, re.M)
        if as_in_tool_names(heading[1]) in sources or heading[1].startswith("plugin:")
    ]
    opening, *blocks = piece.split(*(heading.start() for heading in headings))
    yield None, opening
    for heading, block in zip(headings, blocks):
        # An older version closes its reminder right after the last server.
        block, rest = block.split_behind(re.search(r"\n</system-reminder>|\Z", block.text).start())
        yield heading[1], block
        yield None, rest


def first_line(text):
    """Return the first line of `text` that says something, at most 80 characters. It names an item that has no name."""
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    line = next((line for line in lines if line != REMINDER), lines[0] if lines else "White space")
    return line if len(line) <= 80 else f"{line[:79]}…"


def cut_text(kind, piece, sources):
    """Yield (section, kind of item, name, piece) for each item in one text. `request_items` calls it.

    @param kind - As in `request_texts`.
    @param sources - As in `cut_servers`.
    """
    text = piece.text
    if kind == "system prompt":
        for part in piece.split(*(heading.start() for heading in HEADING.finditer(text))):
            yield "System prompt", kind, first_line(part.text), part
    elif kind in ("CLAUDE.md", "Auto-memory"):
        files = list(FILE_LINE.finditer(text))
        opening, *parts = piece.split(*(file.start() for file in files))
        yield (kind, "opening text", "Opening text", opening) if files else (kind, "text", kind, opening)
        for file, part in zip(files, parts):
            yield kind, "file", file[1], part
    elif kind == "Hook text":
        yield kind, "hook", text.removeprefix(f"{REMINDER}\n").partition(": ")[0], piece
    elif kind == NAME_ONLY:
        lines = tool_name_lines(text)
        opening, *parts = piece.split(*(line.start(1) for line in lines))
        yield kind, "opening text", "Opening text", opening
        for line, part in zip(lines, parts):
            yield kind, "built-in tool name" if source_of(line[1]) == "built-in" else "mcp tool name", line[1], part
    elif kind in ("mcp server instructions", "skill", "agent"):
        section = {"skill": "Skills", "agent": "Agents"}.get(kind, "MCP server instructions")
        for name, part in cut_servers(piece, sources) if kind == "mcp server instructions" else cut_list(piece, kind):
            yield (section, kind, name, part) if name else (REST, "text", first_line(part.text), part)
    else:
        yield REST, "text", first_line(text), piece


def without_items(request, text, item):
    """Return `request` with `text` for every text, and `item` for every tool and every block that is no text.

    What is left is the frame: the settings, the keys, the brackets and commas.
    `request_items` calls it once to measure the frame and once to show it.
    """
    def emptied(content):
        if isinstance(content, str):
            return content and text
        if isinstance(content, list):
            return [{**block, "text": block["text"] and text} if is_text(block) else item for block in content]
        return content

    frame = {**request, "tools": [item for _ in request["tools"]]}
    if "system" in request:
        frame["system"] = emptied(request["system"])
    if "messages" in request:
        frame["messages"] = [
            {**message, "content": emptied(message["content"])} if "content" in message else message for message in request["messages"]
        ]
    return frame


def request_items(request, texts, data, installed):
    """Cut the whole request into items. `main` calls it for `plugin_sizes` and `section_sizes`.

    Each is {"section", "kind", "name", "bytes", "plugin"}, where no plugin is
    None, with what was sent: `text` character for character and `at` where it
    stood, or `json` for what is no text, or both for a tool. A hook's text names
    no plugin.

    @param texts - What `request_texts` returned for the same request.
    @param data - What `summarize` returned for the same request.
    @param installed - What `installed_plugins` returned.
    """
    items = []
    registered = registered_servers(texts)
    listed = installed or {}
    pieces = {}  # of each text, by its path
    for kind, piece in texts:
        pieces.setdefault(piece.path, []).append((kind, piece))

    def add(section, kind, name, size, plugin=None, **sent):
        items.append({"section": section, "kind": kind, "name": name, "bytes": size, "plugin": plugin, **sent})

    for tool in request["tools"]:
        description = tool.get("description")
        # An empty description, or one that is no text, shows among the other keys.
        described = {"text": description} if description and isinstance(description, str) else {}
        other_keys = {key: value for key, value in tool.items() if key != "description" or not described}
        source = source_of(tool["name"])
        add(
            "Tool definitions", "built-in tool" if source == "built-in" else "mcp tool", tool["name"], byte_size(tool),
            plugin_of_server(source, listed, registered), **described, json=to_json(other_keys, indent=2),
        )

    sources = {tool["source"] for tool in data["tools"]} | {source_of(name) for name in data["deferred"]} | registered.keys()
    other_blocks = 0
    for path, _, block in request_blocks(request):
        if not is_text(block):
            other_blocks += 1
            block_type = block.get("type") if isinstance(block, dict) else None
            add(REST, "block", f"{block_type or 'block'} in {path}", byte_size(block), json=to_json(block, indent=2))
        for text_kind, text in pieces.get(path, []):
            for section, kind, name, piece in cut_text(text_kind, text, sources):
                if not piece.text:
                    continue
                plugin = None
                if kind == "mcp tool name":
                    plugin = plugin_of_server(source_of(name), listed, registered)
                elif kind == "mcp server instructions":
                    plugin = plugin_of_server(as_in_tool_names(name), listed, registered)
                add(section, kind, name, text_size(piece.text), plugin, at={"path": path, "position": piece.position}, text=piece.text)

    # A plugin missing from the list is known only now that its MCP server was seen.
    plugins = listed.keys() | {item["plugin"] for item in items}
    for item in items:
        if item["kind"] in ("skill", "agent"):
            plugin, _, short_name = item["name"].partition(":")
            # A user's own skill can read `word:name` too, so the prefix must be a known plugin.
            item["plugin"] = plugin if short_name and plugin in plugins else None
            if installed is not None:  # without the plugin list nobody knows whose an entry is
                item["section"] += " from plugins" if item["plugin"] else " outside plugins"

    # Measured, not what is left over: a text that got lost then shows as a wrong sum. Each 0 is one byte too many.
    frame_bytes = byte_size(without_items(request, "", 0)) - len(request["tools"]) - other_blocks
    shown = {**without_items(request, "…", "…"), "tools": "…"}
    add(REST, "frame", "Request settings and JSON frame", frame_bytes, json=to_json(shown, indent=2))
    return items


def as_parts(items, keys):
    """Return the `keys` of `items`, largest item first. The saved files list them so under a plugin or a section."""
    ranked = sorted(items, key=lambda item: -item["bytes"])
    return [{key: item[key] for key in keys if key in item} for item in ranked]


def plugin_sizes(items, data, installed):
    """Return how much each plugin adds to the request, largest first. `main` calls it.

    @param items - What `request_items` returned.
    @param installed - What `installed_plugins` returned.
    """
    parts = {name: [] for name, plugin in installed.items() if plugin["enabled"]}
    for item in items:
        if plugin := item["plugin"]:
            parts.setdefault(plugin, []).append({"text": "", **item, "name": item["name"].removeprefix(f"{plugin}:")})
    sizes = []
    for name, own in parts.items():
        size = sum(item["bytes"] for item in own)
        sizes.append({
            "name": name,
            "version": installed.get(name, {}).get("version"),
            "bytes": size,
            "tokens": round(size / data["bytesPerToken"]),
            "parts": as_parts(own, ("kind", "name", "bytes", "text")),
        })
    return sorted(sizes, key=lambda plugin: (-plugin["bytes"], plugin["name"]))


def section_sizes(items, data):
    """Group the items by section, largest first, then `Everything else`. `main` calls it.

    Every byte is in one item, so the sections add up to `requestBytes`. An empty
    one stays in, so a reader sees that it was looked for.

    @param items - What `request_items` returned.
    @param data - What `summarize` returned, with `plugins` added.
    """
    names = ["Tool definitions", "System prompt", "CLAUDE.md", "Auto-memory", "Hook text", NAME_ONLY]
    if data["plugins"] is None:
        names += ["MCP server instructions", "Skills", "Agents"]
    else:
        names += ["Skills from plugins", "Agents from plugins", "MCP server instructions", "Skills outside plugins", "Agents outside plugins"]
    sections = {name: [] for name in (*names, REST)}
    for item in items:
        sections[item["section"]].append(item)
    sizes = {name: sum(item["bytes"] for item in own) for name, own in sections.items()}
    return [
        {
            "name": name, "bytes": sizes[name], "tokens": round(sizes[name] / data["bytesPerToken"]),
            "parts": as_parts(sections[name], ("kind", "name", "bytes", "at", "text", "json")),
        }
        for name in (*sorted(names, key=lambda name: -sizes[name]), REST)
    ]


def read_log(request_file):
    """Return the request and its billed input tokens from one agent-proxy log pair.

    `<name>.request.txt` holds the request body; `<name>.md` next to it holds the usage.
    """
    request = json.loads(request_file.read_text(encoding="utf-8"), parse_float=lambda number: DECIMAL + number)
    report = request_file.with_name(request_file.name.replace(".request.txt", ".md"))
    billed = re.search(r"\*\*([\d,]+) input tokens\*\*", report.read_text(encoding="utf-8")) if report.exists() else None
    return request, int(billed[1].replace(",", "")) if billed else None


def stop_behind_gateway():
    """Stop when Claude Code is set to talk to another host than Anthropic's.

    agent-proxy forwards every request to api.anthropic.com, so a capture would
    hand a gateway's token and the project's context to the wrong host. `capture`
    calls it before anything starts.
    """
    urls = {"the environment": os.environ.get("ANTHROPIC_BASE_URL")}
    projects = [folder / ".claude" for folder in (Path.cwd(), *Path.cwd().parents)]
    files = [folder / name for folder in (CONFIG_DIR, *projects) for name in ("settings.json", "settings.local.json")]
    for file in (*MANAGED_SETTINGS, *files):
        if not file.is_file():
            continue
        try:
            urls[str(file)] = json.loads(file.read_text(encoding="utf-8")).get("env", {}).get("ANTHROPIC_BASE_URL")
        except (OSError, ValueError, AttributeError) as error:
            fail(f"cannot tell from {file} which host Claude Code uses: {error}")
    for place, url in urls.items():
        if url and urllib.parse.urlsplit(url).hostname != "api.anthropic.com":
            fail(
                f"ANTHROPIC_BASE_URL in {place} is not Anthropic's API, but agent-proxy sends everything there. "
                "Nothing was sent. Use --from with a request agent-proxy already logged"
            )


def stop_at_startup_dialog(screen):
    """Stop when Claude Code shows a startup dialog. `capture` calls it before each keystroke.

    Enter would answer the dialog, and those choices belong to the user.
    """
    text = plain(screen).replace(" ", "")
    if re.search(r"trustthisfolder", text, re.I):
        fail(f"Claude Code does not trust {os.getcwd()} yet. Open it once with `claude`, then run this again")
    if STARTUP_APPROVALS.search(text):
        fail(f"Claude Code asks for an approval in {os.getcwd()}. Answer it in `claude`, then run this again")


def stop_at_open_menu(drawn):
    """Stop when Claude Code drew a menu after the prompt was typed. `capture` calls it before Enter.

    Enter could pick the marked option, such as "Yes, turn on" of the cloud memory offer.
    It looks for the mark and not for a wording, so it stops at offers this script does not know.

    @param drawn - What Claude Code drew since the typing. The first letter closes an offer that was open before.
    """
    if MENU_MARK.search(plain(drawn).replace(" ", "")):
        fail(
            "Claude Code opened a menu after the prompt was typed, and Enter could have picked an option. "
            f"Run this again. If it stops here again, open `claude` in {os.getcwd()} and answer the menu"
        )


def lock_folder(folder):
    """Mark `folder` as in use and return the open lock file. `capture` holds it until it ends.

    The file gets its name once it is locked, so `delete_leftover_folders` of
    another run never finds it unlocked while this capture runs.
    """
    unnamed = folder / f"{LOCK_NAME}.new"
    lock = unnamed.open("w")
    fcntl.flock(lock, fcntl.LOCK_EX)
    lock.write(LOCK_TEXT)
    lock.flush()
    unnamed.rename(folder / LOCK_NAME)
    return lock


def delete_folder(folder, mark):
    """Delete the folder of a capture, the file named `mark` last. `capture` calls it at its end, `delete_leftover_folders` for the others.

    A later run knows the folder by that file. When this run is killed halfway,
    or cannot delete a log, the file is still there and the later run goes on.
    """
    for entry in folder.iterdir():
        if entry.name == mark:
            continue
        if entry.is_dir() and not entry.is_symlink():
            shutil.rmtree(entry, ignore_errors=True)
        else:
            entry.unlink(missing_ok=True)
    if all(entry.name == mark for entry in folder.iterdir()):
        shutil.rmtree(folder, ignore_errors=True)


def delete_leftover_folders(log):
    """Delete the folders of captures that were killed. `main` calls it first in every run.

    SIGKILL skips the cleanup of `capture`, and the raw log it leaves holds
    CLAUDE.md. Only this user's folders with the name and the files of a capture
    count, and one whose lock is still held belongs to a capture that runs.

    @param log - The request this run reads (`--from`), or None. Its folder stays.
    """
    for folder in Path(tempfile.gettempdir()).glob(f"{FOLDER_PREFIX}*"):
        try:
            found = folder.lstat()
            if not (CAPTURE_FOLDER.fullmatch(folder.name) and stat.S_ISDIR(found.st_mode) and found.st_uid == os.getuid()):
                continue
            if log and folder.resolve() in log.resolve().parents:
                continue
            if (folder / LOCK_NAME).is_file():
                with (folder / LOCK_NAME).open("rb") as lock:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)  # raises OSError while its capture runs
                    if lock.read() == LOCK_TEXT.encode():
                        delete_folder(folder, LOCK_NAME)
            elif (folder / "proxy.mjs").is_file() and time.time() - found.st_mtime > UNLOCKED_LEFTOVER_SECONDS:
                delete_folder(folder, "proxy.mjs")
        except OSError:  # in use, or another run deleted it first
            continue


def start_proxy(proxy, folder):
    """Run a private copy of agent-proxy on a free port and return (process, port).

    agent-proxy logs next to its own file, so the copy keeps this run's log apart
    from the user's logs and lets the caller delete it.
    """
    shutil.copy(proxy, folder / "proxy.mjs")
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    process = subprocess.Popen(
        ["node", "proxy.mjs"], cwd=folder, env={**os.environ, "PORT": str(port)},
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(50):
            try:
                socket.create_connection(("localhost", port), 0.2).close()
                return process, port
            except OSError:
                time.sleep(0.1)
        fail(f"agent-proxy did not start: node {proxy}")
    except BaseException:  # a signal too: `capture` does not hold the process yet, so it cannot stop it
        process.kill()
        process.wait()  # without it the killed process stays as a zombie where nothing else collects it
        raise


def start_claude(port, model, session_id):
    """Open an interactive Claude Code session in a pseudo-terminal; return (pid, fd).

    Interactive on purpose: `claude -p` sends fewer tools than the session the user works in.
    """
    base_url = f"http://localhost:{port}"
    # --settings as well as the variable: an `env` entry in settings.json would win over the variable.
    command = ["claude", "--session-id", session_id, "--settings", json.dumps({"env": {"ANTHROPIC_BASE_URL": base_url}})]
    if model:
        command += ["--model", model]
    env = {key: value for key, value in os.environ.items() if key not in SESSION_VARIABLES}
    env.update(ANTHROPIC_BASE_URL=base_url, TERM="xterm-256color")
    pid, fd = pty.fork()
    if pid == 0:
        os.execvpe("claude", command, env)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 50, 160, 0, 0))
    return pid, fd


def first_logged_request(logs):
    """Return the log file of the first request that carries tools, or None.

    Side requests, such as the one that names the session, carry none.
    """
    for report in sorted(logs.glob("*.md")):
        request_file = report.with_name(report.name.replace(".md", ".request.txt"))
        if len(json.loads(request_file.read_text(encoding="utf-8")).get("tools") or []) > 1:
            return request_file
    return None


def capture(proxy, model, wait):
    """Send one prompt through agent-proxy and return (request, input tokens).

    @param wait - Seconds before the prompt is typed, so that MCP servers can connect first.
    """
    if not proxy.is_file():
        fail(f"no agent-proxy at {proxy}. Save proxy.mjs from {PROXY_SOURCE} there, or pass --proxy <proxy.mjs>")
    for command in ("node", "claude"):
        if not shutil.which(command):
            fail(f"`{command}` is not on PATH")
    stop_behind_gateway()

    # Python skips `finally` on these signals, and the raw log would stay on disk.
    for number in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(number, lambda received, _frame: sys.exit(128 + received))
    folder = Path(tempfile.mkdtemp(prefix=FOLDER_PREFIX))  # mode 0700: the raw log holds CLAUDE.md
    session_id = str(uuid.uuid4())
    lock = proxy_process = claude_pid = terminal = None
    try:
        lock = lock_folder(folder)
        proxy_process, port = start_proxy(proxy, folder)
        claude_pid, terminal = start_claude(port, model, session_id)
        started, screen, typed, entered = time.monotonic(), "", False, False
        decoder = codecs.getincrementaldecoder("utf-8")("replace")  # keeps a character whose bytes come in two reads
        while time.monotonic() - started < wait + 60:
            if select.select([terminal], [], [], 0.2)[0]:
                try:
                    screen += decoder.decode(os.read(terminal, 65536))
                except OSError:  # Linux raises EIO here when the session ends
                    fail(f"claude exited early: {plain(screen)[-300:]}")
                if os.waitpid(claude_pid, os.WNOHANG)[0]:
                    claude_pid = None
                    fail(f"claude exited early: {plain(screen)[-300:]}")
            elapsed = time.monotonic() - started
            if not typed and elapsed > wait:
                stop_at_startup_dialog(screen)
                os.write(terminal, PROMPT.encode())
                typed, drawn_before = True, len(screen)
            elif typed and not entered and elapsed > wait + 0.5:
                stop_at_startup_dialog(screen)  # again: one can open after the prompt was typed
                stop_at_open_menu(screen[drawn_before:])
                os.write(terminal, b"\r")  # apart from the text, or the input box takes both as one paste
                entered = True
            request_file = first_logged_request(folder / "logs")
            if request_file:
                return read_log(request_file)
        fail(f"no request reached agent-proxy. Last screen: {plain(screen)[-300:]}")
    finally:
        if terminal is not None:
            os.close(terminal)  # first: macOS keeps a killed process waiting while its terminal output is unread
        if claude_pid:
            os.kill(claude_pid, signal.SIGKILL)
            os.waitpid(claude_pid, 0)
        if proxy_process:
            proxy_process.kill()
            proxy_process.wait()
        with contextlib.suppress(OSError):  # the next run deletes what is left
            delete_folder(folder, LOCK_NAME)
        if lock:
            lock.close()  # after the folder is gone, so no other run takes it for a leftover
        # Only this run's transcript: the id was made above.
        for transcript in (CONFIG_DIR / "projects").glob(f"*/{session_id}.jsonl"):
            transcript.unlink()


def plain(screen):
    """Strip terminal control sequences so error messages and the trust check see only text."""
    text = re.sub(r"\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?<>=]*[ -/]*[@-~]|\x1b.", " ", screen)
    return re.sub(r"\s+", " ", text)


def create_result_files(out, now):
    """Create the JSON and HTML files of this run in `out` and return them open. `main` writes and closes them.

    They hold the whole request, so only this user can read them, as with the raw log.
    Two runs can end in the same second. Only one can create a name, so the other
    takes the next one: `2026-12-28_173000.json`, then `2026-12-28_173000-2.json`.
    A name counts as taken when either file exists, so a graph whose JSON was
    deleted is not written over.
    """
    def create(path):
        return open(path, "x", encoding="utf-8", opener=lambda name, flags: os.open(name, flags, 0o600))

    stamp = now.strftime("%Y-%m-%d_%H%M%S")
    for number in itertools.count(1):
        data_path = out / (f"{stamp}.json" if number == 1 else f"{stamp}-{number}.json")
        try:
            data_file = create(data_path)
        except FileExistsError:
            continue
        try:
            return data_file, create(data_path.with_suffix(".html"))
        except FileExistsError:
            data_file.close()
            data_path.unlink()  # this run made it a moment ago, and it is empty


def main():
    """Parse the options, capture or read a request, write both files and print the summary."""
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--from", dest="log", type=Path, help="graph an existing agent-proxy <name>.request.txt; sends nothing")
    parser.add_argument("--model", help="model for the capture (default: the one your settings pick)")
    parser.add_argument("--proxy", type=Path, default=DEFAULT_PROXY, help=f"agent-proxy's proxy.mjs (default: {DEFAULT_PROXY})")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help=f"results folder (default: {DEFAULT_OUT})")
    parser.add_argument("--wait", type=float, default=12, help="seconds MCP servers get to connect (default: 12)")
    parser.add_argument("--no-open", action="store_true", help="do not open the graph in the browser")
    options = parser.parse_args()
    log = options.log and options.log.expanduser()
    delete_leftover_folders(log)

    now = datetime.datetime.now()
    if log:
        request, input_tokens = read_log(log)
        captured_at = datetime.datetime.fromtimestamp(log.stat().st_mtime)
    else:
        request, input_tokens = capture(options.proxy.expanduser(), options.model, options.wait)
        captured_at = now
    if not request.get("tools"):
        fail("this request carries no tools")
    texts = request_texts(request)
    data = summarize(request, texts, input_tokens, captured_at.isoformat(timespec="seconds"))
    data["fromLog"] = bool(log)  # a logged request need not be the first one of its session
    installed = installed_plugins()
    items = request_items(request, texts, data, installed)
    data["plugins"] = None if installed is None else plugin_sizes(items, data, installed)
    data["sections"] = section_sizes(items, data)

    out = options.out.expanduser()
    out.mkdir(parents=True, exist_ok=True)
    data_file, graph_file = create_result_files(out, now)
    with data_file:
        data_file.write(to_json(data, indent=2) + "\n")
    # `<` escaped so that a text holding `</script>` cannot end the data block.
    embedded = to_json(data).replace("<", "\\u003c")
    page = TEMPLATE.read_text(encoding="utf-8").replace("__DATA__", embedded)
    with graph_file:
        graph_file.write(page)

    whole = f"{input_tokens:,}" if input_tokens else f"about {data['requestBytes'] / data['bytesPerToken']:,.0f}"
    print(f"whole request, {whole} tokens")
    for section in data["sections"]:
        print(f"{section['tokens']:>7,} tokens  {section['name']}")
    total = next(section["tokens"] for section in data["sections"] if section["name"] == "Tool definitions")
    print(f"{len(data['tools'])} tools in full, about {total:,} tokens; {len(data['deferred'])} by name only")
    for tool in data["tools"][:10]:
        print(f"{tool['tokens']:>7,} tokens  {tool['name']}")
    if data["plugins"] is not None:
        plugin_total = round(sum(plugin["bytes"] for plugin in data["plugins"]) / data["bytesPerToken"])
        print(f"{len(data['plugins'])} plugins, about {plugin_total:,} tokens")
        for plugin in [plugin for plugin in data["plugins"] if plugin["bytes"]][:5]:
            print(f"{plugin['tokens']:>7,} tokens  {plugin['name']}")
    print(f"graph: {graph_file.name}\ndata:  {data_file.name}")
    if not options.no_open:
        subprocess.run(["open" if sys.platform == "darwin" else "xdg-open", graph_file.name], check=False)


if __name__ == "__main__":
    main()
