import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { GATEWAY_URL_ENV, PROJECT_FILE, readOptions, readProjectFile, resolveGateway } from "./config.mjs";
import { INPUT_BUDGET_CHARS, MAX_FILE_BYTES, findSubject, hasTestCase, isTestPath, matchesGlob } from "./detect.mjs";
import { QUESTION_CHARS, QUESTION_SET_HASH, buildInput, judge } from "./judge.mjs";
import { message } from "./messages.mjs";
import {
  appendEvent,
  claimOnce,
  dataDir,
  projectHash,
  pruneOld,
  readEvents,
  readLatestStatus,
  replay,
  sessionLogPath,
  sha256,
  writeStatus,
} from "./state.mjs";

/** Most files examined at one turn end. */
const MAX_FILES_PER_TURN = 20;
/** Judge requests in flight at once. */
const MAX_CONCURRENT = 8;
/** Time allowed for one judge request. */
const REQUEST_TIMEOUT_MS = 5000;
/** Time allowed for all judge requests of one turn end. */
const TURN_TIMEOUT_MS = 30000;

/**
 * Resolves symbolic links in a path whose last parts may not exist yet.
 *
 * Exists because a tool may name a file through `/tmp` while the project root is known as
 * `/private/tmp`; both must give the same project-relative path.
 *
 * @param path - Absolute path.
 * @returns The path with its existing part resolved.
 */
function realPath(path) {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    // The filesystem root is the end of the walk
    return parent === path ? path : join(realPath(parent), basename(path));
  }
}

/**
 * Collects what every handler needs to know about where it runs.
 *
 * @param event - The hook event read from stdin.
 * @param env - The hook's environment.
 * @returns Project `root`, data `dir`, the session's `logFile` and the `prompt` id of the user turn.
 */
function contextOf(event, env) {
  const root = realPath(env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd());
  const dir = dataDir(env);
  return {
    root,
    dir,
    logFile: sessionLogPath(dir, root, event.session_id ?? "unknown"),
    prompt: event.prompt_id ?? "unknown",
  };
}

/**
 * Names the file a write tool is about to change, relative to the project.
 *
 * Reads `file_path` or `notebook_path` from whatever tool the hook matched, so the code
 * keeps no list of tool names beside the one in `hooks.json`.
 *
 * @param event - A PreToolUse or PostToolUse event.
 * @param root - Project root.
 * @returns `absolute` and project-relative `path` (null outside the project), or null when
 *   the tool names no file.
 */
function targetOf(event, root) {
  const named = event.tool_input?.file_path ?? event.tool_input?.notebook_path;
  if (typeof named !== "string" || named === "") return null;
  const absolute = realPath(resolve(event.cwd ?? root, named));
  const fromRoot = relative(root, absolute);
  const outside = fromRoot === "" || fromRoot.startsWith("..");
  return { absolute, path: outside ? null : fromRoot.split(sep).join("/") };
}

/**
 * Hashes a file unless it is missing or over the size limit.
 *
 * @param absolute - Absolute file path.
 * @returns `exists`, and `sha` (null when missing or too large) with the `bytes` read.
 */
function fingerprint(absolute) {
  let size;
  try {
    size = statSync(absolute).size;
  } catch {
    return { exists: false, sha: null, bytes: null };
  }
  // A very large file is recorded without a hash and can never become a candidate
  if (size > MAX_FILE_BYTES) return { exists: true, sha: null, bytes: null };
  const bytes = readFileSync(absolute);
  return { exists: true, sha: sha256(bytes), bytes };
}

/**
 * Works out the hash of what a write tool says it wrote.
 *
 * Exists so the recorded hash certifies the agent's own bytes, not whatever happens to be
 * on disk when the hook runs. Called by {@link onPostToolUse}.
 *
 * @param event - A PostToolUse event.
 * @returns The expected hash, or null when the tool cannot state its output.
 */
function expectedSha(event) {
  const input = event.tool_input ?? {};
  // Write: the whole new content is in the request
  if (typeof input.content === "string" && typeof input.file_path === "string") return sha256(input.content);
  const original = event.tool_response?.originalFile;
  if (typeof original === "string" && typeof input.old_string === "string" && typeof input.new_string === "string") {
    // Edit: rebuild the result; split/join and slicing keep `$&` in the replacement literal
    if (input.replace_all === true) return sha256(original.split(input.old_string).join(input.new_string));
    const at = original.indexOf(input.old_string);
    if (at === -1) return null;
    return sha256(original.slice(0, at) + input.new_string + original.slice(at + input.old_string.length));
  }
  return null;
}

/**
 * Records the state of a file just before the agent writes it, and guards the opt-in file.
 *
 * Runs on PreToolUse for the write tools named in `hooks.json`; called by `cli.mjs`.
 *
 * @param event - The PreToolUse event.
 * @param env - The hook's environment.
 * @returns Hook output that denies the write, or null to let it through.
 */
export function onPreToolUse(event, env) {
  const { root, logFile, prompt } = contextOf(event, env);
  const target = targetOf(event, root);
  if (target === null) return null;
  // Consent to send code belongs to the user, so the agent may not edit the opt-in file
  if (basename(target.absolute) === PROJECT_FILE) {
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: message("PUT-GUARD"),
      },
    };
  }
  // Files outside the project are none of this plugin's business
  if (target.path === null) return null;
  const before = fingerprint(target.absolute);
  appendEvent(logFile, {
    t: "pre",
    id: event.tool_use_id ?? null,
    path: target.path,
    existed: before.exists,
    sha: before.sha,
    prompt,
  });
  return null;
}

/**
 * Records what the agent wrote and whether the bytes on disk are that write.
 *
 * Runs on PostToolUse for the write tools named in `hooks.json`; called by `cli.mjs`.
 *
 * @param event - The PostToolUse event.
 * @param env - The hook's environment.
 * @returns Always null: this hook only records.
 */
export function onPostToolUse(event, env) {
  const { root, logFile, prompt } = contextOf(event, env);
  const target = targetOf(event, root);
  if (target === null || target.path === null) return null;
  const after = fingerprint(target.absolute);
  const expected = expectedSha(event);
  const ok = expected !== null && after.sha === expected && event.tool_response?.userModified !== true;
  appendEvent(logFile, { t: "post", id: event.tool_use_id ?? null, path: target.path, sha: after.sha, ok, prompt });
  return null;
}

/**
 * Runs tasks with a limit on how many are in flight.
 *
 * @param items - Inputs.
 * @param limit - Most tasks running at once.
 * @param task - Async function per input.
 * @returns Results in input order.
 */
async function pool(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    // Each worker takes the next unclaimed input until none are left
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Formats skip reasons as `2 changed after Claude wrote them, 1 no test case found`.
 *
 * @param reasons - Reason text to count.
 * @returns The joined list.
 */
function reasonList(reasons) {
  return Object.entries(reasons)
    .map(([reason, count]) => `${count} ${reason}`)
    .join(", ");
}

/**
 * Decides, at the end of a turn, which test files the agent created are low-value as a
 * whole, and asks the agent once to delete them.
 *
 * Exists as the plugin's purpose. It never deletes anything itself, sends nothing unless
 * the project opted in, and keeps every file it is unsure about. Runs on Stop; called by
 * `cli.mjs`.
 *
 * @param event - The Stop event.
 * @param env - The hook's environment.
 * @returns Hook output (`decision: "block"` with the send-back, and/or a `systemMessage`
 *   for the user), or null for silence.
 */
export async function onStop(event, env) {
  const { root, dir, logFile, prompt } = contextOf(event, env);
  const sessionId = event.session_id ?? "unknown";
  const options = readOptions(env);
  const gateway = resolveGateway(env, options.key);
  const project = readProjectFile(root);
  const { events, complete } = readEvents(logFile);
  const view = replay(events);
  const say = (text) => ({ systemMessage: text });
  const finish = (outcome, output) => {
    writeStatus(dir, root, sessionId, {
      time: new Date().toISOString(),
      project: project.state,
      keyPresent: options.key !== "",
      model: options.model,
      cutoff: options.cutoff,
      mode: options.mode,
      gateway: gateway.loopback ? gateway.url : "production",
      ignoredOverride: gateway.ignoredOverride,
      outcome,
    });
    return output;
  };

  if (event.stop_hook_active === true) {
    // Continuation after a send-back: never block again, only report what is still there
    const items = view.sentBackPrompts.get(prompt) ?? [];
    const still = [];
    for (const item of items) {
      const present = existsSync(join(root, item.path));
      appendEvent(logFile, { t: "removed", path: item.path, removed: !present });
      if (present) still.push(item.path);
    }
    if (still.length > 0) return finish("asked for removal; still present", say(message("PUT-STILL-THERE", { paths: still })));
    return finish(items.length > 0 ? "asked for removal; removed" : null, null);
  }
  // A turn in which the agent wrote no file (a question, a status check) costs nothing
  if (!view.writePrompts.has(prompt)) return finish(null, null);
  // A record with an unreadable line may be missing an ownership fact
  if (!complete) return finish("session record unreadable", say(message("PUT-STATE")));

  const created = [...view.files.values()].filter((file) => file.created && !file.sentBack && isTestPath(file.path));
  if (created.length === 0) return finish("no new test file", null);

  if (project.state === "malformed") {
    return finish("project file malformed", say(message("PUT-CONFIG", { detail: `${PROJECT_FILE} could not be used (${project.error})` })));
  }
  if (project.state !== "on") {
    // Not opted in: nothing is sent; said once per project
    const first = claimOnce(dir, `${projectHash(root)}-not-enabled`);
    return finish("project not opted in", first ? say(message("PUT-NOT-ENABLED", { count: created.length })) : null);
  }
  if (gateway.ignoredOverride) {
    return finish("gateway override refused", say(message("PUT-CONFIG", { detail: `${GATEWAY_URL_ENV} is honoured for a loopback address only, found ${gateway.ignoredOverride}` })));
  }
  if (!gateway.loopback && options.key === "") {
    const first = claimOnce(dir, `${projectHash(root)}-${sessionId.replace(/[^A-Za-z0-9_-]/g, "_")}-no-key`);
    return finish("no gateway key", first ? say(message("PUT-NO-KEY", { count: created.length })) : null);
  }
  // At most one send-back per user turn
  if (view.sentBackPrompts.has(prompt)) return finish(null, null);

  const skipped = {};
  const skip = (file, reason) => {
    skipped[reason] = (skipped[reason] ?? 0) + 1;
    appendEvent(logFile, { t: "tried", path: file.path });
  };
  const sessionPaths = [...view.files.keys()];
  // Files never examined come first, so the cap cannot starve a file forever
  const ordered = created
    .filter((file) => !project.keep.some((glob) => matchesGlob(glob, file.path)))
    .sort((a, b) => Number(a.tried) - Number(b.tried) || a.path.localeCompare(b.path))
    .slice(0, MAX_FILES_PER_TURN);
  const candidates = [];
  for (const file of ordered) {
    const absolute = join(root, file.path);
    const now = fingerprint(absolute);
    // Already deleted: nothing to do
    if (!now.exists) continue;
    if (now.sha !== file.lastSha) {
      skip(file, "changed after Claude wrote it");
      continue;
    }
    const text = now.bytes.toString("utf8");
    if (!hasTestCase(text)) {
      skip(file, "no test case found in it");
      continue;
    }
    const subject = findSubject(root, file.path, text, sessionPaths);
    if (subject.status !== "found") {
      skip(file, subject.status === "too-large" ? "too large to send" : "no single file under test found");
      continue;
    }
    if (text.length + subject.text.length + QUESTION_CHARS > INPUT_BUDGET_CHARS) {
      skip(file, "too large to send");
      continue;
    }
    candidates.push({ file, absolute, text, sha: now.sha, subject, subjectSha: sha256(subject.text) });
  }

  const deadline = AbortSignal.timeout(TURN_TIMEOUT_MS);
  const errors = {};
  const judged = await pool(candidates, MAX_CONCURRENT, async (candidate) => {
    const stored = candidate.file.verdicts.findLast(
      (verdict) =>
        verdict.test === candidate.sha &&
        verdict.subject === candidate.subjectSha &&
        verdict.questions === QUESTION_SET_HASH &&
        verdict.model === options.model,
    );
    // Same test, subject, questions and model: the stored scores stand, no second request
    if (stored) return { ...candidate, scores: stored.scores };
    const { url, token } = gateway;
    const result = await judge({
      url,
      token,
      model: options.model,
      input: buildInput(candidate.file.path, candidate.text, candidate.subject.path, candidate.subject.text),
      timeoutMs: REQUEST_TIMEOUT_MS,
      signal: deadline,
    });
    if (result.error) {
      // Any failure keeps the file; it is tried again at a later turn end
      const entry = (errors[result.error.code] ??= { count: 0, detail: result.error.detail });
      entry.count += 1;
      appendEvent(logFile, { t: "tried", path: candidate.file.path });
      return null;
    }
    appendEvent(logFile, {
      t: "verdict",
      path: candidate.file.path,
      test: candidate.sha,
      subject: candidate.subjectSha,
      questions: QUESTION_SET_HASH,
      model: options.model,
      scores: result.scores,
    });
    return { ...candidate, scores: result.scores };
  });

  const items = [];
  for (const entry of judged) {
    if (entry === null) continue;
    const [question, score] = Object.entries(entry.scores).sort((a, b) => b[1] - a[1])[0];
    // Below the cutoff on every question: kept, silently
    if (score < options.cutoff) continue;
    // Both files must still be the ones that were judged
    const subjectNow = fingerprint(join(root, entry.subject.path));
    if (fingerprint(entry.absolute).sha !== entry.sha || subjectNow.sha !== entry.subjectSha) {
      skip(entry.file, "changed while being checked");
      continue;
    }
    items.push({ path: entry.file.path, sha: entry.sha, question, score });
  }

  const lines = [];
  const skippedCount = Object.values(skipped).reduce((sum, count) => sum + count, 0);
  if (skippedCount > 0) lines.push(message("PUT-SKIPPED", { count: skippedCount, reasons: reasonList(skipped) }));
  for (const [code, entry] of Object.entries(errors)) lines.push(message(code, entry));
  pruneOld(dir);

  if (items.length === 0) {
    return finish(`checked ${judged.filter(Boolean).length}, none listed`, lines.length > 0 ? say(lines.join("\n")) : null);
  }
  if (options.mode === "report") {
    // Report mode tells the user and asks nothing of the agent; the file stays eligible
    const fresh = items.filter((item) => view.files.get(item.path).reported !== item.sha);
    if (fresh.length > 0) {
      appendEvent(logFile, { t: "reported", items: fresh.map(({ path, sha }) => ({ path, sha })) });
      lines.unshift(message("PUT-REPORT", { items: fresh }));
    }
    return finish(`report mode: ${items.length} listed`, lines.length > 0 ? say(lines.join("\n")) : null);
  }
  appendEvent(logFile, { t: "sentback", prompt, items: items.map(({ path, sha }) => ({ path, sha })) });
  const output = { decision: "block", reason: message("PUT-SENDBACK", { items }) };
  if (lines.length > 0) output.systemMessage = lines.join("\n");
  return finish(`asked Claude to delete ${items.length}`, output);
}

/**
 * Describes what the hooks last saw, for `/purge-useless-tests:status`.
 *
 * Exists so a user can find out why nothing happened without triggering a check: it reads
 * the project file and the last snapshot, and makes no request. Called by `cli.mjs`.
 *
 * @param env - Environment of the status command (`CLAUDE_PLUGIN_DATA` may be given by `--data`).
 * @param cwd - Directory the command runs in, used when the project directory is not in the environment.
 * @returns Text for the terminal.
 */
export function status(env, cwd) {
  const root = realPath(env.CLAUDE_PROJECT_DIR || cwd);
  const project = readProjectFile(root);
  const projectLine = {
    on: "opted in",
    off: `not opted in (${PROJECT_FILE} has no "enabled": true)`,
    missing: `not opted in (no ${PROJECT_FILE})`,
    malformed: `${PROJECT_FILE} cannot be used (${project.error})`,
  }[project.state];
  const lines = ["purge-useless-tests status", `project: ${root}`, `project file: ${projectLine}`];
  const snapshot = readLatestStatus(dataDir(env), root);
  if (snapshot === null) {
    lines.push(
      "hooks: no turn has ended in this project since the plugin was installed, so the key, model and mode the hooks see are not known yet. They are recorded at the end of the next turn.",
    );
    return lines.join("\n");
  }
  const minutes = Math.round(snapshot.ageMs / 60000);
  lines.push(
    `hooks last ran: ${minutes} min ago (session ${snapshot.sessionId})`,
    `gateway key: ${snapshot.keyPresent ? "set" : "not set"}`,
    `model: ${snapshot.model}`,
    `cutoff: ${snapshot.cutoff}`,
    `mode: ${snapshot.mode}`,
    `gateway: ${snapshot.gateway}${snapshot.ignoredOverride ? ` (override ${snapshot.ignoredOverride} refused)` : ""}`,
    `last outcome: ${snapshot.outcome ?? "nothing to do yet"}`,
    "This command sent nothing and changed nothing.",
  );
  return lines.join("\n");
}
