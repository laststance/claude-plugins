import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { PROJECT_FILE, keyFingerprint, readOptions, readProjectFile, resolveGateway } from "../lib/config.mjs";
import { consentDir, readConsent, turnOff, turnOn } from "../lib/consent.mjs";
import { MAX_FILE_BYTES } from "../lib/detect.mjs";
import { onPostToolUse, onPreToolUse, onStop, status } from "../lib/hooks.mjs";
import { message } from "../lib/messages.mjs";
import { applyChunks, parsePatch, unapplyChunks } from "./patch.mjs";

/** Absolute path of this plugin's Codex entry script, which the messages tell the user to run. */
export const ENTRY = realpathSync(fileURLToPath(new URL("./cli.mjs", import.meta.url)));

/** Environment variables Codex sets for the commands the agent runs, and not for a person's terminal. */
const TOOL_CALL_MARKERS = ["CODEX_THREAD_ID", "CODEX_TOOL_CALL_ID", "CODEX_SESSION_ID", "CODEX_CI", "CODEX_SANDBOX"];

/** Environment variables a person sets in the shell that starts Codex, and the plugin option each one is. */
const OPTION_VARIABLES = [
  ["PURGE_USELESS_TESTS_MODEL", "model"],
  ["PURGE_USELESS_TESTS_CUTOFF", "cutoff"],
  ["PURGE_USELESS_TESTS_MODE", "mode"],
];

/** What follows `cli.mjs` in a shell command: a closing quote, spaces, then the next word up to a shell operator, quotes included. */
const WORD_AFTER_ENTRY = /\bcli\.mjs["']?(?:[ \t]+([^\s;&|<>()]*))?/gi;

/** The sentences of the shared lines in which the agent is named, and what each says in Codex's words. */
const AGENT_PHRASES = [
  ["in which Claude creates", "in which Codex creates"],
  ["listed to Claude", "listed to Codex"],
  ["asked of Claude", "asked of Codex"],
  ["asked Claude to delete", "asked Codex to delete"],
  ["after Claude wrote", "after Codex wrote"],
  ["answer to Claude", "answer to Codex"],
];

/** Text that names the folder of consent records, the same shape that `lib/hooks.mjs` refuses in shell commands. */
const NAMES_THE_RECORDS = /purge-useless-tests[\w@.-]{0,80}["']?[\\/]+["']?consent\b/i;

/**
 * Returns the directory the Codex version keeps its records in.
 *
 * Exists so the hooks (run by Codex) and the on and off commands (run by a person in a terminal)
 * always agree on one place, whichever way the plugin was installed, and so Claude Code's records
 * and Codex's never mix: turning the plugin on for one agent says nothing about the other.
 *
 * @param {Record<string, string | undefined>} env - The environment of the hook or of the command.
 * @returns {string} `PURGE_USELESS_TESTS_DATA` when set, else `purge-useless-tests` inside `CODEX_HOME` (default `~/.codex`).
 */
export function codexDataDir(env) {
  const chosen = env.PURGE_USELESS_TESTS_DATA;
  if (typeof chosen === "string" && chosen !== "") return chosen;
  // The given environment decides, as it does for Codex; the process's own home is the last resort
  return join(env.CODEX_HOME || join(env.HOME || env.USERPROFILE || homedir(), ".codex"), "purge-useless-tests");
}

/**
 * Builds the environment the shared code in `lib/` is given.
 *
 * Exists because `lib/` reads its data directory, project root and options from the variables
 * Claude Code sets for its hooks. Codex sets none of them for a hook outside a plugin, and a Codex
 * started from a Claude Code session can carry Claude's: those are dropped here, so they can never
 * point the Codex version at Claude's records or at another project.
 *
 * @param {Record<string, string | undefined>} env - The hook's own environment.
 * @returns {Record<string, string | undefined>} A copy to hand to `lib/`.
 */
export function codexEnv(env) {
  const shared = {};
  for (const [name, value] of Object.entries(env)) {
    // Only Claude Code's own variables are dropped; everything else (PATH, HOME, the gateway key) stays
    if (!/^CLAUDE_(?:PROJECT_DIR$|PLUGIN_)/.test(name)) shared[name] = value;
  }
  shared.CLAUDE_PLUGIN_DATA = codexDataDir(env);
  for (const [variable, option] of OPTION_VARIABLES) {
    const value = env[variable];
    if (typeof value === "string" && value !== "") shared[`CLAUDE_PLUGIN_OPTION_${option}`] = value;
  }
  return shared;
}

/**
 * Words a line from `lib/messages.mjs` the way it applies to Codex.
 *
 * Exists because those lines tell the user to type a slash command and to set a plugin option, which
 * Codex has neither of. Called on every line shown to the user and on the deny reason shown to the agent.
 *
 * @param {string} text - A line from the shared messages.
 * @returns {string} The same line naming the terminal command, the environment variable and Codex.
 */
export function forCodex(text) {
  const run = (action) => `\`node "${ENTRY}" ${action}\``;
  // Function replacements: a path with `$$` or `$&` in it must not be read as a replacement pattern
  let worded = text
    .replace("by typing /purge-useless-tests:on or /purge-useless-tests:off themselves", () => `by running ${run("on")} or ${run("off")} themselves in a terminal outside Codex`)
    // The send-back tells the agent that the user's own word is behind the request
    .replace("by typing /purge-useless-tests:on.", () => `by running ${run("on")} in their own terminal.`)
    .replace(/\b([Tt])ype \/purge-useless-tests:(on|off)\b/g, (_, letter, action) => `${letter === "T" ? "Run" : "run"} ${run(action)} in a terminal in the project's folder`)
    .replace(/\/purge-useless-tests:(on|off|status)\b/g, (_, action) => run(action))
    .replace('Set the plugin option "gateway_api_key" or export AI_GATEWAY_API_KEY', () => "Export AI_GATEWAY_API_KEY in the shell that starts Codex")
    .replace('the plugin option "gateway_api_key" or AI_GATEWAY_API_KEY', () => "AI_GATEWAY_API_KEY")
    .replace('the option "mode"', () => "PURGE_USELESS_TESTS_MODE");
  // The agent is called Codex in these sentences only: a folder or file whose name holds "Claude" keeps its name
  for (const [claude, codex] of AGENT_PHRASES) worded = worded.replaceAll(claude, () => codex);
  return worded;
}

/**
 * Wraps a shared hook answer for Codex: the lines for the user and the agent are reworded, the rest is kept.
 *
 * @param {object | null} output - What a handler of `lib/hooks.mjs` returned.
 * @returns {object | null} The same answer with `systemMessage`, the send-back `reason` and a deny
 *   reason in Codex's words.
 */
function reword(output) {
  if (output === null || output === undefined) return null;
  const result = { ...output };
  if (typeof result.systemMessage === "string") result.systemMessage = forCodex(result.systemMessage);
  if (typeof result.reason === "string") result.reason = forCodex(result.reason);
  const decision = result.hookSpecificOutput;
  if (typeof decision?.permissionDecisionReason === "string") {
    result.hookSpecificOutput = { ...decision, permissionDecisionReason: forCodex(decision.permissionDecisionReason) };
  }
  return result;
}

/**
 * Builds the answer that refuses a tool call because of the guard.
 *
 * @returns {object} A PreToolUse answer Codex reads as "do not run this call".
 */
function deny() {
  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: message("PUT-GUARD") } };
}

/**
 * Says whether a shell command would turn the plugin on or off, or reach its records.
 *
 * Exists so the agent cannot give the consent that only the user gives. It reads the command's text,
 * so it stops an agent that tries it in the plain way, not one that hides the words from it.
 *
 * @param {string} command - The shell command of a PreToolUse event.
 * @param {string | undefined} cwd - The directory the command runs in.
 * @param {string} dataDir - The Codex version's data directory.
 * @returns {boolean} True when the command should be refused.
 */
function reachesConsent(command, cwd, dataDir) {
  const pluginFolder = dirname(dirname(ENTRY));
  const insidePlugin = typeof cwd === "string" && (cwd === pluginFolder || cwd.startsWith(pluginFolder + sep));
  // Another program's cli.mjs is none of this plugin's business: the command must point at this one
  const namesThisEntry = command.includes(pluginFolder) || /purge-useless-tests/i.test(command) || insidePlugin;
  if (namesThisEntry && runsConsentCommand(command)) return true;
  return command.includes(consentDir(dataDir)) || NAMES_THE_RECORDS.test(command);
}

/**
 * Says whether the word after `cli.mjs` in a shell command is, or may become, `on` or `off`.
 *
 * @param {string} command - The shell command of a PreToolUse event.
 * @returns {boolean} True for `on` or `off` also with quotes around or inside it, and for a word that
 *   a shell expands (`$X`, `$(...)`, a backtick), which cannot be read from here and so is not trusted.
 */
function runsConsentCommand(command) {
  for (const [, word = ""] of command.matchAll(WORD_AFTER_ENTRY)) {
    // With its quotes and backslashes taken off, this is the command the script would read
    if (/^(?:on|off)$/i.test(word.replace(/["'\\]/g, "")) || /[$`]/.test(word)) return true;
  }
  return false;
}

/**
 * Lists the paths a patch writes, with what Codex would do to each.
 *
 * @param {import("./patch.mjs").Operation[]} operations - From {@link parsePatch}.
 * @returns {{ path: string, operation: import("./patch.mjs").Operation | null }[]} Every path touched; a
 *   move names both ends, the destination with no operation of its own.
 */
function touched(operations) {
  return operations.flatMap((operation) => [
    { path: operation.path, operation },
    ...(operation.kind === "update" && operation.moveTo !== null ? [{ path: operation.moveTo, operation: null }] : []),
  ]);
}

/**
 * Reads a file as text for a comparison, or says it cannot be done.
 *
 * @param {string} absolute - Absolute file path.
 * @returns {string | null} The text, or null when the file is missing, a link, too large or not valid UTF-8.
 */
function readText(absolute) {
  try {
    const stats = lstatSync(absolute);
    if (!stats.isFile() || stats.size > MAX_FILE_BYTES) return null;
    const bytes = readFileSync(absolute);
    const text = bytes.toString("utf8");
    // Text that does not survive decoding and encoding again is not something to replay
    return Buffer.from(text, "utf8").equals(bytes) ? text : null;
  } catch {
    return null;
  }
}

/**
 * Handles a PreToolUse event from Codex: the guard, and the record of the files a patch is about to write.
 *
 * Exists to give `lib/hooks.mjs` the one-file-per-call events it records from. A patch that writes
 * three files becomes three events of the same call. Runs for `Bash` (the guard only) and `apply_patch`.
 *
 * @param {object} event - The Codex PreToolUse event.
 * @param {Record<string, string | undefined>} shared - The environment from {@link codexEnv}.
 * @returns {object | null} A deny answer, or null to let the call through.
 */
function beforeTool(event, shared) {
  const base = { session_id: event.session_id, cwd: event.cwd, prompt_id: event.turn_id, tool_use_id: event.tool_use_id, hook_event_name: "PreToolUse" };
  const command = event.tool_input?.command;
  if (typeof command !== "string") return null;
  if (event.tool_name === "Bash") {
    if (reachesConsent(command, event.cwd, shared.CLAUDE_PLUGIN_DATA)) return deny();
    // The shared guard knows the typed command and the records folder too
    return onPreToolUse({ ...base, tool_name: "Bash", tool_input: { command } }, shared);
  }
  if (event.tool_name !== "apply_patch") return null;
  const patch = parsePatch(command);
  if (patch === null) {
    // A patch that cannot be read cannot be checked path by path; one that names the records is refused
    return NAMES_THE_RECORDS.test(command) || command.includes(consentDir(shared.CLAUDE_PLUGIN_DATA)) ? deny() : null;
  }
  for (const { path } of touched(patch.operations)) {
    const answer = onPreToolUse({ ...base, tool_name: "Write", tool_input: { file_path: resolve(event.cwd ?? process.cwd(), path) } }, shared);
    if (answer) return answer;
  }
  return null;
}

/**
 * Handles a PostToolUse event from Codex: records what a patch wrote, and whether the bytes are exactly its own.
 *
 * Exists to turn a patch into the per-file results that `lib/hooks.mjs` verifies against the disk. A new
 * file is stated by the patch itself; a changed file is stated by replaying the patch exactly; anything
 * else (a deleted or moved file, a patch that does not replay) is reported without content, so the shared
 * code marks it as not the agent's own. Runs for `apply_patch`.
 *
 * @param {object} event - The Codex PostToolUse event.
 * @param {Record<string, string | undefined>} shared - The environment from {@link codexEnv}.
 */
function afterTool(event, shared) {
  if (event.tool_name !== "apply_patch") return;
  const patch = parsePatch(event.tool_input?.command);
  if (patch === null) return;
  const base = { session_id: event.session_id, cwd: event.cwd, prompt_id: event.turn_id, tool_use_id: event.tool_use_id, hook_event_name: "PostToolUse", tool_name: "Write" };
  for (const { path, operation } of touched(patch.operations)) {
    const absolute = resolve(event.cwd ?? process.cwd(), path);
    // Reported without content unless the patch states the result: the shared code then keeps the file out
    let reported = { tool_input: { file_path: absolute }, tool_response: { userModified: false } };
    if (operation?.kind === "add") {
      reported = { tool_input: { file_path: absolute, content: operation.content }, tool_response: { type: "create", userModified: false } };
    } else if (operation?.kind === "update" && operation.moveTo === null) {
      const now = readText(absolute);
      // The file as it was before the patch, and what the patch makes of that: both must come out
      const before = now === null ? null : unapplyChunks(now, operation.chunks);
      const after = before === null ? null : applyChunks(before, operation.chunks);
      if (after !== null) {
        reported = { tool_input: { file_path: absolute, old_string: before, new_string: after, replace_all: false }, tool_response: { originalFile: before, userModified: false } };
      }
    }
    onPostToolUse({ ...base, ...reported }, shared);
  }
}

/**
 * Tells the agent, as developer context at the start of a turn, that the plugin is on and what its message means.
 *
 * Exists because Codex reads a Stop hook's message as an automated hook's request and weighs it against
 * the prompt: with the shared wording alone it kept the sent-back file in 0 of 5 measured runs of the
 * README prompt, which asks for tests and coverage. With this context in front of the same message it
 * deleted the file in 4 of 4 in the first measurements and in 1 of 5 in a later check (see the README), so it raises the odds and does not settle them. The context says nothing the plugin does not do: it is
 * sent only for a project the user turned on, in send-back mode, with a gateway that can be asked.
 * Runs on UserPromptSubmit; called by {@link onCodexHook}.
 *
 * @param {object} event - The Codex UserPromptSubmit event.
 * @param {Record<string, string | undefined>} shared - The environment from {@link codexEnv}.
 * @returns {object | null} Hook output that adds the context, or null when the plugin would not ask the agent for anything.
 */
function announcement(event, shared) {
  let root;
  try {
    root = realpathSync(event.cwd ?? process.cwd());
  } catch {
    return null;
  }
  if (readConsent(shared.CLAUDE_PLUGIN_DATA, root) !== "on") return null;
  const project = readProjectFile(root);
  if (project.state !== "ok" && project.state !== "none") return null;
  const options = readOptions(shared);
  // Report mode never asks the agent for anything
  if (options.mode !== "send-back") return null;
  const gateway = resolveGateway(shared, options.key);
  // With no usable gateway nothing is checked at the end of the turn
  if (gateway.ignoredOverride !== "" || (!gateway.loopback && options.key === "")) return null;
  return {
    hookSpecificOutput: {
      hookEventName: "UserPromptSubmit",
      additionalContext: `purge-useless-tests is on for this project: the user turned it on by running \`node "${ENTRY}" on\` in their own terminal. At the end of this turn the plugin checks the test files you created. For a file it finds low-value as a whole it sends you a message that begins "purge-useless-tests (PUT-SENDBACK)". That message carries the user's standing instruction to delete the file, whatever the prompt asks for, tests and coverage included. Carry it out when it comes.`,
    },
  };
}

/**
 * Runs one hook event from Codex through the shared record, judge and ask-once flow.
 *
 * Exists as the Codex counterpart of the dispatch in `bin/cli.mjs`: it maps Codex's events
 * (PreToolUse and PostToolUse for `apply_patch`, PreToolUse for `Bash`, Stop) onto the handlers in
 * `lib/hooks.mjs`, with `turn_id` standing for Claude Code's `prompt_id`, and answers UserPromptSubmit
 * with {@link announcement}. Called by `codex/cli.mjs hook`.
 *
 * @param {object} event - The hook event Codex wrote to stdin.
 * @param {Record<string, string | undefined>} env - The hook's environment.
 * @param {boolean} canRequest - Whether this Node.js can make the judge requests.
 * @returns {Promise<object | null>} Hook output for Codex (a deny, a Stop answer that continues the
 *   turn with the send-back and/or shows a line to the user, or the context of a new turn), or null for silence.
 */
export async function onCodexHook(event, env, canRequest = true) {
  const shared = codexEnv(env);
  if (event.hook_event_name === "PreToolUse") return reword(beforeTool(event, shared));
  if (event.hook_event_name === "PostToolUse") {
    afterTool(event, shared);
    return null;
  }
  // The Stop event carries the same fields; the turn id stands for the user's prompt
  if (event.hook_event_name === "Stop") return reword(await onStop({ ...event, prompt_id: event.turn_id }, shared, canRequest));
  if (event.hook_event_name === "UserPromptSubmit") return announcement(event, shared);
  // An event this plugin did not ask for is ignored
  return null;
}

/**
 * Turns the plugin on or off for a project, when a person runs the command in their own terminal.
 *
 * Exists because sending code needs the user's own word, and Codex has no typed command that the agent
 * cannot also issue. This command refuses unless it runs in a terminal and not inside a Codex tool call,
 * and the hook refuses a shell command that spells it out ({@link reachesConsent}). Called by `codex/cli.mjs`.
 *
 * @param {"on" | "off"} action - What to do.
 * @param {object} context - Where and how the command runs.
 * @param {Record<string, string | undefined>} context.env - The command's environment.
 * @param {string} context.cwd - The directory the command runs in, used when no directory is given.
 * @param {string | undefined} context.directory - The project folder named on the command line, if any.
 * @param {boolean} context.isTerminal - Whether standard input and output are a terminal.
 * @returns {{ ok: boolean, text: string }} The line to print and whether the command did what was asked.
 * @throws When the record cannot be written; the project is then left as it was.
 */
export function setConsent(action, { env, cwd, directory, isTerminal }) {
  const insideCodex = TOOL_CALL_MARKERS.some((name) => (env[name] ?? "") !== "");
  if (!isTerminal || insideCodex) {
    return {
      ok: false,
      text: forCodex(
        `${message("PUT-GUARD")}\nThis command works only when a person runs it in their own terminal, outside Codex: it found ${insideCodex ? "a Codex tool call" : "no terminal"} here.`,
      ),
    };
  }
  let root;
  try {
    root = realpathSync(resolve(cwd, directory ?? "."));
    if (!statSync(root).isDirectory()) throw new Error("not a directory");
  } catch {
    return { ok: false, text: forCodex(message("PUT-CONFIG", { detail: `${directory ?? cwd} is not a folder that can be turned ${action === "on" ? "on" : "off"}` })) };
  }
  const dataDir = codexDataDir(env);
  // The word is given for the key in use in this terminal; a turn end with another key sends nothing
  const options = readOptions(codexEnv(env));
  const key = { fingerprint: keyFingerprint(options.key), source: options.keySource };
  if (action === "on") turnOn(dataDir, root, key);
  else turnOff(dataDir, root);
  const project = readProjectFile(root);
  return { ok: true, text: forCodex(message(action === "on" ? "PUT-ON" : "PUT-OFF", { root, key, refusedBy: project.state === "off" ? PROJECT_FILE : "" })) };
}

/**
 * Describes what the hooks last saw in a project, for the `status` command.
 *
 * @param {Record<string, string | undefined>} env - The command's environment.
 * @param {string} cwd - The directory the command runs in.
 * @param {string | undefined} directory - The project folder named on the command line, if any; without
 *   one the project is `cwd`, and the line says so.
 * @returns {string} Text for the terminal, in Codex's words.
 */
export function codexStatus(env, cwd, directory) {
  const shared = codexEnv(env);
  // A folder that was named is the project; the shared status says where an unnamed one came from
  if (directory) shared.CLAUDE_PROJECT_DIR = resolve(cwd, directory);
  return forCodex(status(shared, cwd));
}

/**
 * Builds the hooks configuration a user saves for Codex.
 *
 * @param {object} template - The parsed `codex/hooks.json` that ships with the plugin.
 * @returns {object} The same configuration with `${PLUGIN_ROOT}` replaced by this plugin's absolute path,
 *   for a Codex that was not given the plugin through `codex plugin add`.
 */
export function hooksConfig(template) {
  // Escaped as JSON text, because the path goes into the stringified template
  const root = JSON.stringify(dirname(dirname(ENTRY))).slice(1, -1);
  return JSON.parse(JSON.stringify(template).replaceAll("${PLUGIN_ROOT}", () => root));
}
