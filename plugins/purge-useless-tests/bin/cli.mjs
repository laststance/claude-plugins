#!/usr/bin/env node
/**
 * Entry script of the purge-useless-tests plugin.
 *
 * `cli.mjs hook` is run by Claude Code for UserPromptExpansion, PreToolUse, PostToolUse and Stop
 * with the event as JSON on stdin; `cli.mjs status --data <dir> [--project <dir>]` is run by the
 * status command. A hook never fails the session: every error becomes one PUT-INTERNAL line and
 * exit code 0. The status command and a wrong command fail with a non-zero exit code.
 */
import { isAbsolute } from "node:path";

const [major, minor] = process.versions.node.split(".").map(Number);
// AbortSignal.any, used for the request deadline, arrived in Node 20.3. Only the requests need it:
// the hooks that record what Claude writes, and that keep the user's word the user's, always run
const canRequest = major > 20 || (major === 20 && minor >= 3);
const [command, ...rest] = process.argv.slice(2);

/** Prints hook output as the JSON object Claude Code reads from stdout. */
const emit = (output) => {
  if (output !== null && output !== undefined) process.stdout.write(`${JSON.stringify(output)}\n`);
};

/** Reads `--name value` from the arguments of the status command; empty when it is absent or has no value. */
const optionValue = (name) => {
  const at = rest.indexOf(name);
  return at === -1 ? "" : (rest[at + 1] ?? "");
};

/** Says that the status command was called wrongly, and fails. */
const usageError = (text) => {
  console.error(`purge-useless-tests status: ${text} usage: cli.mjs status --data <directory> [--project <directory>]`);
  process.exitCode = 2;
};

try {
  if (command === "status") {
    const { status } = await import("../lib/hooks.mjs");
    const env = { ...process.env };
    const data = optionValue("--data");
    const project = optionValue("--project");
    // The status command passes the data and project directories, which a Bash call does not inherit
    if (data) env.CLAUDE_PLUGIN_DATA = data;
    if (project) env.CLAUDE_PROJECT_DIR = project;
    const shown = (text) => JSON.stringify(text.slice(0, 80));
    if (!env.CLAUDE_PLUGIN_DATA?.trim()) {
      // Claude Code names the data directory per install, so there is no path to fall back on
      usageError("no data directory is given, and a guessed one would not be where the hooks write. Run /purge-useless-tests:status, or pass the directory with --data.");
    } else if (!isAbsolute(env.CLAUDE_PLUGIN_DATA)) {
      usageError(`--data must be an absolute path, got ${shown(env.CLAUDE_PLUGIN_DATA)}.`);
    } else if (project && !isAbsolute(project)) {
      usageError(`--project must be an absolute path, got ${shown(project)}.`);
    } else {
      console.log(status(env, process.cwd()));
    }
  } else if (command === "hook") {
    const { onUserPromptExpansion, onPreToolUse, onPostToolUse, onStop } = await import("../lib/hooks.mjs");
    let input = "";
    // Decode as one stream: a character split across two chunks must stay one character
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) input += chunk;
    const event = JSON.parse(input);
    const handlers = { UserPromptExpansion: onUserPromptExpansion, PreToolUse: onPreToolUse, PostToolUse: onPostToolUse, Stop: onStop };
    const handler = handlers[event.hook_event_name];
    // An event this plugin did not ask for is ignored
    if (handler) emit(await handler(event, process.env, canRequest));
  } else {
    // A wrong command is a usage error: say so on stderr and fail
    console.error(`unknown command ${JSON.stringify(command ?? "")}. usage: cli.mjs hook | cli.mjs status --data <dir> [--project <dir>]`);
    process.exitCode = 2;
  }
} catch (error) {
  // The failing location makes a report actionable without a debug run
  const where = String(error?.stack ?? "").split("\n")[1]?.trim() ?? "";
  const detail = `${String(error?.message ?? error).slice(0, 300)}${where ? `; ${where}` : ""}`;
  const text = `purge-useless-tests (PUT-INTERNAL): the plugin failed and did nothing (${detail}). No file was checked or listed. Run /purge-useless-tests:status; if it happens again, report this line at https://github.com/laststance/claude-plugins/issues. https://github.com/laststance/claude-plugins/tree/main/plugins/purge-useless-tests#messages`;
  // A hook reports through its JSON output and never fails the session; the status command fails normally
  if (command === "hook") emit({ systemMessage: text });
  else {
    console.error(text);
    process.exitCode = 1;
  }
}
