#!/usr/bin/env node
/**
 * Entry script of the purge-useless-tests plugin.
 *
 * `cli.mjs hook` is run by Claude Code for SessionStart, PreToolUse, PostToolUse and Stop with
 * the event as JSON on stdin; `cli.mjs status [--data <dir>]` is run by the status command. A hook
 * never fails the session: every error becomes one PUT-INTERNAL line and exit code 0.
 * The status command and a wrong command fail with a non-zero exit code.
 */
const [major, minor] = process.versions.node.split(".").map(Number);
// AbortSignal.any, used for the request deadline, arrived in Node 20.3
const tooOld = major < 20 || (major === 20 && minor < 3);
const [command, ...rest] = process.argv.slice(2);

/** Prints hook output as the JSON object Claude Code reads from stdout. */
const emit = (output) => {
  if (output !== null && output !== undefined) process.stdout.write(`${JSON.stringify(output)}\n`);
};

try {
  const { message } = await import("../lib/messages.mjs");
  if (tooOld) {
    // The judge needs fetch and AbortSignal.any; say so instead of failing obscurely
    const text = message("PUT-NODE", { version: process.versions.node });
    if (command === "hook") emit({ systemMessage: text });
    else console.log(text);
  } else if (command === "status") {
    const { status } = await import("../lib/hooks.mjs");
    const env = { ...process.env };
    const dataFlag = rest.indexOf("--data");
    // The status command passes the data directory, which a Bash call does not inherit
    if (dataFlag !== -1 && rest[dataFlag + 1]) env.CLAUDE_PLUGIN_DATA = rest[dataFlag + 1];
    console.log(status(env, process.cwd()));
  } else if (command === "hook") {
    const { onSessionStart, onPreToolUse, onPostToolUse, onStop } = await import("../lib/hooks.mjs");
    let input = "";
    // Decode as one stream: a character split across two chunks must stay one character
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) input += chunk;
    const event = JSON.parse(input);
    const handlers = { SessionStart: onSessionStart, PreToolUse: onPreToolUse, PostToolUse: onPostToolUse, Stop: onStop };
    const handler = handlers[event.hook_event_name];
    // An event this plugin did not ask for is ignored
    if (handler) emit(await handler(event, process.env));
  } else {
    // A wrong command is a usage error: say so on stderr and fail
    console.error(`unknown command ${JSON.stringify(command ?? "")}. usage: cli.mjs hook | cli.mjs status [--data <dir>]`);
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
