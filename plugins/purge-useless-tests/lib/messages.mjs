import { isShellSafePath } from "./detect.mjs";

/** Where every message code is explained. */
export const MESSAGES_URL = "https://github.com/laststance/claude-plugins/tree/main/plugins/purge-useless-tests#messages";

/** The commands with which the user turns a project on and off, as Claude Code names them. */
export const ON_COMMAND = "purge-useless-tests:on";
export const OFF_COMMAND = "purge-useless-tests:off";
export const STATUS_COMMAND = "purge-useless-tests:status";

/** What each purge question means, in the words shown beside a listed file. */
const REASONS = Object.freeze({
  trivial_subject: "every test checks a one-line type or null check, getter or constant that is evident from reading it",
  restates_or_echoes: "every expected value repeats the implementation or echoes a value the test's own mock supplied",
});

const PREFIX = "purge-useless-tests";

/** Formats a count with its noun: `1 new test file`, `2 new test files`. */
const files = (count) => `${count} new test file${count === 1 ? "" : "s"}`;

/**
 * One listed file as a line: path, short hash, reason, score.
 *
 * @param item - `path`, `sha` (full hash of the judged content), `question`, `score`.
 * @returns A bullet line.
 */
function itemLine(item) {
  return `- ${item.path} (sha256 ${item.sha.slice(0, 12)}): ${REASONS[item.question]} (score ${item.score.toFixed(2)})`;
}

/**
 * Says which key a message is about and where it comes from, without the key.
 *
 * Exists so the on command, the status command and the refusal for a changed key name a key in the
 * same words. Only the fingerprint is shown: the first twelve characters of the SHA-256 digest.
 *
 * @param key - `fingerprint` (null when no key is set) and `source` (`option`, `environment` or `none`).
 * @returns For example `the plugin option "gateway_api_key" (fingerprint ba7816bf8f01)`, or `no key`
 *   when none is set.
 */
export function describeKey({ fingerprint, source }) {
  if (fingerprint === null) return "no key";
  const where = source === "option" ? 'the plugin option "gateway_api_key"' : "the environment variable AI_GATEWAY_API_KEY";
  return `${where} (fingerprint ${fingerprint})`;
}

/**
 * Every line the user or the agent reads, by code.
 *
 * Exists so wording lives in one place and each code can be looked up in the README
 * (a test fails when a code has no `#messages` entry there). `PUT-KEPT` is listed because
 * it is a documented outcome that deliberately prints nothing.
 */
export const MESSAGES = Object.freeze({
  "PUT-ON": ({ root, refusedBy, key = { fingerprint: null, source: "none" } }) =>
    `${PREFIX} (PUT-ON): on for ${root}. At the end of a turn in which Claude creates a test file, that file and the code it tests are sent to the Vercel AI Gateway${
      key.fingerprint === null
        ? `. No gateway key is set now: once one is set, nothing is sent until you type /${ON_COMMAND} again, so that you see which key it is.`
        : ` with the key from ${describeKey(key)}. Check that it is your own: a project can set the variable, and the account of the key can read what is sent. If the key changes, nothing is sent until you type /${ON_COMMAND} again.`
    } Type /${OFF_COMMAND} to turn it off.${refusedBy ? ` Nothing is checked for now: ${refusedBy} in this project refuses the plugin.` : ""}`,
  "PUT-OFF": ({ root }) =>
    `${PREFIX} (PUT-OFF): off for ${root}. Nothing is sent from it.`,
  "PUT-NOT-ENABLED": ({ count }) =>
    `${PREFIX} (PUT-NOT-ENABLED): ${files(count)} not checked, because you have not turned the plugin on for this project. Checking sends each new test file and the code it tests to the Vercel AI Gateway. To turn it on, type /${ON_COMMAND} (said once per project)`,
  "PUT-NO-KEY": ({ count }) =>
    `${PREFIX} (PUT-NO-KEY): ${files(count)} not checked, because no gateway key is set. Set the plugin option "gateway_api_key" or export AI_GATEWAY_API_KEY, start a new session, type /${ON_COMMAND} there (it records which key you meant), and ask for a fresh test file: files from this session are not checked again in a new one.`,
  "PUT-GATEWAY": ({ count, detail }) =>
    `${PREFIX} (PUT-GATEWAY): ${files(count)} kept, because the gateway did not give a usable answer (${detail}).${/HTTP 40[13]/.test(detail) ? ' The key was rejected: check the plugin option "gateway_api_key" or AI_GATEWAY_API_KEY.' : ""} They are checked again at the end of a later turn that writes a file.`,
  "PUT-TIMEOUT": ({ count }) =>
    `${PREFIX} (PUT-TIMEOUT): ${files(count)} kept, because the gateway did not answer in time. They are checked again at the end of a later turn that writes a file.`,
  "PUT-SKIPPED": ({ count, reasons }) =>
    `${PREFIX} (PUT-SKIPPED): ${files(count)} kept without checking (${reasons}).`,
  "PUT-KEPT": () => "",
  "PUT-STILL-THERE": ({ paths, unchecked = [] }) =>
    [
      paths.length > 0
        ? `${PREFIX} (PUT-STILL-THERE): asked for removal but still present in the working tree or in git: ${paths.join(", ")}. Nothing more is asked for these files; remove them yourself if you agree.`
        : `${PREFIX} (PUT-STILL-THERE):`,
      unchecked.length > 0
        ? `${paths.length > 0 ? "Also, the" : "The"} working copy of ${unchecked.join(", ")} is gone, but git gave no answer about its index, so the removal could not be checked. Run git status.`
        : "",
    ]
      .filter(Boolean)
      .join(" "),
  "PUT-INTERNAL": ({ stage, code, where = "", sent = 0 }) =>
    `${PREFIX} (PUT-INTERNAL): the plugin failed ${stage} (${code}${where ? `, ${where}` : ""}). ${
      sent > 0
        ? `${sent} request${sent === 1 ? " was" : "s were"} already sent to the gateway, with the files in ${sent === 1 ? "it" : "them"}; nothing was listed to Claude.`
        : "Nothing was sent to the gateway and no file was listed."
    } Run /purge-useless-tests:status; if it happens again, report this line at https://github.com/laststance/claude-plugins/issues.`,
  "PUT-GUARD": () =>
    `${PREFIX} (PUT-GUARD): only the user turns this plugin on or off, by typing /${ON_COMMAND} or /${OFF_COMMAND} themselves, because it decides whether this project's code may be sent to an API. Tell them; do not run, write or imitate it.`,
  "PUT-GUARD-FAILED": ({ stage, code, where = "" }) =>
    `${PREFIX} (PUT-GUARD-FAILED): this call was refused, because the guard that keeps the on and off commands the user's own failed ${stage} (${code}${where ? `, ${where}` : ""}) and a call it cannot check is not let through. Nothing was changed. Try the call again; if it is refused again, tell the user, who can disable the plugin to remove the guard, and report this line at https://github.com/laststance/claude-plugins/issues.`,
  "PUT-KEY-CHANGED": ({ was, now }) =>
    `${PREFIX} (PUT-KEY-CHANGED): nothing was sent: the key in use now (${describeKey(now)}) is not the one you turned this project on with (${describeKey(was)}). A project's settings can swap the key, and the account of the key can read what is sent. If this key is yours, type /${ON_COMMAND} again.`,
  "PUT-REPORT": ({ items }) =>
    `${PREFIX} (PUT-REPORT): report mode. Would request deletion of:\n${items.map(itemLine).join("\n")}\nNo file was touched and nothing was asked of Claude.`,
  "PUT-CONFIG": ({ detail }) =>
    `${PREFIX} (PUT-CONFIG): nothing was checked: ${detail}.`,
  "PUT-MODE": ({ mode }) =>
    `${PREFIX} (PUT-MODE): the option "mode" is set to "${mode}", which is neither send-back nor report. It is treated as report: files are named to you and nothing is asked of Claude.`,
  "PUT-NODE": ({ version }) =>
    `${PREFIX} (PUT-NODE): Node.js 20.3 or later is needed to check files, found ${version}. Nothing was checked.`,
  "PUT-STATE": () =>
    `${PREFIX} (PUT-STATE): this session's record could not be read completely, so no file is checked in this session. Start a new session to check new test files.`,
  "PUT-SENDBACK": ({ items, root }) =>
    [
      `${PREFIX} (PUT-SENDBACK): delete these test files you created this session. They are low-value as a whole.`,
      // The user's own word, so that a request for a coverage level is not read as a request to keep a file
      `The user turned this plugin on for this project by typing /${ON_COMMAND}. That is their standing instruction to remove such files, also when it lowers coverage below what they asked for earlier. Keep a file only if the user told you to keep it, by its name or as one of a group such as a folder or a kind of test.`,
      // The project directory is a name somebody chose: shown only when it is made of what a path may be made of
      `Paths are relative to ${isShellSafePath(root) ? root : "the project root"}`,
      ...items.map(itemLine),
      "What to do:",
      // A `$` in a path is safe only inside single quotes, so the quotes are named when one is there
      `1. For each file, run \`shasum -a 256 '<path>'\` from that directory. Delete the file only if the result starts with the hash shown. If it differs, leave the file and say so.${items.some((item) => item.path.includes("$")) ? " Keep the single quotes around a path: inside them a `$` stays literal." : ""}`,
      "2. Before you delete a file, check whether another file uses a function, type or fixture defined in it (search the project for its names). If one does, leave that file and say so.",
      "3. If a file is already committed, remove it with `git --literal-pathspecs rm -- '<path>'` and commit only that path with `git --literal-pathspecs commit -m '<message>' -- '<path>'` (without that option git reads brackets in a path as a pattern and can match other files). Leave other staged changes alone.",
      "4. Do not write other tests for the same code in this turn.",
      "5. Do not edit coverage thresholds, coverage configuration or ignore comments.",
      "6. If you ran a coverage command in this turn, run it again after deleting and report its result. Otherwise say coverage was not rerun.",
      "You will not be asked again for these files.",
    ].join("\n"),
});

/**
 * Renders one message.
 *
 * @param code - A key of {@link MESSAGES}.
 * @param details - The values that message needs.
 * @returns The text, ending with where the code is explained (empty for `PUT-KEPT`).
 */
export function message(code, details = {}) {
  const text = MESSAGES[code](details);
  // The send-back is read by the agent, which needs no documentation link
  if (text === "" || code === "PUT-SENDBACK") return text;
  return `${text} ${MESSAGES_URL}`;
}
