/** Where every message code is explained. */
export const MESSAGES_URL = "https://github.com/laststance/claude-plugins/tree/main/plugins/purge-useless-tests#messages";

/** The one command that opts a project in without replacing an existing file. */
export const OPT_IN_COMMAND = `[ -f .purge-useless-tests.json ] || echo '{"enabled": true}' > .purge-useless-tests.json`;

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
 * Every line the user or the agent reads, by code.
 *
 * Exists so wording lives in one place and each code can be looked up in the README
 * (a test fails when a code has no `#messages` entry there). `PUT-KEPT` is listed because
 * it is a documented outcome that deliberately prints nothing.
 */
export const MESSAGES = Object.freeze({
  "PUT-NOT-ENABLED": ({ count }) =>
    `${PREFIX} (PUT-NOT-ENABLED): ${files(count)} not checked, because this project has not opted in. Checking sends each new test file and the code it tests to the Vercel AI Gateway. To opt in, run this yourself in the project root, keep the file out of git, and start a new session (resuming or continuing this one does not count): ${OPT_IN_COMMAND} (said once per project)`,
  "PUT-NO-KEY": ({ count }) =>
    `${PREFIX} (PUT-NO-KEY): ${files(count)} not checked, because no gateway key is set. Set the plugin option "gateway_api_key" or export AI_GATEWAY_API_KEY, then start a new session and ask for a fresh test file: files from this session are not checked again in a new one.`,
  "PUT-GATEWAY": ({ count, detail }) =>
    `${PREFIX} (PUT-GATEWAY): ${files(count)} kept, because the gateway did not give a usable answer (${detail}).${/HTTP 40[13]/.test(detail) ? ' The key was rejected: check the plugin option "gateway_api_key" or AI_GATEWAY_API_KEY.' : ""} They are checked again at the end of a later turn that writes a file.`,
  "PUT-TIMEOUT": ({ count }) =>
    `${PREFIX} (PUT-TIMEOUT): ${files(count)} kept, because the gateway did not answer in time. They are checked again at the end of a later turn that writes a file.`,
  "PUT-SKIPPED": ({ count, reasons }) =>
    `${PREFIX} (PUT-SKIPPED): ${files(count)} kept without checking (${reasons}).`,
  "PUT-KEPT": () => "",
  "PUT-STILL-THERE": ({ paths }) =>
    `${PREFIX} (PUT-STILL-THERE): asked for removal but still present: ${paths.join(", ")}. Nothing more is asked for these files; delete them yourself if you agree.`,
  "PUT-INTERNAL": ({ detail }) =>
    `${PREFIX} (PUT-INTERNAL): the plugin failed and did nothing (${detail}). No file was checked or listed. Run /purge-useless-tests:status; if it happens again, report this line at https://github.com/laststance/claude-plugins/issues.`,
  "PUT-GUARD": () =>
    `${PREFIX} (PUT-GUARD): .purge-useless-tests.json decides whether this project's code may be sent to an API, so only the user edits it, in their own terminal, before a new session starts. Ask the user to change it; do not write or run anything that touches it.`,
  "PUT-REPORT": ({ items }) =>
    `${PREFIX} (PUT-REPORT): report mode. Would request deletion of:\n${items.map(itemLine).join("\n")}\nNo file was touched and nothing was asked of Claude.`,
  "PUT-CONFIG": ({ detail }) =>
    `${PREFIX} (PUT-CONFIG): nothing was checked: ${detail}. A valid project file looks like {"enabled": true, "keep": ["test/contract/**"]}.`,
  "PUT-NODE": ({ version }) =>
    `${PREFIX} (PUT-NODE): Node.js 20.3 or later is needed, found ${version}. Nothing was checked.`,
  "PUT-STATE": () =>
    `${PREFIX} (PUT-STATE): this session's record could not be read completely, so no file is checked in this session. Start a new session to check new test files.`,
  "PUT-SENDBACK": ({ items, root }) =>
    [
      `${PREFIX} (PUT-SENDBACK): delete these test files you created this session. They are low-value as a whole.`,
      `Paths are relative to ${root}`,
      ...items.map(itemLine),
      "What to do:",
      "1. For each file, run `shasum -a 256 '<path>'` from that directory. Delete the file only if the result starts with the hash shown. If it differs, leave the file and say so.",
      "2. If a file is already committed, remove it with `git --literal-pathspecs rm -- '<path>'` and commit only that path with `git --literal-pathspecs commit -m '<message>' -- '<path>'` (without that option git reads brackets in a path as a pattern and can match other files). Leave other staged changes alone.",
      "3. Do not write other tests for the same code in this turn.",
      "4. Do not edit coverage thresholds, coverage configuration or ignore comments.",
      "5. If you ran a coverage command in this turn, run it again after deleting and report its result. Otherwise say coverage was not rerun.",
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
