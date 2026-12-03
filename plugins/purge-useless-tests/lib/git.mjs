import { spawnSync } from "node:child_process";
import { lstatSync } from "node:fs";
import { dirname, join } from "node:path";

/** Time allowed for one question to git. */
const TIMEOUT_MS = 2000;

/** Variables git may see: enough to run and to find the user's own ignore rules, nothing of the plugin's. */
const PASSED_ON = ["PATH", "HOME", "USERPROFILE", "XDG_CONFIG_HOME", "SystemRoot", "TMPDIR", "TEMP", "TMP"];

/**
 * Asks git one question about a project.
 *
 * Exists so every question is asked the same careful way: never by a program called `git` that
 * lies in the project, without the hook's environment, which holds the gateway key, and with
 * the setting off that makes git run a program named in the repository's own configuration.
 * Called by {@link gitTracks} and {@link gitIgnored}.
 *
 * @param root - Absolute project root.
 * @param args - The git command and its arguments.
 * @param input - Text for git's standard input.
 * @returns git's exit status (null when it did not run or took too long) and its output.
 */
function askGit(root, args, input = "") {
  const env = { GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1", LC_ALL: "C" };
  for (const name of PASSED_ON) {
    // A variable that is not set must stay unset rather than become the text "undefined"
    if (typeof process.env[name] === "string") env[name] = process.env[name];
  }
  const result = spawnSync("git", ["-C", root, "-c", "core.fsmonitor=false", ...args], {
    // Not the project: Windows looks for a program there first, and a relative PATH entry leads there
    cwd: dirname(process.execPath),
    encoding: "utf8",
    env,
    input,
    stdio: ["pipe", "pipe", "ignore"],
    timeout: TIMEOUT_MS,
  });
  return { status: result.status, stdout: typeof result.stdout === "string" ? result.stdout : "" };
}

/**
 * Says whether a repository is at or above a directory, by looking for `.git` itself.
 *
 * Exists because git's failure to answer means two things: there is no repository, or there
 * is one and git is missing, broken or refuses it. Called when git gave no answer.
 *
 * @param root - Absolute project root.
 * @returns False only when no directory up to the top holds a `.git`.
 */
function insideRepository(root) {
  for (let directory = root; ; directory = dirname(directory)) {
    try {
      lstatSync(join(directory, ".git"));
      return true;
    } catch (error) {
      // Anything but "no such file" leaves open whether one is there
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") return true;
    }
    // The top of the filesystem
    if (dirname(directory) === directory) return false;
  }
}

/**
 * Says whether the last commit holds a file that the index no longer has, that is, whether the
 * deletion of a committed file is staged.
 *
 * @param root - Absolute project root.
 * @param path - Project-relative path with forward slashes.
 * @returns `yes`, `no` (also when nothing is committed yet), or `unknown` (git did not answer).
 */
function committedAndUnstaged(root, path) {
  const head = askGit(root, ["rev-parse", "--verify", "--quiet", "HEAD"]);
  // A repository with no commit holds nothing in its last one
  if (head.status === 1 && head.stdout.trim() === "") return "no";
  if (head.status !== 0 || !/^[0-9a-f]{40,64}$/.test(head.stdout.trim())) return "unknown";
  // Files that the last commit has and the index does not: the index is compared with it
  const { status, stdout } = askGit(root, ["diff-index", "--cached", "--name-only", "--diff-filter=D", "-z", "HEAD", "--", `:(icase,literal)${path}`]);
  if (status !== 0) return "unknown";
  return stdout === "" ? "no" : "yes";
}

/**
 * Says whether git has a file in its index, under any letter case, and with `includeHead` in the
 * last commit too.
 *
 * Exists because a file missing from the working tree can still be the user's: deleting
 * what Claude writes in its place, and committing that, would delete theirs. With `includeHead`
 * a committed file whose deletion is staged counts as known as well: it is the user's even though
 * the index no longer lists it. Runs before Claude's first write to a path that does not exist
 * (with `includeHead`) and when a removal is checked (without it: a staged deletion is a removal);
 * called by `onPreToolUse` and `onStop`.
 *
 * @param root - Absolute project root.
 * @param path - Project-relative path with forward slashes.
 * @param options - `includeHead`: also look in the last commit.
 * @returns `yes`, `no`, or `unknown` (a repository is there and git did not answer).
 */
export function gitTracks(root, path, { includeHead = false } = {}) {
  // An empty answer means "not tracked" only from a git that demonstrably answers here
  if (askGit(root, ["rev-parse", "--is-inside-work-tree"]).stdout.trim() === "true") {
    const { status, stdout } = askGit(root, ["ls-files", "--cached", "-z", "--", `:(icase,literal)${path}`]);
    if (status === 0 && stdout !== "") return "yes";
    if (status === 0 && !includeHead) return "no";
    if (status === 0) {
      const committed = committedAndUnstaged(root, path);
      if (committed !== "unknown") return committed;
    }
  }
  return insideRepository(root) ? "unknown" : "no";
}

/**
 * Finds which of some files git ignores.
 *
 * Exists because an ignored file is one its author keeps to this machine, local settings
 * with credentials among them. Runs at turn end over every file about to be sent; called by
 * `onStop`.
 *
 * @param root - Absolute project root.
 * @param paths - Project-relative paths with forward slashes.
 * @returns The ignored paths, or null when a repository is there and git did not answer.
 */
export function gitIgnored(root, paths) {
  if (paths.length === 0) return new Set();
  // With -v -n git repeats every path it was asked about, in records of four fields: the rule's
  // file, line and pattern, then the path. So a path it did not answer for shows
  const { stdout } = askGit(root, ["check-ignore", "-v", "-n", "-z", "--stdin"], paths.map((path) => `${path}\0`).join(""));
  const fields = stdout.split("\0");
  const ignored = new Set();
  const answered = new Set();
  for (let index = 0; index + 3 < fields.length; index += 4) {
    const pattern = fields[index + 2];
    const path = fields[index + 3];
    answered.add(path);
    // A rule that starts with `!` takes the file back in
    if (pattern !== "" && !pattern.startsWith("!")) ignored.add(path);
  }
  if (paths.every((path) => answered.has(path))) return ignored;
  return insideRepository(root) ? null : new Set();
}
