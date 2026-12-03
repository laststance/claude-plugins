import { createHash, randomBytes } from "node:crypto";
import {
  appendFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

/** Version stamped on every event line; a log holding another version is not replayed. */
export const LOG_VERSION = 1;

/** Session logs older than this are deleted at turn end. */
const MAX_LOG_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/** A turn-end lock older than this was left by a hook that died; the hook's own time limit is 60 seconds. */
const STALE_LOCK_MS = 90 * 1000;

/**
 * Hashes text or bytes with SHA-256.
 *
 * Exists so file identity is compared the same way everywhere (the send-back shows the
 * same hash `shasum -a 256` prints). Called by the hook handlers and the judge.
 *
 * @param data - Text or bytes.
 * @returns Lowercase hex digest.
 */
export function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

/**
 * Returns the directory the plugin may write to.
 *
 * Exists because Claude Code names the directory per install (`purge-useless-tests-inline` for a
 * plugin loaded with `--plugin-dir`, another one for a marketplace), so no default path can be
 * right: a guessed one would be read by the status command and never written by the hooks. Called
 * by every handler and by `status`.
 *
 * @param env - The hook's environment; `CLAUDE_PLUGIN_DATA` is set by Claude Code, or by the status command's `--data`.
 * @returns The directory path.
 * @throws When the variable is not set or empty; the error's `code` is `NO_DATA_DIRECTORY`.
 */
export function dataDir(env) {
  const dir = env.CLAUDE_PLUGIN_DATA;
  // No data directory means nothing can be recorded or read: say so instead of guessing a path
  if (typeof dir !== "string" || dir.trim() === "") {
    throw Object.assign(new Error("CLAUDE_PLUGIN_DATA is not set"), { code: "NO_DATA_DIRECTORY" });
  }
  return dir;
}

/**
 * Short stable name for a project root, used in state file names.
 *
 * @param root - Absolute project root.
 * @returns Twelve hex characters.
 */
export function projectHash(root) {
  return sha256(root).slice(0, 12);
}

/**
 * Turns a session id into text that is safe in a file name.
 *
 * @param sessionId - Claude Code session id.
 * @returns The id with every character but letters, digits, `_` and `-` replaced by `_`.
 */
export function safeSessionName(sessionId) {
  return String(sessionId).replace(/[^A-Za-z0-9_-]/g, "_");
}

/**
 * Path of one session's event log.
 *
 * @param dir - Data directory from {@link dataDir}.
 * @param root - Absolute project root.
 * @param sessionId - Claude Code session id.
 * @returns Absolute path of the `.jsonl` file.
 */
export function sessionLogPath(dir, root, sessionId) {
  return join(dir, "sessions", `${projectHash(root)}-${safeSessionName(sessionId)}.jsonl`);
}

/**
 * Appends one fact to a session log.
 *
 * Exists because hooks for parallel tool calls run as separate processes: each only
 * appends one small line, so no lock is needed. The line starts and ends with a newline so
 * a truncated earlier line cannot swallow it. Called by every hook handler.
 *
 * @param file - Log path from {@link sessionLogPath}.
 * @param event - The fact; never file contents and never the gateway key.
 */
export function appendEvent(file, event) {
  mkdirSync(join(file, ".."), { recursive: true });
  appendFileSync(file, `\n${JSON.stringify({ v: LOG_VERSION, at: Date.now(), ...event })}\n`);
}

/**
 * Says whether an event has the fields its kind needs.
 *
 * Exists because a syntactically valid line with a missing field must not be read as a
 * fact: a `pre` without `existed` would otherwise look like "the file did not exist".
 *
 * @param event - One parsed log line.
 * @returns True when the event can be replayed.
 */
function isUsable(event) {
  const text = (value) => typeof value === "string" && value !== "";
  const hash = (value) => value === null || text(value);
  const items = (list) => Array.isArray(list) && list.every((item) => text(item?.path) && text(item?.sha));
  if (event.v !== LOG_VERSION || typeof event.at !== "number") return false;
  switch (event.t) {
    case "pre":
      return text(event.path) && typeof event.existed === "boolean" && hash(event.sha) && text(event.prompt);
    case "post":
      return text(event.path) && hash(event.sha) && typeof event.ok === "boolean" && text(event.prompt);
    case "tried":
      // A skip names its reason and the content it was about; a plain look names neither
      return text(event.path) && (event.reason === undefined || (text(event.reason) && hash(event.sha ?? null)));
    case "foreign":
    case "gone":
    case "removed":
    case "failed":
      return text(event.path);
    case "verdict":
      return text(event.path) && text(event.test) && text(event.subject) && event.scores !== null && typeof event.scores === "object";
    case "sentback":
      return text(event.prompt) && items(event.items);
    case "reported":
      return items(event.items);
    default:
      return false;
  }
}

/**
 * Reads a session log back.
 *
 * @param file - Log path from {@link sessionLogPath}.
 * @returns `events` in append order and `complete`, false when any line could not be read
 *   or carries another version (then nothing may be judged from this log).
 */
export function readEvents(file) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { events: [], complete: true };
  }
  const events = [];
  let complete = true;
  for (const line of text.split("\n")) {
    // Blank lines come from the newline written before every record
    if (line.trim() === "") continue;
    try {
      const event = JSON.parse(line);
      // Another version, an unknown kind or a missing field: a fact this code cannot rely on
      if (!isUsable(event)) complete = false;
      else events.push(event);
    } catch {
      complete = false;
    }
  }
  return { events, complete };
}

/**
 * Derives what the session knows about each written file from its event log.
 *
 * Exists so ownership is decided in one place: a file may be judged only when the agent
 * alone created it and every later change to it was the agent's own verified write.
 * Runs at turn end; called by `onStop`.
 *
 * @param events - Events from {@link readEvents}.
 * @returns `files` (by project-relative path), `writePrompts` (prompt ids that wrote a
 *   file), `startPrompts` (prompt ids that began a write, finished or not) and `sentBackPrompts` (prompt id to the items sent back in that turn).
 *
 * @example
 * ```js
 * const view = replay(readEvents(file).events);
 * view.files.get("src/a.test.ts").created; // true when the agent alone created it
 * ```
 */
export function replay(events) {
  const files = new Map();
  const writePrompts = new Set();
  const startPrompts = new Set();
  const sentBackPrompts = new Map();
  const fileFor = (path) => {
    let file = files.get(path);
    if (!file) {
      file = {
        path,
        seen: false,
        firstExisted: null,
        pending: false,
        open: null,
        lastSha: null,
        foreign: false,
        ineligible: false,
        tries: 0,
        gone: false,
        preSha: null,
        preExisted: null,
        unfinished: false,
        unsure: false,
        posted: false,
        skips: new Set(),
        sentBack: false,
        verdicts: [],
        created: false,
      };
      files.set(path, file);
    }
    return file;
  };
  for (const event of events) {
    if (event.t === "pre") {
      // A start whose result never came still means the turn began a write
      startPrompts.add(event.prompt);
      const file = fileFor(event.path);
      if (event.unsure === true) file.unsure = true;
      if (!file.seen) {
        // The first observed write decides ownership for the whole session
        file.seen = true;
        file.firstExisted = event.existed === true;
      } else if (file.pending && (event.sha !== file.preSha || event.existed !== file.preExisted)) {
        // A second write started before the first one finished, and the file is not as it was
        // before the first: the order is ambiguous. When the file is as it was, the first changed
        // nothing (the user refused it at the permission prompt, or another hook did) and is closed
        file.ineligible = true;
        file.unfinished = true;
      }
      // No write of the agent's has been confirmed yet, and the path already holds a file (or git knows
      // one there): it came after an earlier start that failed, and it is not the agent's
      if (!file.posted && event.existed === true) file.firstExisted = true;
      // Content differs from what the agent last wrote: someone else changed the file
      if (file.lastSha !== null && event.sha !== file.lastSha) file.foreign = true;
      // Kept apart from the id, which a host may leave out: an unfinished write must still show
      file.pending = true;
      file.open = event.id;
      file.preSha = event.sha;
      file.preExisted = event.existed;
    } else if (event.t === "failed") {
      const file = fileFor(event.path);
      // The tool reported that it failed: the start that carried this id is closed. A later start
      // still compares the bytes on disk with the last verified write
      if (file.pending && file.open === event.id) {
        file.pending = false;
        file.open = null;
      }
    } else if (event.t === "post") {
      const file = fileFor(event.path);
      // A result without its own start cannot confirm who created the file
      if (!file.pending || file.open !== event.id) file.ineligible = true;
      // The first write must be reported by the tool itself as a creation
      if (file.lastSha === null && event.kind !== "create") file.ineligible = true;
      // The tool started from content other than what was on disk before it ran
      if (typeof event.orig === "string" && event.orig !== file.preSha) file.foreign = true;
      file.pending = false;
      file.open = null;
      file.posted = true;
      // The bytes on disk were not what the tool wrote
      if (event.ok !== true) file.foreign = true;
      file.lastSha = event.sha ?? null;
      writePrompts.add(event.prompt);
    } else if (event.t === "tried") {
      const file = fileFor(event.path);
      file.tries += 1;
      // A skip is remembered with the content it was about, so that the same one is not told twice
      if (typeof event.reason === "string") file.skips.add(`${event.reason}\u0000${event.sha ?? ""}`);
    } else if (event.t === "foreign") {
      // Seen changed by someone else at turn end: never the agent's file again
      fileFor(event.path).foreign = true;
    } else if (event.t === "gone") {
      // Seen deleted at turn end: nothing left to judge
      fileFor(event.path).gone = true;
    } else if (event.t === "verdict") {
      const file = fileFor(event.path);
      file.tries += 1;
      file.verdicts.push(event);
    } else if (event.t === "sentback") {
      sentBackPrompts.set(event.prompt, event.items);
      for (const item of event.items) fileFor(item.path).sentBack = true;
    } else if (event.t === "reported") {
      // Report mode names a file once per content, without making it ineligible
      for (const item of event.items) fileFor(item.path).reported = item.sha;
    }
  }
  for (const file of files.values()) {
    // A write still without its result leaves the file's state unknown
    file.created =
      file.firstExisted === false && !file.foreign && !file.ineligible && !file.gone && !file.pending && file.lastSha !== null;
    // Whether it is that, or an overlap, that keeps a file from being judged: the user is told once
    file.unfinished ||= file.pending;
  }
  return { files, writePrompts, startPrompts, sentBackPrompts };
}

/**
 * Publishes what the turn-end hook last saw, for the status command.
 *
 * Exists because a script run through Bash cannot read the plugin's options; only the
 * turn-end hook writes this, one file per project and session, by rename so a reader never
 * sees half a file. Called by `onStop`.
 *
 * @param dir - Data directory.
 * @param root - Absolute project root.
 * @param sessionId - Claude Code session id.
 * @param snapshot - Plain data to show; never the key itself.
 */
export function writeStatus(dir, root, sessionId, snapshot) {
  const folder = join(dir, "status");
  mkdirSync(folder, { recursive: true });
  const target = join(folder, `${projectHash(root)}-${safeSessionName(sessionId)}.json`);
  const temporary = `${target}.${process.pid}.tmp`;
  let outcome = snapshot.outcome;
  if (outcome === null) {
    // A turn with nothing to do keeps the last outcome worth explaining
    try {
      outcome = JSON.parse(readFileSync(target, "utf8")).outcome ?? null;
    } catch {
      outcome = null;
    }
  }
  writeFileSync(temporary, JSON.stringify({ ...snapshot, outcome, root, sessionId }, null, 2));
  renameSync(temporary, target);
}

/**
 * Finds the newest status snapshot of a project.
 *
 * @param dir - Data directory.
 * @param root - Absolute project root.
 * @returns The snapshot with `ageMs`, or null when no turn-end hook has run for the project.
 */
export function readLatestStatus(dir, root) {
  const folder = join(dir, "status");
  const prefix = `${projectHash(root)}-`;
  let newest = null;
  let names = [];
  try {
    names = readdirSync(folder);
  } catch {
    return null;
  }
  for (const name of names) {
    // Other projects' snapshots and half-written temporaries are not this project's status
    if (!name.startsWith(prefix) || !name.endsWith(".json")) continue;
    let modified;
    try {
      modified = statSync(join(folder, name)).mtimeMs;
    } catch {
      // Gone since the listing, or a link that leads nowhere: not a snapshot
      continue;
    }
    if (newest === null || modified > newest.modified) newest = { name, modified };
  }
  if (newest === null) return null;
  try {
    const snapshot = JSON.parse(readFileSync(join(folder, newest.name), "utf8"));
    // Anything but an object (a file someone else put there) is no snapshot
    if (typeof snapshot !== "object" || snapshot === null || Array.isArray(snapshot)) return null;
    return { ...snapshot, ageMs: Date.now() - newest.modified };
  } catch {
    return null;
  }
}

/**
 * Claims a once-only notice.
 *
 * Exists so "this project has not opted in" is said once per project, not every turn.
 * Called by `onStop`.
 *
 * @param dir - Data directory.
 * @param name - Marker name.
 * @returns True for the first caller, false afterwards.
 */
export function claimOnce(dir, name) {
  const folder = join(dir, "markers");
  mkdirSync(folder, { recursive: true });
  try {
    writeFileSync(join(folder, name), "", { flag: "wx" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Claims the right to check the turn end of one session.
 *
 * Exists because two turn-end hooks of one session (the same session resumed in two terminals)
 * would each read the session record before the other wrote its verdict and its send-back, and
 * both could send the same file to the gateway. The hook that holds the lock checks; the other
 * leaves its files to a later look. The claim is a file created with the `wx` flag, so only one
 * process can make it, as {@link claimOnce} does. Its name carries the number of the time slot
 * (as long as the limit after which a lock counts as left behind by a hook that was killed), so
 * a stale lock is never deleted or taken over: it belongs to an earlier slot and is not looked at
 * again, and the lock of the slot before the current one still holds while it is young. The file
 * holds a token of its own, and the lock is released only while the file still holds it. Called
 * by `onStop`, which releases it at its end.
 *
 * @param dir - Data directory.
 * @param root - Absolute project root.
 * @param sessionId - Claude Code session id.
 * @param now - Current time in milliseconds.
 * @returns A function that releases the lock, or null when another check of this session holds it.
 * @throws When the lock folder cannot be written.
 */
export function lockTurnEnd(dir, root, sessionId, now = Date.now()) {
  const folder = join(dir, "locks");
  mkdirSync(folder, { recursive: true });
  const slot = Math.floor(now / STALE_LOCK_MS);
  const fileOf = (number) => join(folder, `${projectHash(root)}-${safeSessionName(sessionId)}-${number}.lock`);
  try {
    // A check that began in the slot before and is still within its time limit is still running
    if (now - lstatSync(fileOf(slot - 1)).mtimeMs <= STALE_LOCK_MS) return null;
  } catch {
    // No lock of the slot before
  }
  const file = fileOf(slot);
  // Tells this holder's lock from the one of whoever holds the path later
  const token = `${process.pid}-${randomBytes(8).toString("hex")}`;
  try {
    writeFileSync(file, token, { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    // A lock of this slot is younger than the limit by construction: held
    return null;
  }
  return () => {
    try {
      if (readFileSync(file, "utf8") === token) rmSync(file, { force: true });
    } catch {
      // Already gone
    }
  };
}

/**
 * The names the plugin gives its own files, by folder: a project hash, a session and an ending.
 * The snapshot may also be a half-written `.json.<pid>.tmp`.
 */
const OWN_NAMES = {
  sessions: /^[0-9a-f]{12}-[A-Za-z0-9_-]+\.jsonl$/,
  status: /^[0-9a-f]{12}-[A-Za-z0-9_-]+\.json(?:\.\d+\.tmp)?$/,
  markers: /^[0-9a-f]{12}-[A-Za-z0-9_-]+$/,
  locks: /^[0-9a-f]{12}-[A-Za-z0-9_-]+\.lock$/,
};

/**
 * Deletes a few old session logs, status snapshots and once-only markers.
 *
 * Exists so the data directory does not grow for ever. It deletes only what the plugin itself
 * wrote: a regular file whose name follows the plugin's pattern for its folder, in a folder that
 * is a directory and not a link. Anything else in there is not the plugin's to delete, and a link
 * would lead the deletion to a file elsewhere. Runs at turn end; called by `onStop`.
 *
 * @param dir - Data directory.
 * @param now - Current time in milliseconds.
 * @returns Number of files deleted (at most 20 per call).
 */
export function pruneOld(dir, now = Date.now()) {
  let deleted = 0;
  for (const [folder, ownName] of Object.entries(OWN_NAMES)) {
    const path = join(dir, folder);
    let names = [];
    try {
      // A link in the folder's place leads to files that are not the plugin's
      if (!lstatSync(path).isDirectory()) continue;
      names = readdirSync(path);
    } catch {
      continue;
    }
    for (const name of names) {
      // Bounded work per turn end
      if (deleted >= 20) return deleted;
      // A file that is not named like the plugin's own was put there by someone else
      if (!ownName.test(name)) continue;
      const file = join(path, name);
      try {
        const stats = lstatSync(file);
        // Only a regular file: a link, a directory or a pipe is not one the plugin wrote
        if (stats.isFile() && now - stats.mtimeMs > MAX_LOG_AGE_MS) {
          rmSync(file, { force: true });
          deleted += 1;
        }
      } catch {
        // Another session deleted it first
      }
    }
  }
  return deleted;
}
