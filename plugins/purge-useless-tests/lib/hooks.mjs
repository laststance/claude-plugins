import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { GATEWAY_URL_ENV, PROJECT_FILE, keyFingerprint, readOptions, readProjectFile, resolveGateway } from "./config.mjs";
import { consentDir, readConsentRecord, turnOff, turnOn } from "./consent.mjs";
import { INPUT_BUDGET_CHARS, MAX_FILE_BYTES, findSubject, findUserOf, hasTestCase, isPlainText, isShellSafePath, isTestPath, matchesGlob } from "./detect.mjs";
import { gitBudget, gitIgnored, gitIgnoredAsync, gitTracks } from "./git.mjs";
import { isForgery } from "./guard.mjs";
import { QUESTIONS, QUESTION_CHARS, QUESTION_SET_HASH, buildInput, judge, validScores } from "./judge.mjs";
import { OFF_COMMAND, ON_COMMAND, STATUS_COMMAND, describeKey, message } from "./messages.mjs";
import { holdsCredential } from "./secrets.mjs";
import {
  appendEvent,
  claimOnce,
  dataDir,
  lockTurnEnd,
  projectHash,
  pruneOld,
  readEvents,
  readLatestStatus,
  replay,
  safeSessionName,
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
 * Time one turn end may spend waiting for git to say which files are ignored. Git is asked in the
 * hook's own thread, so a git that hangs would otherwise hold the whole turn end, and its lock, for
 * up to a timeout per file. Past it git is treated as unable to answer, and the files are kept.
 */
const GIT_BUDGET_MS = 10000;
/**
 * Reasons for keeping a file that stay true of the same bytes. A file kept for one of them is named
 * in `PUT-SKIPPED` once per version of its content, not at every later turn end. The other reasons
 * (a change while the check ran, a user who turned the plugin off, git that could not answer) are
 * about that moment, and are said each time.
 */
const LASTING_SKIPS = new Set([
  "unusual file name",
  "inside a nested repository",
  "no test case found in it",
  "no single file under test found",
  "too large to send",
  "not plain UTF-8 text",
  "looks as if it holds a credential",
  "ignored by git",
  "an earlier write did not finish",
  "another file uses something defined in it",
  "it holds the setup of every test in its package",
  "git could not say whether the file was the user's",
]);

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
 * Exists so that no handler falls back to a shared id: sessions and turns that lack one would be
 * mixed in one record, and one's files could be judged on another's say. Called by every handler.
 *
 * @param event - The hook event read from stdin.
 * @param env - The hook's environment.
 * @returns Project `root`, data `dir`, and, when the event carries both a session id and a prompt
 *   id, the `sessionId`, the session's `logFile` and the `prompt` id of the user turn; all three
 *   are null when either id is missing, and then nothing may be recorded or judged.
 */
function contextOf(event, env) {
  const root = realPath(env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd());
  const dir = dataDir(env);
  const isId = (value) => typeof value === "string" && value !== "";
  if (!isId(event.session_id) || !isId(event.prompt_id)) return { root, dir, sessionId: null, logFile: null, prompt: null };
  return { root, dir, sessionId: event.session_id, logFile: sessionLogPath(dir, root, event.session_id), prompt: event.prompt_id };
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
 * @returns `exists` (false only when the path is confirmed absent), and `sha` (null when
 *   missing, unreadable, too large or not a regular file) with the `bytes` read.
 */
function fingerprint(absolute) {
  let stats;
  try {
    // Not followed: a link someone put in the file's place is theirs, whatever it points at
    stats = lstatSync(absolute);
  } catch (error) {
    // Only "no such file" proves absence; any other failure leaves an unknown file in place
    return { exists: error.code !== "ENOENT", sha: null, bytes: null };
  }
  // A link, a directory, a pipe or a very large file gets no hash and can never become a candidate
  if (!stats.isFile() || stats.size > MAX_FILE_BYTES) return { exists: true, sha: null, bytes: null };
  try {
    const bytes = readFileSync(absolute);
    return { exists: true, sha: sha256(bytes), bytes };
  } catch {
    return { exists: true, sha: null, bytes: null };
  }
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
 * Says whether a path lies in a repository of its own inside the project.
 *
 * Exists because a submodule or a nested checkout did not opt in when the outer project did.
 * Called by {@link onStop} for the test file and for the code it tests.
 *
 * @param root - Absolute project root.
 * @param path - Project-relative path with forward slashes.
 * @returns True when a directory between the root and the file holds a `.git`.
 */
function insideNestedRepository(root, path) {
  const parents = path.split("/").slice(0, -1);
  return parents.some((_, index) => existsSync(join(root, ...parents.slice(0, index + 1), ".git")));
}

/**
 * Turns the plugin on or off for the project, when the user types the command for it, and answers
 * the typed status command.
 *
 * Exists because sending code needs the user's own word. Claude Code raises this event for a
 * command the person typed and not for one Claude invokes, so neither the agent nor anything
 * that came with the project can give it. The word is given for the key in use at that moment: its
 * fingerprint and where it comes from are recorded with it, and the answer names both. Runs on
 * UserPromptExpansion; called by `cli.mjs`.
 *
 * @param event - The UserPromptExpansion event.
 * @param env - The hook's environment.
 * @returns Output that answers the user and stops there, so no request is made to Claude; null
 *   for any other command, which goes its way.
 * @throws When the record cannot be written: the project is then left as it was.
 */
export function onUserPromptExpansion(event, env) {
  const isTyped = event.expansion_type === "slash_command" && event.command_source === "plugin" && event.agent_id === undefined;
  const isOn = event.command_name === ON_COMMAND;
  const isStatus = event.command_name === STATUS_COMMAND;
  // Another plugin's or another source's command of the same name is not this one
  if (!isTyped || (!isOn && !isStatus && event.command_name !== OFF_COMMAND)) return null;
  const options = readOptions(env);
  // The status is answered here, where Claude Code names the project and nothing has to be put into a shell command line
  if (isStatus) return { continue: false, stopReason: status(env, event.cwd ?? process.cwd(), options) };
  const { root, dir } = contextOf(event, env);
  // The key in use now, as a fingerprint: the user's word is for this key and no other
  const key = { fingerprint: keyFingerprint(options.key), source: options.keySource };
  if (isOn) turnOn(dir, root, key);
  else turnOff(dir, root);
  const project = readProjectFile(root);
  return { continue: false, stopReason: message(isOn ? "PUT-ON" : "PUT-OFF", { root, refusedBy: project.state === "off" ? PROJECT_FILE : "", key }) };
}

/**
 * Decides whether a tool call would turn the plugin on or off in the user's place.
 *
 * Exists apart from the recording in {@link onPreToolUse} because the two fail differently: a
 * call that this cannot judge must be refused, while a write that could not be recorded is let
 * through. Called by {@link onPreToolUse}.
 *
 * @param event - The PreToolUse event.
 * @param env - The hook's environment.
 * @returns `deny` (the call types the command or reaches the records), and, for a file tool that
 *   names a file, the `context` and the `target` that the recording needs.
 * @throws When the call cannot be judged (no data directory, a path that cannot be read).
 */
function guardVerdict(event, env) {
  const command = event.tool_input?.command;
  // Only the user turns the plugin on: not a shell command that types it, or that writes the record.
  // Judged before the data directory is looked for, so a plugin that cannot find its records still keeps the guard
  if (typeof command === "string") return { deny: isForgery(command) };
  const context = contextOf(event, env);
  const target = targetOf(event, context.root);
  if (target === null) return { deny: false };
  // The same for file tools, whatever letter case or link leads to the records
  // Both spellings of a letter with a mark (one code point, or a letter and a combining mark) name the same file
  const records = realPath(consentDir(context.dir)).normalize("NFC").toLowerCase();
  const written = target.absolute.normalize("NFC").toLowerCase();
  return { deny: written === records || written.startsWith(records + sep), context, target };
}

/**
 * Records the state of a file just before the agent writes it, and keeps the user's word the user's.
 *
 * Runs on PreToolUse for the write tools and Bash, as named in `hooks.json`; called by `cli.mjs`.
 * The guard fails closed: a call it cannot judge is refused (the error it throws is marked
 * `refuse`, and `cli.mjs` answers with exit code 2). A failure while recording only reports.
 *
 * @param event - The PreToolUse event.
 * @param env - The hook's environment.
 * @returns Hook output that denies the call, or null to let it through.
 * @throws With `refuse` set when the guard could not judge the call; otherwise when the record cannot be written.
 */
export function onPreToolUse(event, env) {
  const deny = {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: message("PUT-GUARD"),
    },
  };
  let verdict;
  try {
    verdict = guardVerdict(event, env);
  } catch (error) {
    // A call the guard could not judge is not let through
    throw Object.assign(error instanceof Error ? error : new Error("unexpected failure"), { refuse: true, stage: "while checking the call" });
  }
  if (verdict.deny) return deny;
  // A shell command, or a tool that names no file: nothing to record
  if (verdict.target === undefined) return null;
  const { context, target } = verdict;
  const { root, logFile, prompt } = context;
  // Files outside the project are none of this plugin's business
  if (target.path === null) return null;
  // Without a session id and a prompt id the write could not be told from another session's: not recorded
  if (logFile === null) return null;
  const before = fingerprint(target.absolute);
  // Missing from the working tree but known to git, in its index or in the last commit (a staged
  // deletion): it is the user's file that Claude is about to write again. When git cannot say, it
  // is treated the same
  const tracked = !before.exists && isTestPath(target.path) ? gitTracks(root, target.path, { includeHead: true }) : "no";
  const isUsers = tracked !== "no";
  appendEvent(logFile, {
    t: "pre",
    id: event.tool_use_id ?? null,
    path: target.path,
    existed: before.exists || isUsers,
    sha: before.sha,
    prompt,
    // Git could not say whether the file is the user's: it is kept, and said at the turn end
    ...(tracked === "unknown" ? { unsure: true } : {}),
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
  // Outside the project, or without the ids that tell this session and turn apart: not recorded
  if (target === null || target.path === null || logFile === null) return null;
  const after = fingerprint(target.absolute);
  const expected = expectedSha(event);
  const ok = expected !== null && after.sha === expected && event.tool_response?.userModified !== true;
  const original = event.tool_response?.originalFile;
  appendEvent(logFile, {
    t: "post",
    id: event.tool_use_id ?? null,
    path: target.path,
    sha: after.sha,
    ok,
    // What the tool says it did, and from which content, so replay can cross-check both
    kind: typeof event.tool_response?.type === "string" ? event.tool_response.type : null,
    orig: typeof original === "string" ? sha256(original) : null,
    prompt,
  });
  return null;
}

/**
 * Records that a write tool failed, so that the start recorded for it is closed.
 *
 * Exists because a failed write leaves a start with no result, and a second start while one is
 * open makes a file ineligible. A write the user refuses at the permission prompt raises no event
 * at all (the tool never ran); a later start that finds the file as it was before closes that one
 * instead. Runs on PostToolUseFailure for the write tools named in `hooks.json`; called by `cli.mjs`.
 *
 * @param event - The PostToolUseFailure event.
 * @param env - The hook's environment.
 * @returns Always null: this hook only records.
 */
export function onPostToolUseFailure(event, env) {
  const { root, logFile } = contextOf(event, env);
  const target = targetOf(event, root);
  // Outside the project, or without the ids that tell this session apart: nothing was recorded for it
  if (target === null || target.path === null || logFile === null) return null;
  appendEvent(logFile, { t: "failed", id: event.tool_use_id ?? null, path: target.path });
  return null;
}

/**
 * Runs tasks with a limit on how many are in flight.
 *
 * @param items - Inputs.
 * @param limit - Most tasks running at once.
 * @param task - Async function per input.
 * @returns Results in input order.
 * @throws The first failure of a task, once every task that had started has settled and no new one has been taken
 *   (a worker still sending a file must not outlive the lock of the turn end that started it).
 */
async function pool(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  let failure = null;
  const worker = async () => {
    // Each worker takes the next unclaimed input until none are left, or until one has failed
    while (failure === null && next < items.length) {
      const index = next;
      next += 1;
      try {
        results[index] = await task(items[index]);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  // Workers never reject: the others are waited for before a failure is raised
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failure !== null) throw failure.error;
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
 * the project opted in, and keeps every file it is unsure about. Only one turn end of a session
 * is checked at a time: when another one holds the session's lock, this one leaves its files to
 * a later look. Runs on Stop; called by `cli.mjs`.
 *
 * @param event - The Stop event.
 * @param env - The hook's environment.
 * @param canRequest - Whether this Node.js can make the requests.
 * @returns Hook output (`decision: "block"` with the send-back, and/or a `systemMessage`
 *   for the user), or null for silence.
 */
export async function onStop(event, env, canRequest = true) {
  const context = contextOf(event, env);
  // Without a session id and a prompt id this turn end cannot be told from another's: nothing is judged
  if (context.logFile === null) return null;
  const release = lockTurnEnd(context.dir, context.root, context.sessionId);
  // Another turn end of this session is being checked this moment, and it sees the same files
  if (release === null) return null;
  const progress = { stage: "while reading the session record and the settings", sent: 0 };
  try {
    return await checkTurn(event, env, canRequest, context, progress);
  } catch (error) {
    // The one line that tells the user needs to know how far the check had come
    throw Object.assign(error instanceof Error ? error : new Error("unexpected failure"), { stage: progress.stage, sent: progress.sent });
  } finally {
    release();
  }
}

/**
 * Does the work of {@link onStop} while it holds the session's lock.
 *
 * @param event - The Stop event.
 * @param env - The hook's environment.
 * @param canRequest - Whether this Node.js can make the requests.
 * @param context - What {@link contextOf} found for the event: a project, a data directory, a session and a prompt.
 * @param progress - Written to as the check goes on: the `stage` it is in and how many requests it has `sent`.
 * @returns Hook output, or null for silence.
 */
async function checkTurn(event, env, canRequest, { root, dir, sessionId, logFile, prompt }, progress) {
  const options = readOptions(env);
  const gateway = resolveGateway(env, options.key);
  const { events, complete } = readEvents(logFile);
  const view = replay(events);
  const { state: consent, key: wordGivenFor } = readConsentRecord(dir, root);
  // The key in use now, to be compared with the one the user turned the project on with
  const keyNow = { fingerprint: keyFingerprint(options.key), source: options.keySource };
  const project = readProjectFile(root);
  const say = (text) => ({ systemMessage: text });
  const safeSession = safeSessionName(sessionId);
  const finish = (outcome, output) => {
    try {
      writeStatus(dir, root, sessionId, {
        time: new Date().toISOString(),
        consent,
        project: project.state,
        keyPresent: options.key !== "",
        keySource: keyNow.source,
        keyFingerprint: keyNow.fingerprint,
        model: options.model,
        cutoff: options.cutoff,
        mode: options.mode,
        unknownMode: options.unknownMode,
        gateway: gateway.loopback ? new URL(gateway.url).origin : "production",
        ignoredOverride: gateway.ignoredOverride,
        outcome,
      });
      pruneOld(dir);
    } catch {
      // The snapshot is a convenience: failing to write it must not lose the hook's answer
    }
    return output;
  };

  // The flag says that some Stop hook continued the turn, not which one. It is this plugin's own
  // send-back only when this plugin sent something back in this user turn
  const sentBackItems = view.sentBackPrompts.get(prompt);
  if (event.stop_hook_active === true && sentBackItems !== undefined) {
    // Continuation after a send-back: never block again, only report what is still there
    const still = [];
    const unchecked = [];
    // Git is asked for each item that is gone from the working tree: the waits are added up, and past the budget git counts as unable to answer
    const budget = gitBudget(GIT_BUDGET_MS);
    for (const item of sentBackItems) {
      const inWorkingTree = existsSync(join(root, item.path));
      // The working copy is gone: a staged copy left in git would still be in the next commit
      const inIndex = inWorkingTree ? "yes" : (budget.ask(() => gitTracks(root, item.path)) ?? "unknown");
      appendEvent(logFile, { t: "removed", path: item.path, removed: !inWorkingTree && inIndex === "no" });
      if (inWorkingTree || inIndex === "yes") still.push(item.path);
      // A repository is there and git did not answer: the file is not known to be gone
      else if (inIndex === "unknown") unchecked.push(item.path);
    }
    if (still.length > 0 || unchecked.length > 0) {
      const outcome = still.length > 0 ? "asked for removal; still present" : "asked for removal; git could not be asked";
      return finish(outcome, say(message("PUT-STILL-THERE", { paths: still, unchecked })));
    }
    return finish(sentBackItems.length > 0 ? "asked for removal; removed" : null, null);
  }
  // A turn in which the agent wrote no file (a question, a status check) costs nothing
  if (!view.writePrompts.has(prompt) && !view.startPrompts.has(prompt)) return finish(null, null);
  // A record with an unreadable line may be missing an ownership fact
  if (!complete) return finish("session record unreadable", say(message("PUT-STATE")));

  const created = [...view.files.values()].filter((file) => file.created && !file.sentBack && isTestPath(file.path));
  // Files that cannot be shown to be Claude's own because an earlier write of theirs never finished.
  // One that is not on disk (the user refused the write) has nothing to name
  const unfinishedFiles = [...view.files.values()].filter(
    (file) =>
      file.unfinished &&
      !file.created &&
      !file.foreign &&
      !file.gone &&
      !file.sentBack &&
      file.firstExisted === false &&
      isTestPath(file.path) &&
      !project.keep.some((glob) => matchesGlob(glob, file.path)),
  );
  // Files that git could not place when the write began: treated as the user's, and named once
  const unsureFiles = [...view.files.values()].filter(
    (file) =>
      file.unsure && file.firstExisted === true && !file.created && !file.foreign && !file.gone && !file.sentBack && isTestPath(file.path) && !project.keep.some((glob) => matchesGlob(glob, file.path)),
  );
  if (created.length === 0 && unfinishedFiles.length === 0 && unsureFiles.length === 0) return finish("no new test file", null);
  // What the notices before a check count: the files that would be examined. A file named for an
  // unfinished write is never examined, so it is not counted
  const waiting = created.length;

  const once = (name) => claimOnce(dir, `${projectHash(root)}-${safeSession}-${name}`);
  if (consent === "none") {
    // Never turned on: nothing is sent; said once per project, and only when a file would have been examined
    const first = waiting > 0 && claimOnce(dir, `${projectHash(root)}-not-enabled`);
    return finish("project not turned on", first ? say(message("PUT-NOT-ENABLED", { count: waiting })) : null);
  }
  if (consent !== "on") {
    const detail = {
      moved: `this project was turned on when another directory stood at ${root}; type /${ON_COMMAND} again if you mean this one`,
      unusable: `the record that this project was turned on cannot be used (it is not a file that only you can write); type /${ON_COMMAND} again`,
      old: `this project was turned on by an earlier version of the plugin, which did not record which key you meant; type /${ON_COMMAND} again`,
    }[consent];
    return finish(`turned on for something else (${consent})`, once(consent) ? say(message("PUT-CONFIG", { detail })) : null);
  }
  if (project.state === "malformed") {
    return finish("project file malformed", say(message("PUT-CONFIG", { detail: `${PROJECT_FILE} could not be used (${project.error}). A valid one looks like {"keep": ["test/contract/**"]}` })));
  }
  if (project.state === "off") {
    return finish("refused by the project file", once("refused") ? say(message("PUT-CONFIG", { detail: `${PROJECT_FILE} in this project says "enabled": false, which refuses the plugin for everyone` })) : null);
  }
  if (gateway.ignoredOverride) {
    return finish("gateway override refused", say(message("PUT-CONFIG", { detail: `${GATEWAY_URL_ENV} is honoured for a loopback address only, found ${gateway.ignoredOverride}` })));
  }
  if (!gateway.loopback && options.key === "") {
    const first = waiting > 0 && claimOnce(dir, `${projectHash(root)}-${safeSession}-no-key`);
    return finish("no gateway key", first ? say(message("PUT-NO-KEY", { count: waiting })) : null);
  }
  // The user's word was given for another key (or for none): a key that a project's settings swap in is never used silently
  if (wordGivenFor.fingerprint !== keyNow.fingerprint) {
    const first = waiting > 0 && once(`key-${wordGivenFor.fingerprint ?? "none"}-${keyNow.fingerprint ?? "none"}`);
    return finish("key differs from the one you turned the project on with", first ? say(message("PUT-KEY-CHANGED", { was: wordGivenFor, now: keyNow })) : null);
  }
  if (!canRequest) return finish("Node.js too old", once("node") ? say(message("PUT-NODE", { version: process.versions.node })) : null);
  // At most one send-back per user turn
  if (view.sentBackPrompts.has(prompt)) return finish(null, null);

  const skipped = {};
  // A file is kept without a word to the agent; the user is told by `PUT-SKIPPED`. A reason that
  // stays true of the same bytes is counted the first time only, as report mode does with `reported`
  const skip = (file, reason, kind = "tried", sha = file.lastSha) => {
    const isRepeat = kind === "tried" && LASTING_SKIPS.has(reason) && file.skips.has(`${reason}\u0000${sha ?? ""}`);
    if (!isRepeat) skipped[reason] = (skipped[reason] ?? 0) + 1;
    // Still a look at the file, which keeps the cap of files per turn from starving the others
    appendEvent(logFile, kind === "tried" ? { t: "tried", path: file.path, reason, sha } : { t: kind, path: file.path });
  };
  // The user may turn the project off or protect a file while requests are in flight
  const stillAllowed = (path) => {
    // The user may turn the project off, or turn it on again for another key, while requests are in flight
    const record = readConsentRecord(dir, root);
    if (record.state !== "on" || record.key.fingerprint !== keyNow.fingerprint) return false;
    const current = readProjectFile(root);
    return (current.state === "ok" || current.state === "none") && !current.keep.some((glob) => matchesGlob(glob, path));
  };
  // Scores are stored under a digest of the gateway address, which may carry a credential
  const gatewayId = sha256(gateway.url).slice(0, 16);
  const sessionPaths = [...view.files.keys()];
  progress.stage = "while choosing the files to check";
  // Files never examined come first, so the cap cannot starve a file forever
  const ordered = created
    .filter((file) => !project.keep.some((glob) => matchesGlob(glob, file.path)))
    .sort((a, b) => a.tries - b.tries || a.path.localeCompare(b.path))
    .slice(0, MAX_FILES_PER_TURN);
  const examined = [];
  for (const file of ordered) {
    const absolute = join(root, file.path);
    const now = fingerprint(absolute);
    // Already deleted: nothing to do, now or later
    if (!now.exists) {
      appendEvent(logFile, { t: "gone", path: file.path });
      continue;
    }
    // A name that could be misread inside the message to the agent, or by a shell
    if (!isShellSafePath(file.path)) {
      skip(file, "unusual file name");
      continue;
    }
    // A repository inside the project (a submodule, a nested checkout) was not turned on itself
    if (insideNestedRepository(root, file.path)) {
      skip(file, "inside a nested repository");
      continue;
    }
    // Someone else changed it, or put a link in place of a directory above it: it is not the
    // agent's file any more, for the whole session
    if (now.sha !== file.lastSha || realPath(absolute) !== absolute) {
      skip(file, "changed after Claude wrote it", "foreign");
      continue;
    }
    const text = now.bytes.toString("utf8");
    // Text in another encoding cannot be scanned reliably: kept, never sent
    if (!isPlainText(now.bytes)) {
      skip(file, "not plain UTF-8 text");
      continue;
    }
    // Before any pattern runs over the text, so that a huge file cannot hold the turn up
    if (text.length + QUESTION_CHARS > INPUT_BUDGET_CHARS) {
      skip(file, "too large to send");
      continue;
    }
    if (!hasTestCase(text, extname(file.path))) {
      skip(file, "no test case found in it");
      continue;
    }
    const subject = findSubject(root, file.path, text, sessionPaths);
    if (subject.status !== "found") {
      const reasons = { "too-large": "too large to send", "not-text": "not plain UTF-8 text" };
      skip(file, reasons[subject.status] ?? "no single file under test found");
      continue;
    }
    // The same boundary for the code under test: a test may import it from a nested repository
    if (insideNestedRepository(root, subject.path)) {
      skip(file, "inside a nested repository");
      continue;
    }
    // A helper, a type or a fixture that another file of this session uses would be deleted with the
    // file, and that file would stop working: a file that is trivial as a test stays. Asked before
    // anything is sent, so a file that is kept for it is not uploaded for a verdict that cannot be used
    const user = findUserOf(root, file.path, text, sessionPaths);
    if (user.status !== "unused") {
      const reasons = {
        used: "another file uses something defined in it",
        "package-setup": "it holds the setup of every test in its package",
      };
      skip(file, reasons[user.status] ?? "could not check whether another file uses it");
      continue;
    }
    const input = buildInput(file.path, text, subject.path, subject.text);
    if (input.length + QUESTION_CHARS > INPUT_BUDGET_CHARS) {
      skip(file, "too large to send");
      continue;
    }
    // Program code can hold a key too
    if (holdsCredential(input, options.key)) {
      skip(file, "looks as if it holds a credential");
      continue;
    }
    examined.push({ file, absolute, input, text, sha: now.sha, subject, subjectSha: sha256(subject.text) });
  }
  // A file whose earlier write never finished cannot be shown to be Claude's own: kept, and named
  // once. Read only after the checks above, at most as many as a turn examines, and only its hash is kept
  for (const file of unfinishedFiles.slice(0, MAX_FILES_PER_TURN)) {
    const now = fingerprint(join(root, file.path));
    // One that is not on disk (the user refused the write) has nothing to name
    if (now.exists) skip(file, "an earlier write did not finish", "tried", now.sha);
  }
  // Files that git could not place when their write began are kept, and named: nothing says they are Claude's
  for (const file of unsureFiles.slice(0, MAX_FILES_PER_TURN)) {
    const now = fingerprint(join(root, file.path));
    if (now.exists) skip(file, "git could not say whether the file was the user's", "tried", now.sha);
  }
  // The time spent waiting for git is added up, once for calls that overlap, and past the budget it counts as unable to answer
  const budget = gitBudget(GIT_BUDGET_MS);
  const askGit = async (paths, { isAsync = false } = {}) => (isAsync ? budget.askAsync(() => gitIgnoredAsync(root, paths)) : budget.ask(() => gitIgnored(root, paths)));
  // A file git ignores is one its author keeps to this machine: local settings, generated code
  const ignored = await askGit(examined.flatMap((entry) => [entry.file.path, entry.subject.path]));
  const candidates = [];
  for (const entry of examined) {
    if (ignored === null) skip(entry.file, "git could not say whether it is ignored");
    else if (ignored.has(entry.file.path) || ignored.has(entry.subject.path)) skip(entry.file, "ignored by git");
    else candidates.push(entry);
  }

  const deadline = AbortSignal.timeout(TURN_TIMEOUT_MS);
  const errors = {};
  progress.stage = "while asking the gateway and recording its answers";
  const judged = await pool(candidates, MAX_CONCURRENT, async (candidate) => {
    const stored = candidate.file.verdicts.findLast(
      (verdict) =>
        verdict.test === candidate.sha &&
        verdict.subject === candidate.subjectSha &&
        verdict.questions === QUESTION_SET_HASH &&
        verdict.model === options.model &&
        verdict.gateway === gatewayId &&
        validScores(verdict.scores),
    );
    if (stored) {
      // Same test, subject, questions, model and gateway: the stored scores stand, no second
      // request. It still counts as a look, so a file past the per-turn cap gets its turn next
      appendEvent(logFile, { t: "tried", path: candidate.file.path });
      return { ...candidate, scores: stored.scores };
    }
    if (!stillAllowed(candidate.file.path)) {
      skip(candidate.file, "turned off or protected during the check");
      return null;
    }
    // The ignore rules may have changed since the check before the requests began (a request earlier
    // in this turn end, or a long wait for a free slot): asked again for this one file, right before it is sent
    // Asked without holding up the thread, so that a slow git does not use up the time of requests already sent
    const ignoredNow = await askGit([candidate.file.path, candidate.subject.path], { isAsync: true });
    if (ignoredNow === null) {
      skip(candidate.file, "git could not say whether it is ignored");
      return null;
    }
    if (ignoredNow.has(candidate.file.path) || ignoredNow.has(candidate.subject.path)) {
      skip(candidate.file, "ignored by git");
      return null;
    }
    // The user's word may have changed while git was asked: asked again, right before the send
    if (!stillAllowed(candidate.file.path)) {
      skip(candidate.file, "turned off or protected during the check");
      return null;
    }
    const { url, token } = gateway;
    // From here the files are on their way: a failure after this point is not one that "did nothing"
    progress.sent += 1;
    const result = await judge({
      url,
      token,
      model: options.model,
      input: candidate.input,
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
      gateway: gatewayId,
      scores: result.scores,
    });
    return { ...candidate, scores: result.scores };
  });

  progress.stage = "while preparing the answer to Claude";
  const items = [];
  for (const entry of judged) {
    if (entry === null) continue;
    // Only the questions that were asked count, highest score first
    const [question, score] = QUESTIONS.map(({ name }) => [name, entry.scores[name]]).sort((a, b) => b[1] - a[1])[0];
    // Below the cutoff on every question: kept, silently
    if (score < options.cutoff) continue;
    // The test file must still be the one that was judged: otherwise it is someone else's now
    if (fingerprint(entry.absolute).sha !== entry.sha) {
      skip(entry.file, "changed while being checked", "foreign");
      continue;
    }
    // The code under test changed: the score is about an older version, so the test gets a later
    // look. Compared as text, the way it was read for the request
    const subjectNow = fingerprint(join(root, entry.subject.path));
    if (subjectNow.bytes === null || sha256(subjectNow.bytes.toString("utf8")) !== entry.subjectSha) {
      skip(entry.file, "code under test changed while being checked");
      continue;
    }
    if (!stillAllowed(entry.file.path)) {
      skip(entry.file, "turned off or protected during the check");
      continue;
    }
    items.push({ path: entry.file.path, sha: entry.sha, question, score });
  }

  const lines = [];
  // A mode this code does not know: said once, because the user meant something by it
  if (options.unknownMode !== "" && once("mode")) lines.push(message("PUT-MODE", { mode: options.unknownMode }));
  const skippedCount = Object.values(skipped).reduce((sum, count) => sum + count, 0);
  if (skippedCount > 0) lines.push(message("PUT-SKIPPED", { count: skippedCount, reasons: reasonList(skipped) }));
  for (const [code, entry] of Object.entries(errors)) lines.push(message(code, entry));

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
  const output = { decision: "block", reason: message("PUT-SENDBACK", { items, root }) };
  if (lines.length > 0) output.systemMessage = lines.join("\n");
  return finish(`asked Claude to delete ${items.length}`, output);
}

/**
 * Says whether a key is set, and where it comes from, for the status command.
 *
 * @param key - `fingerprint` (null when no key is set) and `source`.
 * @returns `not set`, or `set, from the plugin option "gateway_api_key" (fingerprint ba7816bf8f01)`.
 */
function keyState(key) {
  return key.fingerprint === null ? "not set" : `set, from ${describeKey(key)}`;
}

/**
 * Describes what the hooks last saw, for `/purge-useless-tests:status`.
 *
 * Exists so a user can find out why nothing happened without triggering a check: it reads
 * the project file and the last snapshot, and makes no request. Called by `cli.mjs`, and by
 * {@link onUserPromptExpansion} for the typed command.
 *
 * @param env - Environment of the status command (`CLAUDE_PLUGIN_DATA` and `CLAUDE_PROJECT_DIR` may be given by `--data` and `--project`).
 * @param cwd - Directory the command runs in, used when the project directory is not in the environment.
 * @param live - The options as the hook sees them now (`readOptions`), when the command was typed and a hook
 *   answers it; null when the script is run by hand, which cannot read the plugin's options.
 * @returns Text for the terminal.
 * @throws When no data directory is given (`code` `NO_DATA_DIRECTORY`).
 */
export function status(env, cwd, live = null) {
  const root = realPath(env.CLAUDE_PROJECT_DIR || cwd);
  // The Bash tool does not export the project directory, and its working directory moves with `cd`
  const projectOrigin = env.CLAUDE_PROJECT_DIR ? "" : " (the current directory of this shell; --project <directory> names the project)";
  const { state, key: recorded } = readConsentRecord(dataDir(env), root);
  const consentLine =
    state === "on"
      ? `yes, ${recorded.fingerprint === null ? "with no key set" : `with the key from ${describeKey(recorded)}`}`
      : {
          none: `no (type /${ON_COMMAND} to turn it on)`,
          moved: `no (it was turned on when another directory stood here; type /${ON_COMMAND} again if you mean this one)`,
          unusable: `no (the record cannot be used; type /${ON_COMMAND} again)`,
          old: `no (an earlier version turned it on and did not record the key; type /${ON_COMMAND} again)`,
        }[state];
  /** Compares a key in use with the one the user's word was given for; null when the project is not turned on. */
  const keyCheck = (inUse) =>
    state !== "on"
      ? ""
      : inUse.fingerprint === recorded.fingerprint
        ? "key check: the key in use is the one you turned the project on with"
        : `key check: the key in use is not the one you turned the project on with, so nothing is sent until you type /${ON_COMMAND} again`;
  const project = readProjectFile(root);
  const projectLine = {
    none: "none",
    ok: `${project.keep.length} keep pattern${project.keep.length === 1 ? "" : "s"}`,
    off: 'refuses the plugin (it says "enabled": false), so nothing is checked',
    malformed: `cannot be used (${project.error}), so nothing is checked`,
  }[project.state];
  const lines = [
    "purge-useless-tests status",
    `project: ${root}${projectOrigin}`,
    `turned on by you: ${consentLine}`,
    `project file: ${projectLine}`,
  ];
  const liveKey = live === null ? null : { fingerprint: keyFingerprint(live.key), source: live.keySource };
  // The typed command is answered by a hook, which sees the key as the next turn end will
  if (liveKey !== null) lines.push(`gateway key now: ${keyState(liveKey)}`, keyCheck(liveKey));
  const snapshot = readLatestStatus(dataDir(env), root);
  if (snapshot === null) {
    lines.push(
      "hooks: no turn has ended in this project since the plugin was installed, so the key, model and mode the hooks see are not known yet. They are recorded at the end of the next turn.",
    );
    return lines.filter(Boolean).join("\n");
  }
  const minutes = Math.round(snapshot.ageMs / 60000);
  // The snapshot is a file in the data directory: whatever it holds is shown as plain text, with no control character
  const plain = (value) => String(value ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, "?").slice(0, 300);
  // A snapshot of an earlier version holds no fingerprint; one that holds anything but twelve hexadecimal characters is not shown as one
  const snapshotKey = /^[0-9a-f]{12}$/.test(snapshot.keyFingerprint ?? "")
    ? { fingerprint: snapshot.keyFingerprint, source: snapshot.keySource === "option" ? "option" : "environment" }
    : snapshot.keyPresent === false
      ? { fingerprint: null, source: "none" }
      : null;
  lines.push(
    `hooks last ran: ${minutes} min ago (session ${plain(snapshot.sessionId)})`,
    `gateway key: ${snapshotKey === null ? (snapshot.keyPresent ? "set" : "not set") : keyState(snapshotKey)}`,
    // The key check of the last turn end is shown only when the command could not look at the key now
    liveKey === null && snapshotKey !== null ? keyCheck(snapshotKey) : "",
    `model: ${plain(snapshot.model)}`,
    `cutoff: ${plain(snapshot.cutoff)}`,
    `mode: ${plain(snapshot.mode)}${snapshot.unknownMode ? ` ("${plain(snapshot.unknownMode)}" is not a mode)` : ""}`,
    `gateway: ${plain(snapshot.gateway)}${snapshot.ignoredOverride ? ` (override ${plain(snapshot.ignoredOverride)} refused)` : ""}`,
    `last outcome: ${plain(snapshot.outcome ?? "nothing to do yet")}`,
    "This command sent nothing and changed nothing.",
  );
  return lines.filter(Boolean).join("\n");
}
