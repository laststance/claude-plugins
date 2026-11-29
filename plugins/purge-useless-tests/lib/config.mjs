import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Name of the per-project opt-in file, read from the project root. */
export const PROJECT_FILE = ".purge-useless-tests.json";

/** The production decision route of the Vercel AI Gateway. */
export const GATEWAY_URL = "https://ai-gateway.vercel.sh/v1/decisions";

/** Environment variable that points the judge at a local fake gateway. */
export const GATEWAY_URL_ENV = "PURGE_USELESS_TESTS_GATEWAY_URL";

/** Token sent to a loopback gateway, so the configured key never leaves for a test address. */
export const LOOPBACK_TOKEN = "loopback-test-token";

/** Defaults live here because Claude Code does not pass an option's default to a hook. */
export const DEFAULTS = Object.freeze({
  model: "typesafe-ai/jev-1.14.0",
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
 * Turns the plugin options and their environment fallbacks into effective settings.
 *
 * Exists so every hook and the benchmark agree on defaults. Runs at the start of each
 * hook; called by the hook handlers in `hooks.mjs`.
 *
 * @param env - The hook's environment.
 * @returns `key` (may be empty), `model`, `cutoff` in (0, 1], `mode` (`send-back` or `report`).
 *
 * @example
 * ```js
 * readOptions({ CLAUDE_PLUGIN_OPTION_CUTOFF: "0.95" }).cutoff; // 0.95
 * ```
 */
export function readOptions(env) {
  const key = option(env, "gateway_api_key") || (env.AI_GATEWAY_API_KEY ?? "").trim();
  const model = option(env, "model") || DEFAULTS.model;
  const cutoffRaw = Number(option(env, "cutoff"));
  // An unusable cutoff falls back to the default instead of purging at an unintended bar
  const cutoff = cutoffRaw > 0 && cutoffRaw <= 1 ? cutoffRaw : DEFAULTS.cutoff;
  const mode = option(env, "mode") === "report" ? "report" : DEFAULTS.mode;
  return { key, model, cutoff, mode };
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
  return { url: GATEWAY_URL, token: key, loopback: false, ignoredOverride: override };
}

/**
 * Reads the project's opt-in file.
 *
 * Exists because source code may be sent only from a project that opted in: nothing but
 * the boolean `"enabled": true` counts. Runs at turn end; called by `onStop`.
 *
 * @param root - Absolute project root.
 * @returns `state`: `missing` (no file), `off` (valid JSON without `enabled: true`),
 *   `malformed` (with `error`) or `on` (with the `keep` globs).
 */
export function readProjectFile(root) {
  let text;
  try {
    text = readFileSync(join(root, PROJECT_FILE), "utf8");
  } catch {
    return { state: "missing", keep: [] };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { state: "malformed", keep: [], error: String(error.message) };
  }
  // Only a JSON object can carry settings
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { state: "malformed", keep: [], error: "the file must hold a JSON object" };
  }
  const keep = parsed.keep ?? [];
  // A keep list that is not a list of strings would silently protect nothing
  if (!Array.isArray(keep) || keep.some((glob) => typeof glob !== "string")) {
    return { state: "malformed", keep: [], error: '"keep" must be a list of strings' };
  }
  // Valid JSON alone grants no consent
  if (parsed.enabled !== true) return { state: "off", keep };
  return { state: "on", keep };
}
