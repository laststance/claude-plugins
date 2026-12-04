import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectHash } from "./state.mjs";

/** Version written into a consent record; a record of another version grants nothing. */
const RECORD_VERSION = 2;

/** The version before the key was recorded: its record says nothing about which key the user meant. */
const RECORD_VERSION_WITHOUT_KEY = 1;

/** Largest consent record, in bytes, that is read. */
const MAX_RECORD_BYTES = 4096;

/** Where a key can come from, as recorded: the plugin option, the environment variable, or nowhere. */
const KEY_SOURCES = new Set(["option", "environment", "none"]);

/**
 * Directory that holds the consent records, one per project.
 *
 * @param dir - The plugin's data directory.
 * @returns Absolute path.
 */
export function consentDir(dir) {
  return join(dir, "consent");
}

/**
 * Path of one project's consent record.
 *
 * @param dir - The plugin's data directory.
 * @param root - Absolute project root with links resolved.
 * @returns Absolute path of the JSON file.
 */
function recordPath(dir, root) {
  return join(consentDir(dir), `${projectHash(root)}.json`);
}

/**
 * Describes a directory by what another directory at the same path would not share.
 *
 * Exists because a path says nothing about what stands there now: the user may have deleted
 * the project they turned on and cloned another one in its place. Called by
 * {@link turnOn} and {@link readConsentRecord}.
 *
 * @param root - Absolute project root.
 * @returns Device, inode and birth time, as text so that no digit is lost.
 * @throws When the directory cannot be read.
 */
function identityOf(root) {
  const stats = statSync(root, { bigint: true });
  return { dev: String(stats.dev), ino: String(stats.ino), born: String(stats.birthtimeNs) };
}

/**
 * Records that the user turned the plugin on for a project, and with which key.
 *
 * Exists because code may leave the machine only on the user's own word. The record is kept
 * outside the project, so nothing that arrives with a repository, an archive or a template
 * can stand for it. It also holds the fingerprint of the key in use at that moment (never the key)
 * and where the key came from, so that a key that a project swaps in afterwards is not used on the
 * strength of a word that was given for another one. Runs when the user types the plugin's `on`
 * command; called by `onUserPromptExpansion`.
 *
 * @param dir - The plugin's data directory.
 * @param root - Absolute project root with links resolved.
 * @param key - The key in use: `fingerprint` (from `keyFingerprint`, null when no key is set) and
 *   `source` (`option`, `environment` or `none`).
 * @throws When the project or the data directory cannot be used; nothing is turned on then.
 *
 * @example
 * ```js
 * turnOn(dataDir(process.env), "/Users/me/app", { fingerprint: "ba7816bf8f01", source: "environment" });
 * readConsentRecord(dataDir(process.env), "/Users/me/app").state; // "on"
 * ```
 */
export function turnOn(dir, root, key = { fingerprint: null, source: "none" }) {
  const file = recordPath(dir, root);
  const temporary = `${file}.${process.pid}.tmp`;
  mkdirSync(consentDir(dir), { recursive: true, mode: 0o700 });
  const record = { v: RECORD_VERSION, root, ...identityOf(root), key: { fp: key.fingerprint, source: key.source }, at: new Date().toISOString() };
  // A leftover of a run that was cut short, or a link someone put there, must not be written through
  rmSync(temporary, { force: true });
  writeFileSync(temporary, JSON.stringify(record, null, 2), { mode: 0o600, flag: "wx" });
  renameSync(temporary, file);
}

/**
 * Forgets that the user turned the plugin on for a project.
 *
 * Runs when the user types the plugin's `off` command; called by `onUserPromptExpansion`.
 *
 * @param dir - The plugin's data directory.
 * @param root - Absolute project root with links resolved.
 */
export function turnOff(dir, root) {
  rmSync(recordPath(dir, root), { force: true });
}

/**
 * Reads the user's word for a project, with the key it was given for.
 *
 * Runs at turn end and before every request; called by `onStop` and `status`.
 *
 * @param dir - The plugin's data directory.
 * @param root - Absolute project root with links resolved.
 * @returns `state`: `on`; `none` (never turned on, or turned off again); `moved` (turned on for
 *   another directory that stood at this path); `old` (turned on by a version that did not record
 *   the key, so nothing says which key the user meant); or `unusable` (a record that is a link, is
 *   writable by others, belongs to someone else or cannot be read). Only `on` grants anything.
 *   `key` is `{ fingerprint, source }` of the key the user turned the project on with, for `on`
 *   only; `null` otherwise.
 */
export function readConsentRecord(dir, root) {
  const file = recordPath(dir, root);
  const refuse = (state) => ({ state, key: null });
  let stats;
  try {
    stats = lstatSync(file);
  } catch (error) {
    // Only "no such file" means the user never said yes
    return refuse(error.code === "ENOENT" || error.code === "ENOTDIR" ? "none" : "unusable");
  }
  // Not this code's own file: a link, a directory, or something far larger than a record
  if (!stats.isFile() || stats.size > MAX_RECORD_BYTES) return refuse("unusable");
  // Someone else could have written it (not a question Windows answers this way)
  if (process.getuid && (stats.uid !== process.getuid() || (stats.mode & 0o022) !== 0)) return refuse("unusable");
  try {
    const record = JSON.parse(readFileSync(file, "utf8"));
    if ((record?.v !== RECORD_VERSION && record?.v !== RECORD_VERSION_WITHOUT_KEY) || record.root !== root) return refuse("unusable");
    const now = identityOf(root);
    // Another directory stands at the path now: it was never the one the user meant
    if (record.dev !== now.dev || record.ino !== now.ino || record.born !== now.born) return refuse("moved");
    // The word was given before the key was recorded: it must be given again, with the key in view
    if (record.v === RECORD_VERSION_WITHOUT_KEY) return refuse("old");
    const { fp, source } = record.key ?? {};
    const isFingerprint = fp === null || (typeof fp === "string" && /^[0-9a-f]{12}$/.test(fp));
    // A key entry that is not what `turnOn` writes (and a source that does not fit its fingerprint) is no word
    if (!isFingerprint || !KEY_SOURCES.has(source) || (fp === null) !== (source === "none")) return refuse("unusable");
    return { state: "on", key: { fingerprint: fp, source } };
  } catch {
    return refuse("unusable");
  }
}

/**
 * Says whether the user turned the plugin on for a project, whatever key the word was given for.
 *
 * Exists for a caller that only asks whether a project is on (the Codex entry's start-of-turn
 * context, the tests); the turn end, which sends something, reads {@link readConsentRecord} and
 * compares the key. Called by the Codex entry and the tests.
 *
 * @param dir - The plugin's data directory.
 * @param root - Absolute project root with links resolved.
 * @returns The `state` of {@link readConsentRecord}.
 */
export function readConsent(dir, root) {
  return readConsentRecord(dir, root).state;
}
