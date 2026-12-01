import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectHash } from "./state.mjs";

/** Version written into a consent record; a record of another version grants nothing. */
const RECORD_VERSION = 1;

/** Largest consent record, in bytes, that is read. */
const MAX_RECORD_BYTES = 4096;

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
 * {@link turnOn} and {@link readConsent}.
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
 * Records that the user turned the plugin on for a project.
 *
 * Exists because code may leave the machine only on the user's own word. The record is kept
 * outside the project, so nothing that arrives with a repository, an archive or a template
 * can stand for it. Runs when the user types the plugin's `on` command; called by
 * `onUserPromptExpansion`.
 *
 * @param dir - The plugin's data directory.
 * @param root - Absolute project root with links resolved.
 * @throws When the project or the data directory cannot be used; nothing is turned on then.
 *
 * @example
 * ```js
 * turnOn(dataDir(process.env), "/Users/me/app");
 * readConsent(dataDir(process.env), "/Users/me/app"); // "on"
 * ```
 */
export function turnOn(dir, root) {
  const file = recordPath(dir, root);
  const temporary = `${file}.${process.pid}.tmp`;
  mkdirSync(consentDir(dir), { recursive: true, mode: 0o700 });
  const record = { v: RECORD_VERSION, root, ...identityOf(root), at: new Date().toISOString() };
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
 * Says whether the user turned the plugin on for a project.
 *
 * Runs at turn end and before every request; called by `onStop` and `status`.
 *
 * @param dir - The plugin's data directory.
 * @param root - Absolute project root with links resolved.
 * @returns `on`; `none` (never turned on, or turned off again); `moved` (turned on for
 *   another directory that stood at this path); or `unusable` (a record that is a link, is
 *   writable by others, belongs to someone else or cannot be read). Only `on` grants anything.
 */
export function readConsent(dir, root) {
  const file = recordPath(dir, root);
  let stats;
  try {
    stats = lstatSync(file);
  } catch (error) {
    // Only "no such file" means the user never said yes
    return error.code === "ENOENT" || error.code === "ENOTDIR" ? "none" : "unusable";
  }
  // Not this code's own file: a link, a directory, or something far larger than a record
  if (!stats.isFile() || stats.size > MAX_RECORD_BYTES) return "unusable";
  // Someone else could have written it (not a question Windows answers this way)
  if (process.getuid && (stats.uid !== process.getuid() || (stats.mode & 0o022) !== 0)) return "unusable";
  try {
    const record = JSON.parse(readFileSync(file, "utf8"));
    if (record?.v !== RECORD_VERSION || record.root !== root) return "unusable";
    const now = identityOf(root);
    // Another directory stands at the path now: it was never the one the user meant
    return record.dev === now.dev && record.ino === now.ino && record.born === now.born ? "on" : "moved";
  } catch {
    return "unusable";
  }
}
