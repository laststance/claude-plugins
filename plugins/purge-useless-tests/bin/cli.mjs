#!/usr/bin/env node
/**
 * Entry script of the purge-useless-tests plugin.
 *
 * `cli.mjs hook` is run by Claude Code for UserPromptExpansion, PreToolUse, PostToolUse,
 * PostToolUseFailure and Stop with the event as JSON on stdin; `cli.mjs status --data <dir> [--project <dir>]` is run by the
 * status command. A hook never fails the session: every error becomes one PUT-INTERNAL line and
 * exit code 0. The status command and a wrong command fail with a non-zero exit code.
 *
 * The one exception is the guard. `cli.mjs hook --guard` is what the two PreToolUse entries of
 * `hooks.json` run, with `"onFailure": "block"`. There a call that could not be judged is refused with
 * exit code 2 and one PUT-GUARD-FAILED line on stderr, and the process ends with 0 or 2 only: any
 * other exit code would be a failure that Claude Code decides on its own terms.
 */
import { isAbsolute } from "node:path";

const [major, minor] = process.versions.node.split(".").map(Number);
// AbortSignal.any, used for the request deadline, arrived in Node 20.3. Only the requests need it:
// the hooks that record what Claude writes, and that keep the user's word the user's, always run
const canRequest = major > 20 || (major === 20 && minor >= 3);
const [command, ...rest] = process.argv.slice(2);
/** Whether this run is a guard entry: whatever fails before the guard has judged the call refuses it. */
const isGuardEntry = command === "hook" && rest.includes("--guard");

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

/** What each hook event was doing, for a failure that did not say where it happened. */
const STAGE_OF_EVENT = {
  UserPromptExpansion: "while turning the plugin on or off",
  PreToolUse: "while recording a file write",
  PostToolUse: "while recording a file write",
  PostToolUseFailure: "while recording a file write",
  Stop: "while checking the turn end",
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
 * @param refused - Whether the failure refuses a tool call (the guard could not judge it).
 * @returns The PUT-GUARD-FAILED line when the call is refused, the PUT-INTERNAL line otherwise.
 */
const failureLine = async (error, eventName, refused) => {
  const code = [error?.code, error?.name].find((value) => typeof value === "string" && /^[A-Z][A-Za-z0-9_]{1,40}$/.test(value)) ?? "unknown error";
  const given = typeof error?.stage === "string" && /^while [A-Za-z ,']{3,80}$/.test(error.stage) ? error.stage : "";
  const stage = given || (refused ? "while checking the call" : STAGE_OF_EVENT[eventName]) || (command === "status" ? "while reading the status" : "while reading the hook event");
  const where = /(?:lib|bin)\/[\w.-]+\.mjs:\d+:\d+/.exec(String(error?.stack ?? ""))?.[0] ?? "";
  const sent = Number.isInteger(error?.sent) && error.sent > 0 ? Math.min(error.sent, 999) : 0;
  try {
    const { message } = await import("../lib/messages.mjs");
    return refused ? message("PUT-GUARD-FAILED", { stage, code, where }) : message("PUT-INTERNAL", { stage, code, where, sent });
  } catch {
    // The wording itself cannot be loaded: a plain line still says what failed
    return refused
      ? `purge-useless-tests (PUT-GUARD-FAILED): this call was refused, because the guard failed ${stage} (${code}). Report this line at https://github.com/laststance/claude-plugins/issues.`
      : `purge-useless-tests (PUT-INTERNAL): the plugin failed ${stage} (${code}). Report this line at https://github.com/laststance/claude-plugins/issues.`;
  }
};

/** `hook_event_name` of the event being handled, once it has been read. */
let eventName = "";
/** True until the handler of the event has been called: what fails before that (stdin, JSON, the code to load) is not the handler's. */
let isBeforeHandler = true;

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
    const { onUserPromptExpansion, onPreToolUse, onPostToolUse, onPostToolUseFailure, onStop } = await import("../lib/hooks.mjs");
    let input = "";
    // Decode as one stream: a character split across two chunks must stay one character
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) input += chunk;
    const event = JSON.parse(input);
    eventName = typeof event?.hook_event_name === "string" ? event.hook_event_name : "";
    const handlers = {
      UserPromptExpansion: onUserPromptExpansion,
      PreToolUse: onPreToolUse,
      PostToolUse: onPostToolUse,
      PostToolUseFailure: onPostToolUseFailure,
      Stop: onStop,
    };
    // A guard entry that is handed anything but the event it guards cannot judge it: the call is refused
    if (isGuardEntry && event.hook_event_name !== "PreToolUse") throw new TypeError("the guard was not given a PreToolUse event");
    const handler = handlers[event.hook_event_name];
    // An event this plugin did not ask for is ignored
    if (handler) {
      // From here a failure is the handler's own: only the handler says whether it refuses the call
      isBeforeHandler = false;
      emit(await handler(event, process.env, canRequest));
    }
  } else {
    // A wrong command is a usage error: say so on stderr and fail
    console.error(`unknown command ${JSON.stringify(command ?? "")}. usage: cli.mjs hook | cli.mjs status --data <dir> [--project <dir>]`);
    process.exitCode = 2;
  }
} catch (error) {
  // The guard fails closed: the handler says it could not judge the call, or a guard entry failed before any handler ran
  const refused = command === "hook" && (error?.refuse === true || (isGuardEntry && isBeforeHandler));
  const text = await failureLine(error, eventName, refused);
  if (refused) {
    // Exit code 2 refuses the call and shows stderr to Claude; any other code is left to Claude Code's own rule for a failed hook
    process.stderr.write(`${text}\n`);
    process.exitCode = 2;
  } else if (command === "hook") {
    // A hook reports through its JSON output and never fails the session; the status command fails normally
    emit({ systemMessage: text });
  } else {
    console.error(text);
    process.exitCode = 1;
  }
}
