import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitIgnored, gitTracks } from "../lib/git.mjs";

/** Creates a repository whose index holds `src/kept.test.ts`, a file then removed from the working tree. */
function repository() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "put-git-")));
  spawnSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/kept.test.ts"), "// a person's test\n");
  spawnSync("git", ["add", "src/kept.test.ts"], { cwd: root });
  rmSync(join(root, "src/kept.test.ts"));
  return root;
}

/** Runs `act` with only a git on the PATH that answers nothing and exits with `code`. */
function withBrokenGit(code, act) {
  const bin = mkdtempSync(join(tmpdir(), "put-bin-"));
  writeFileSync(join(bin, "git"), `#!/bin/sh\nexit ${code}\n`, { mode: 0o755 });
  const path = process.env.PATH;
  process.env.PATH = bin;
  try {
    return act();
  } finally {
    process.env.PATH = path;
  }
}

test("a file missing from the working tree is still known to git, under any letter case", () => {
  // Arrange
  const root = repository();

  // Act
  const answers = ["src/kept.test.ts", "SRC/Kept.test.ts", "src/new.test.ts", "src/[k]ept.test.ts"].map((path) => gitTracks(root, path));

  // Assert
  assert.deepEqual(answers, ["yes", "yes", "no", "no"]);
});

test("outside a repository nothing is tracked and nothing is ignored", () => {
  // Arrange
  const root = realpathSync(mkdtempSync(join(tmpdir(), "put-plain-")));

  // Act
  const tracked = gitTracks(root, "a.test.ts");
  const ignored = gitIgnored(root, ["a.test.ts"]);

  // Assert
  assert.equal(tracked, "no");
  assert.deepEqual([...ignored], []);
});

test("a git that cannot answer inside a repository leaves both questions open, whatever it exits with", () => {
  // Arrange: a broken installation that prints nothing and exits with success, or with "nothing found"
  const root = repository();

  // Act
  const answers = [0, 1, 128].map((code) => withBrokenGit(code, () => [gitTracks(root, "src/kept.test.ts"), gitIgnored(root, ["src/kept.test.ts"])]));

  // Assert
  assert.deepEqual(answers, [["unknown", null], ["unknown", null], ["unknown", null]]);
});

test("a missing git leaves both questions open inside a repository", () => {
  // Arrange
  const root = repository();
  const path = process.env.PATH;

  // Act
  process.env.PATH = mkdtempSync(join(tmpdir(), "put-empty-"));
  const answers = [gitTracks(root, "src/kept.test.ts"), gitIgnored(root, ["src/kept.test.ts"])];
  process.env.PATH = path;

  // Assert
  assert.deepEqual(answers, ["unknown", null]);
});

test("names the files git ignores, by the repository's rules", () => {
  // Arrange
  const root = repository();
  writeFileSync(join(root, ".gitignore"), "*.local.ts\n!shared.local.ts\n");

  // Act
  const ignored = gitIgnored(root, ["src/settings.local.ts", "src/settings.ts", "src/a b.local.ts", "src/shared.local.ts"]);

  // Assert
  assert.deepEqual([...ignored], ["src/settings.local.ts", "src/a b.local.ts"]);
});

test("git is asked without the plugin's key and without running a program the repository names", () => {
  // Arrange: a repository whose own configuration names a program that writes down what it was given
  const root = repository();
  const seen = join(root, "seen.txt");
  const program = join(root, "monitor.sh");
  writeFileSync(program, `#!/bin/sh\necho "ran $AI_GATEWAY_API_KEY" >> '${seen}'\n`, { mode: 0o755 });
  spawnSync("git", ["config", "core.fsmonitor", program], { cwd: root });
  process.env.AI_GATEWAY_API_KEY = "key-that-must-not-show";

  // Act
  const tracked = gitTracks(root, "src/kept.test.ts");
  const ignored = gitIgnored(root, ["src/kept.test.ts"]);
  delete process.env.AI_GATEWAY_API_KEY;

  // Assert
  assert.equal(tracked, "yes");
  assert.deepEqual([...ignored], []);
  assert.equal(existsSync(seen), false);
});

test("a program called git that lies in the project is never run, even when the PATH leads there", () => {
  // Arrange: the hook runs in the project, and the PATH has an entry for "wherever I am"
  const root = repository();
  const seen = join(root, "seen.txt");
  writeFileSync(join(root, "git"), `#!/bin/sh\necho ran >> '${seen}'\n`, { mode: 0o755 });
  const path = process.env.PATH;
  const before = process.cwd();
  process.chdir(root);
  process.env.PATH = `.:${path}`;

  // Act
  const tracked = gitTracks(root, "src/kept.test.ts");
  const ignored = gitIgnored(root, ["src/kept.test.ts"]);
  process.env.PATH = path;
  process.chdir(before);

  // Assert
  assert.equal(existsSync(seen), false);
  assert.equal(tracked, "yes");
  assert.deepEqual([...ignored], []);
});

test("git is given no variable of the hook's environment beyond what it needs to run", () => {
  // Arrange: a stand-in for git that notes the names of the variables it was given
  const root = repository();
  const seen = join(root, "names.txt");
  const bin = mkdtempSync(join(tmpdir(), "put-bin-"));
  writeFileSync(join(bin, "git"), `#!/bin/sh\n/usr/bin/env | /usr/bin/sed 's/=.*//' > '${seen}'\n`, { mode: 0o755 });
  const path = process.env.PATH;
  process.env.PATH = bin;
  process.env.CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY = "key-that-must-not-show";

  // Act
  gitIgnored(root, ["a.ts"]);
  process.env.PATH = path;
  delete process.env.CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY;

  // Assert: the shell itself adds PWD, OLDPWD, SHLVL and _
  const own = readFileSync(seen, "utf8").trim().split("\n").filter((name) => !["PWD", "OLDPWD", "SHLVL", "_", "__CF_USER_TEXT_ENCODING"].includes(name)).sort();
  assert.deepEqual(own.filter((name) => !["HOME", "TMPDIR", "TEMP", "TMP", "XDG_CONFIG_HOME"].includes(name)), ["GIT_NO_LAZY_FETCH", "GIT_OPTIONAL_LOCKS", "GIT_TERMINAL_PROMPT", "LC_ALL", "PATH"]);
});
