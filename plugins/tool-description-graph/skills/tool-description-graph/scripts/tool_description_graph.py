#!/usr/bin/env python3
"""Graph the tool descriptions Claude Code sends to Anthropic.

Runs one interactive Claude Code turn through agent-proxy, splits the logged
request into sections, reads its `tools` array and what each plugin added to
it, and writes an HTML graph plus a JSON file.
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
# How each text that Claude Code writes into the messages opens, by kind. One ends where the next one starts.
TEXT_OPENINGS = {
    "CLAUDE.md": r"Codebase and user instructions are shown below\.",
    "Auto-memory": r"Auto-memory is shown below\.",
    "Hook text": r"\w+(?::\S+)? hook (?:success|additional context|blocking error from command): ",
    NAME_ONLY: r"The following deferred tools are now available via ToolSearch\.",
    "agent": r"Available agent types for the Agent tool:$",
    "mcp server instructions": r"# MCP Server Instructions$",
    "skill": r"The following skills are available for use with the Skill tool:$",
    "other": r"# Environment\nYou have been invoked|The following MCP servers are configured but",
}
TEXT_START = re.compile(rf"^(?:<system-reminder>\n)?(?:{'|'.join(f'({opening})' for opening in TEXT_OPENINGS.values())})", re.M)
# Kinds that can hold secrets: the saved files get their size and never their text.
SIZE_ONLY = ("CLAUDE.md", "Auto-memory", "Hook text")
# An agent or a skill: `- name:`, `- name (alias):` or `- name`. A plugin's own reads `plugin:name`.
LIST_ENTRY = re.compile(r"^- ([\w./-]+(?::[\w./-]+)*)(?: \([^)\n]*\))?(?::(?=\s|$)|$)", re.M)
# The server instructions Claude Code writes for the tools a plugin registers itself: the server, then the plugin.
REGISTERED = re.compile(r"^## (.+)\nTools registered by the (.+) plugin through \$\.tool\.register\.", re.M)


def fail(message):
    """Stop with one line the agent can act on. Every step that cannot go on calls it."""
    sys.exit(f"tool-description-graph: {message}")


def byte_size(value):
    """Return the bytes `value` takes as compact JSON, the form Claude Code sends it in."""
    return len(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode())


def source_of(tool_name):
    """Return the MCP server a tool comes from, or `built-in`. Groups the bars by source."""
    parts = tool_name.split("__")
    return parts[1] if parts[0] == "mcp" and len(parts) > 2 else "built-in"


def split_at(matches, text):
    """Yield each match with the text from it to the next match, or to the end.

    The texts Claude Code writes and the entries of its lists are split this way.
    """
    for match, following in zip(matches, matches[1:] + [None]):
        yield match, text[match.start():following.start() if following else len(text)]


def claude_code_texts(request):
    """Return {kind: [text]} for the texts Claude Code writes into the messages, by the kinds of `TEXT_OPENINGS`.

    The lists that land in the saved files are read from these alone: a user can
    quote such a list, in a message or in CLAUDE.md, and that text must stay out.
    A person who types a whole reminder that opens like one of these texts still
    passes, and so does the opening line of a list inside a hook's text, because
    the request looks the same. `main` calls it.
    """
    texts = {kind: [] for kind in TEXT_OPENINGS}
    kinds = list(TEXT_OPENINGS)  # in the order of the groups of `TEXT_START`
    for message in request.get("messages", []):
        content = message.get("content")
        blocks = content if isinstance(content, list) else [{"text": content}]
        for block in blocks:
            text = (block.get("text") if isinstance(block, dict) else None) or ""
            starts = list(TEXT_START.finditer(text))
            # Newer versions send the lists in a system message, older ones each in a reminder.
            if message.get("role") != "system":
                if not starts or starts[0].start() > 0 or not text.startswith("<system-reminder>"):
                    continue
                if kinds[starts[0].lastindex - 1] in SIZE_ONLY:
                    starts = starts[:1]  # the reminder holds nothing else, so a list in it is a quote
            for start, part in split_at(starts, text):
                kind = kinds[start.lastindex - 1]
                # The names end at a blank line. What follows can open in a way this script does not know.
                texts[kind].append(re.split(r"\n\n|\n</", part)[0] if kind == NAME_ONLY else part.rstrip())
    return texts


def deferred_names(texts):
    """Return the tools sent by name only.

    Tool search keeps these out of the `tools` array, so without this list the
    graph would look as if their MCP servers were missing. A later message lists
    the tools of a server that connected late, so every list counts.
    """
    names = []
    for text in texts[NAME_ONLY]:
        names += re.findall(r"^\s*([\w-]+)\s*(?::|$)", text.partition("\n")[2], re.M | re.A)
    return list(dict.fromkeys(names))


def summarize(request, texts, input_tokens, captured_at):
    """Turn a logged request into the data that the graph and the JSON file share.

    Only tool definitions and deferred names are kept: the request also holds the
    system prompt, CLAUDE.md and messages, which can contain secrets.

    @param texts - What `claude_code_texts` returned for the same request.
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
        print(f"tool-description-graph: the graph leaves plugins out, `claude plugin list` failed: {error}", file=sys.stderr)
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
        for text in texts["mcp server instructions"] for server, plugin in REGISTERED.findall(text)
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


def list_entries(text, kind):
    """Yield (name, whole entry, description) for each entry in one list of agents or skills.

    `request_items` calls it. An entry runs to the next one, blank lines included,
    because an agent's description keeps them.
    """
    starts = list(LIST_ENTRY.finditer(text))
    for start, entry in split_at(starts, text):
        # Other text follows the last entry, such as `When you launch multiple agents`.
        if start is starts[-1]:
            # An agent closes with its tools, after any blank line of its own.
            closing = re.search(r"\(Tools: [^\n]*\)(?=\n\n|\n</|\Z)", entry) if kind == "agent" else None
            entry = entry[:closing.end()] if closing else re.split(r"\n\n|\n</", entry)[0]
        entry = entry.rstrip()
        yield start[1], entry, entry[start.end() - start.start():].strip()


def server_blocks(text, sources):
    """Yield (server name, its whole block) from one list of MCP server instructions.

    A server's text can hold `## ` headings of its own, so a block ends only at a
    heading that names a server. `request_items` calls it.

    @param sources - Servers that sent or registered tools, as written in the tool names.
    """
    headings = [
        heading for heading in re.finditer(r"^## (.+)$", text, re.M)
        if as_in_tool_names(heading[1]) in sources or heading[1].startswith("plugin:")
    ]
    for heading, block in split_at(headings, text):
        # An older version closes its reminder right after the last server.
        yield heading[1], block.split("\n</system-reminder>")[0].rstrip()


def request_items(texts, data, installed):
    """Return what can belong to a plugin as {"kind", "name", "bytes", "text", "plugin"}, where no plugin is None.

    That is every agent and skill, the instructions of every MCP server, and the
    MCP tools that a plugin runs. A hook's text names no plugin, so it is not here.
    `main` calls it for `plugin_sizes` and `section_sizes`.

    @param texts - What `claude_code_texts` returned.
    @param data - What `summarize` returned for the same request.
    @param installed - What `installed_plugins` returned, or {} when it returned None.
    """
    items = []
    registered = registered_servers(texts)

    def add(kind, name, size, text, plugin):
        items.append({"kind": kind, "name": name, "bytes": size, "text": text, "plugin": plugin})

    for tool in data["tools"]:
        if plugin := plugin_of_server(tool["source"], installed, registered):
            add("mcp tool", tool["name"], tool["bytes"], tool["description"], plugin)
    for name in data["deferred"]:
        if plugin := plugin_of_server(source_of(name), installed, registered):
            add("mcp tool name", name, byte_size(name), "", plugin)

    sources = {tool["source"] for tool in data["tools"]} | {source_of(name) for name in data["deferred"]} | registered.keys()
    for text in texts["mcp server instructions"]:
        for server, block in server_blocks(text, sources):
            plugin = plugin_of_server(as_in_tool_names(server), installed, registered)
            add("mcp server instructions", server, byte_size(block), block.partition("\n")[2].strip(), plugin)

    # A plugin missing from the list is known only now that its MCP server was seen.
    plugins = installed.keys() | {item["plugin"] for item in items}
    for kind in ("agent", "skill"):
        for text in texts[kind]:
            for name, entry, description in list_entries(text, kind):
                plugin, _, short_name = name.partition(":")
                # A user's own skill can read `word:name` too, so the prefix must be a known plugin.
                add(kind, name, byte_size(entry), description, plugin if short_name and plugin in plugins else None)
    return items


def as_parts(items):
    """Return `items` the way the saved files list them under a plugin or a section: largest first, without the plugin."""
    ranked = sorted(items, key=lambda item: -item["bytes"])
    return [{key: item[key] for key in ("kind", "name", "bytes", "text")} for item in ranked]


def plugin_sizes(items, data, installed):
    """Return how much each plugin adds to the request, largest first. `main` calls it.

    @param items - What `request_items` returned.
    @param installed - What `installed_plugins` returned.
    """
    parts = {name: [] for name, plugin in installed.items() if plugin["enabled"]}
    for item in items:
        if plugin := item["plugin"]:
            parts.setdefault(plugin, []).append({**item, "name": item["name"].removeprefix(f"{plugin}:")})
    sizes = []
    for name, own in parts.items():
        size = sum(item["bytes"] for item in own)
        sizes.append({
            "name": name,
            "version": installed.get(name, {}).get("version"),
            "bytes": size,
            "tokens": round(size / data["bytesPerToken"]),
            "parts": as_parts(own),
        })
    return sorted(sizes, key=lambda plugin: (-plugin["bytes"], plugin["name"]))


def section_sizes(request, texts, items, data):
    """Split the whole request into sections, largest first, then `Everything else`. `main` calls it.

    No byte counts twice, so the sections add up to `requestBytes`. An empty one
    stays in, so a reader sees that it was looked for. The sections that can hold
    secrets carry a size and no parts.

    @param items - What `request_items` returned.
    @param data - What `summarize` returned, with `plugins` added.
    """
    sizes = {
        "Tool definitions": byte_size(request["tools"]),
        "System prompt": byte_size(request["system"]) if "system" in request else 0,
    }
    for kind in (*SIZE_ONLY, NAME_ONLY):
        sizes[kind] = sum(byte_size(text) for text in texts[kind])

    listed = {"MCP server instructions": [item for item in items if item["kind"] == "mcp server instructions"]}
    for kind, name in (("skill", "Skills"), ("agent", "Agents")):
        entries = [item for item in items if item["kind"] == kind]
        if data["plugins"] is None:  # without the plugin list nobody knows whose an entry is
            listed[name] = entries
        else:
            listed[f"{name} outside plugins"] = [item for item in entries if not item["plugin"]]
            # No parts here: `plugins` has them.
            sizes[f"{name} from plugins"] = sum(item["bytes"] for item in entries if item["plugin"])
    sizes.update({name: sum(item["bytes"] for item in own) for name, own in listed.items()})

    ranked = sorted(sizes.items(), key=lambda section: -section[1])
    # The prompt, the environment, the headings of the lists, the request settings.
    ranked.append(("Everything else", data["requestBytes"] - sum(sizes.values())))
    return [
        {"name": name, "bytes": size, "tokens": round(size / data["bytesPerToken"]), "parts": as_parts(listed.get(name, []))}
        for name, size in ranked
    ]


def read_log(request_file):
    """Return the request and its billed input tokens from one agent-proxy log pair.

    `<name>.request.txt` holds the request body; `<name>.md` next to it holds the usage.
    """
    request = json.loads(request_file.read_text(encoding="utf-8"))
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
    """Create the empty JSON and HTML files of this run in `out` and return their paths. `main` writes them.

    Two runs can end in the same second. Only one can create a name, so the other
    takes the next one: `2026-12-28_173000.json`, then `2026-12-28_173000-2.json`.
    A name counts as taken when either file exists, so a graph whose JSON was
    deleted is not written over.
    """
    stamp = now.strftime("%Y-%m-%d_%H%M%S")
    for number in itertools.count(1):
        data_file = out / (f"{stamp}.json" if number == 1 else f"{stamp}-{number}.json")
        graph_file = data_file.with_suffix(".html")
        try:
            data_file.touch(exist_ok=False)
        except FileExistsError:
            continue
        try:
            graph_file.touch(exist_ok=False)
            return data_file, graph_file
        except FileExistsError:
            data_file.unlink()  # this run made it a moment ago, and it is empty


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
    texts = claude_code_texts(request)
    data = summarize(request, texts, input_tokens, captured_at.isoformat(timespec="seconds"))
    data["fromLog"] = bool(log)  # a logged request need not be the first one of its session
    installed = installed_plugins()
    items = request_items(texts, data, installed or {})
    data["plugins"] = None if installed is None else plugin_sizes(items, data, installed)
    data["sections"] = section_sizes(request, texts, items, data)

    out = options.out.expanduser()
    out.mkdir(parents=True, exist_ok=True)
    data_file, graph_file = create_result_files(out, now)
    data_file.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    # `<` escaped so that a description holding `</script>` cannot end the data block.
    embedded = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")
    page = TEMPLATE.read_text(encoding="utf-8").replace("__DATA__", embedded)
    graph_file.write_text(page, encoding="utf-8")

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
    print(f"graph: {graph_file}\ndata:  {data_file}")
    if not options.no_open:
        subprocess.run(["open" if sys.platform == "darwin" else "xdg-open", str(graph_file)], check=False)


if __name__ == "__main__":
    main()
