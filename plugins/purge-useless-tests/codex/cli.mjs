#!/usr/bin/env node
/**
 * Entry script of the purge-useless-tests plugin for Codex CLI.
 *
 * `cli.mjs hook` is run by Codex for PreToolUse, PostToolUse and Stop with the event as JSON on
 * stdin; a hook never fails the session: every error becomes one PUT-INTERNAL line and exit code 0.
 * `cli.mjs on [folder]` and `cli.mjs off [folder]` are run by a person in a terminal to turn the
 * plugin on or off for a project; `cli.mjs status [folder]` shows what the hooks last saw (a folder
 * may also be given as `--project <folder>`); `cli.mjs hooks-config` prints the hooks configuration
 * to save for Codex. These commands and a wrong command fail with a non-zero exit code.
 */
import { readFileSync } from "node:fs";

const [major, minor] = process.versions.node.split(".").map(Number);
// AbortSignal.any, used for the request deadline, arrived in Node 20.3. Only the requests need it:
// the hooks that record what the agent writes, and that keep the user's word the user's, always run
const canRequest = major > 20 || (major === 20 && minor >= 3);
const [command, ...rest] = process.argv.slice(2);

/** Prints hook output as the JSON object Codex reads from stdout. */
const emit = (output) => {
  if (output !== null && output !== undefined) process.stdout.write(`${JSON.stringify(output)}\n`);
};

/** The project folder named on the command line, as `--project <folder>` or as the first word; undefined when none is. */
const folderArgument = () => {
  const at = rest.indexOf("--project");
  if (at !== -1) return rest[at + 1];
  return rest.find((word) => !word.startsWith("--"));
};

/** What each hook event was doing, for a failure that did not say where it happened. */
const STAGE_OF_EVENT = {
  PreToolUse: "while recording a file write",
  PostToolUse: "while recording a file write",
  Stop: "while checking the turn end",
};

/** What each command was doing. */
const STAGE_OF_COMMAND = {
  on: "while turning the plugin on",
  off: "while turning the plugin off",
  status: "while reading the status",
  "hooks-config": "while printing the hooks configuration",
};

/**
 * Words one failure for the user without the runtime's own text.
 *
 * Exists because an error's message can quote what the plugin was reading: a prompt, a path, a file,
 * a key. Only names of a bounded shape are taken from the error: its code (`ENOSPC`) or its class
 * (`SyntaxError`), where in the plugin's own files it happened, the stage the hook had reached and
 * how many requests had gone to the gateway. Called when anything fails.
 *
 * @param error - What was thrown, of any kind.
 * @param eventName - `hook_event_name` of the event being handled, empty when it was not read yet.
 * @returns The PUT-INTERNAL line, in Codex's words.
 */
const failureLine = async (error, eventName) => {
  const code = [error?.code, error?.name].find((value) => typeof value === "string" && /^[A-Z][A-Za-z0-9_]{1,40}$/.test(value)) ?? "unknown error";
  const given = typeof error?.stage === "string" && /^while [a-z ,']{3,80}$/.test(error.stage) ? error.stage : "";
  const stage = given || STAGE_OF_EVENT[eventName] || STAGE_OF_COMMAND[command] || "while reading the hook event";
  const where = /(?:lib|codex)\/[\w.-]+\.mjs:\d+:\d+/.exec(String(error?.stack ?? ""))?.[0] ?? "";
  const sent = Number.isInteger(error?.sent) && error.sent > 0 ? Math.min(error.sent, 999) : 0;
  try {
    const { message } = await import("../lib/messages.mjs");
    const { forCodex } = await import("./adapter.mjs");
    return forCodex(message("PUT-INTERNAL", { stage, code, where, sent }));
  } catch {
    // The modules that word the line are what failed: a plain line still says what failed
    return `purge-useless-tests (PUT-INTERNAL): the plugin failed ${stage} (${code}). Report this line at https://github.com/laststance/claude-plugins/issues.`;
  }
};

/** `hook_event_name` of the event being handled, once it has been read. */
let eventName = "";

try {
  if (command === "hook") {
    const { onCodexHook } = await import("./adapter.mjs");
    let input = "";
    // Decode as one stream: a character split across two chunks must stay one character
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) input += chunk;
    const event = JSON.parse(input);
    eventName = typeof event?.hook_event_name === "string" ? event.hook_event_name : "";
    const output = await onCodexHook(event, process.env, canRequest);
    // Codex wants JSON from a Stop hook that exits 0, so silence is an empty object there
    emit(output ?? (event.hook_event_name === "Stop" ? {} : null));
  } else if (command === "on" || command === "off") {
    const { setConsent } = await import("./adapter.mjs");
    const result = setConsent(command, {
      env: process.env,
      cwd: process.cwd(),
      directory: folderArgument(),
      isTerminal: process.stdin.isTTY === true && process.stdout.isTTY === true,
    });
    console.log(result.text);
    if (!result.ok) process.exitCode = 1;
  } else if (command === "status") {
    const { codexStatus } = await import("./adapter.mjs");
    console.log(codexStatus(process.env, process.cwd(), folderArgument()));
  } else if (command === "hooks-config") {
    const { hooksConfig } = await import("./adapter.mjs");
    const template = JSON.parse(readFileSync(new URL("./hooks.json", import.meta.url), "utf8"));
    console.log(JSON.stringify(hooksConfig(template), null, 2));
  } else {
    // A wrong command is a usage error: say so on stderr and fail
    console.error(`unknown command ${JSON.stringify(command ?? "")}. usage: cli.mjs hook | on [folder] | off [folder] | status [folder] | hooks-config`);
    process.exitCode = 2;
  }
} catch (error) {
  const text = await failureLine(error, eventName);
  // A hook reports through its JSON output and never fails the session; the other commands fail normally
  if (command === "hook") emit({ systemMessage: text });
  else {
    console.error(text);
    process.exitCode = 1;
  }
}
