import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Name of the optional per-project file, read from the project root. It can only hold the plugin back. */
export const PROJECT_FILE = ".purge-useless-tests.json";

/** Largest project file, in bytes, that is read. */
const MAX_PROJECT_FILE_BYTES = 64 * 1024;

/** Most `keep` patterns a project file may hold, and the longest of them in characters. */
const MAX_KEEP_GLOBS = 200;
const MAX_KEEP_GLOB_CHARS = 300;

/** The production decision route of the Vercel AI Gateway. */
export const GATEWAY_URL = "https://ai-gateway.vercel.sh/v1/decisions";

/** Environment variable that points the judge at a local fake gateway. */
export const GATEWAY_URL_ENV = "PURGE_USELESS_TESTS_GATEWAY_URL";

/** Token sent to a loopback gateway, so the configured key never leaves for a test address. */
export const LOOPBACK_TOKEN = "loopback-test-token";

/** Defaults live here because Claude Code does not pass an option's default to a hook. */
export const DEFAULTS = Object.freeze({
  model: "perplexity/pplx-decider-v1.3",
  cutoff: 0.9,
  mode: "send-back",
});

/**
 * Reads one plugin option from the environment, whatever letter case the host used.
 *
 * Claude Code 2.1.332 passes an option as `CLAUDE_PLUGIN_OPTION_<KEY UPPERCASED>`;
 * the lookup ignores case so a later change of that rule does not silently drop the option.
 * Called by {@link readOptions}.
 *
 * @param env - The hook's environment.
 * @param key - Option key as written in `plugin.json`, for example `gateway_api_key`.
 * @returns The trimmed value, or an empty string when the option is not configured.
 */
function option(env, key) {
  const wanted = `claude_plugin_option_${key}`.toLowerCase();
  for (const [name, value] of Object.entries(env)) {
    // First environment name that matches without regard to case wins
    if (name.toLowerCase() === wanted && typeof value === "string") return value.trim();
  }
  return "";
}

/**
 * Turns a gateway key into the short stand-in that is stored in its place.
 *
 * Exists so the plugin can tell that the key in use is not the one the user turned a project on with
 * ({@link readOptions} names where it came from) without ever keeping the key: only the first twelve
 * hexadecimal characters of its SHA-256 digest are kept, which say nothing the key could be read from.
 * Called when the on command is typed and at every turn end.
 *
 * @param key - The gateway key, trimmed; empty when none is set.
 * @returns Twelve lowercase hexadecimal characters, or null when no key is set.
 *
 * @example
 * ```js
 * keyFingerprint("abc"); // "ba7816bf8f01"
 * keyFingerprint(""); // null
 * ```
 */
export function keyFingerprint(key) {
  return key === "" ? null : createHash("sha256").update(key).digest("hex").slice(0, 12);
}

/**
 * Turns the plugin options and their environment fallbacks into effective settings.
 *
 * Exists so every hook and the benchmark agree on defaults. Runs at the start of each
 * hook; called by the hook handlers in `hooks.mjs`.
 *
 * @param env - The hook's environment.
 * @returns `key` (may be empty) and `keySource` (`option` for the plugin option `gateway_api_key`,
 *   `environment` for `AI_GATEWAY_API_KEY`, `none` when no key is set), `model`, `cutoff` in (0, 1],
 *   `mode` (`send-back` or `report`) and `unknownMode`, the configured mode when it is neither word
 *   (empty otherwise).
 *
 * @example
 * ```js
 * readOptions({ CLAUDE_PLUGIN_OPTION_CUTOFF: "0.95" }).cutoff; // 0.95
 * ```
 */
export function readOptions(env) {
  const fromOption = option(env, "gateway_api_key");
  const fromEnvironment = (env.AI_GATEWAY_API_KEY ?? "").trim();
  // The option goes first; the variable is read only while the option is empty
  const key = fromOption || fromEnvironment;
  const keySource = fromOption ? "option" : fromEnvironment ? "environment" : "none";
  const model = option(env, "model") || DEFAULTS.model;
  const cutoffRaw = Number(option(env, "cutoff"));
  // An unusable cutoff falls back to the default instead of purging at an unintended bar
  const cutoff = cutoffRaw > 0 && cutoffRaw <= 1 ? cutoffRaw : DEFAULTS.cutoff;
  const wanted = option(env, "mode");
  const known = wanted === "" ? DEFAULTS.mode : wanted.toLowerCase();
  // A word this code does not know was meant to change something: it never asks for a deletion
  const isKnown = known === "send-back" || known === "report";
  return { key, keySource, model, cutoff, mode: isKnown ? known : "report", unknownMode: isKnown ? "" : wanted.slice(0, 40) };
}

/**
 * Decides where judge requests go and which token they carry.
 *
 * Exists because permission to use the configured key covers the production gateway only:
 * an address override is honoured for a loopback host alone, and then a dummy token is sent.
 * Runs at turn end; called by `onStop`.
 *
 * @param env - The hook's environment.
 * @param key - The configured gateway key (may be empty).
 * @returns `url` and `token` to use, `loopback` when a local override is active, and
 *   `ignoredOverride` holding an override address that was refused.
 */
export function resolveGateway(env, key) {
  const override = (env[GATEWAY_URL_ENV] ?? "").trim();
  // No override: production address with the configured key
  if (!override) return { url: GATEWAY_URL, token: key, loopback: false, ignoredOverride: "" };
  let host = "";
  try {
    host = new URL(override).hostname;
  } catch {
    host = "";
  }
  // Loopback override: local fake gateway, never the real key
  if (host === "127.0.0.1" || host === "localhost" || host === "[::1]") {
    return { url: override, token: LOOPBACK_TOKEN, loopback: true, ignoredOverride: "" };
  }
  // Only the origin is kept for display: a pasted address may carry a credential
  let shown = "an address that is not a URL";
  try {
    shown = new URL(override).origin;
  } catch {
    // Not a URL at all: nothing safe to show
  }
  return { url: GATEWAY_URL, token: key, loopback: false, ignoredOverride: shown };
}

/**
 * Reads the project's own file.
 *
 * Exists so a project can protect test files (`keep`) or refuse the plugin altogether
 * (`"enabled": false`). It can never turn the plugin on: that is the user's own word, kept
 * outside the project ({@link readConsent}), so it makes no difference who wrote this file.
 * Runs at turn end and before every request; called by `onStop` and `status`.
 *
 * @param root - Absolute project root.
 * @returns `state`: `none` (no file), `ok`, `off` (it says `"enabled": false`) or `malformed`
 *   (with `error`; nothing may be checked then, as for an `enabled` or a `keep` of the wrong kind,
 *   `null` included); and the `keep` globs.
 */
export function readProjectFile(root) {
  const file = join(root, PROJECT_FILE);
  const malformed = (error) => ({ state: "malformed", keep: [], error });
  let text;
  try {
    const stats = lstatSync(file);
    // A link or a directory in the file's place protects nothing anyone can rely on
    if (!stats.isFile()) return malformed("it must be a regular file, not a link");
    // Read at every turn end, so a huge file would cost every turn
    if (stats.size > MAX_PROJECT_FILE_BYTES) return malformed("it is larger than 64 KB");
    text = readFileSync(file, "utf8");
  } catch (error) {
    // No file protects nothing; a file that cannot be read may protect something
    return error.code === "ENOENT" ? { state: "none", keep: [] } : malformed("it cannot be read");
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return malformed("it is not valid JSON");
  }
  // Only a JSON object can carry settings
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return malformed("the file must hold a JSON object");
  // Absent means no patterns; an explicit `null` is a value of the wrong kind, not a default
  const keep = Object.hasOwn(parsed, "keep") ? parsed.keep : [];
  // A keep list that is not a list of strings would silently protect nothing
  if (!Array.isArray(keep) || keep.some((glob) => typeof glob !== "string")) return malformed('"keep" must be a list of strings');
  // Every pattern is compared with every new test file at every turn end
  if (keep.length > MAX_KEEP_GLOBS || keep.some((glob) => glob.length > MAX_KEEP_GLOB_CHARS)) {
    return malformed(`"keep" may hold ${MAX_KEEP_GLOBS} patterns of ${MAX_KEEP_GLOB_CHARS} characters at most`);
  }
  // Only `**`, `*` and `?` are understood; another pattern would silently protect nothing
  if (keep.some((glob) => /[{}[\]!]/.test(glob))) return malformed('"keep" globs may use only **, * and ?');
  // A pattern starts at the project root and names no place outside it, so these spellings would match
  // no file: an anchored path, a parent directory, a Windows separator
  if (keep.some((glob) => glob.startsWith("/") || glob.includes("\\") || /(?:^|\/)\.\.(?:\/|$)/.test(glob))) {
    return malformed('"keep" patterns start at the project root: no leading /, no .. part and no backslash');
  }
  // `.` and `./` stand for the root itself, which no file path starts with
  if (keep.some((glob) => /^(?:\.\/?)?$/.test(glob))) return malformed('"keep" patterns must not be empty');
  // `"enabled": "false"` or `null` may mean a refusal or an oversight: a value that is no boolean is reported, not guessed
  if (Object.hasOwn(parsed, "enabled") && typeof parsed.enabled !== "boolean") return malformed('"enabled" must be true or false');
  return { state: parsed.enabled === false ? "off" : "ok", keep };
}
