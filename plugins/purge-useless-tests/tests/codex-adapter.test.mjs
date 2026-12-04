import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ENTRY, codexDataDir, codexEnv, forCodex, hooksConfig, setConsent } from "../codex/adapter.mjs";
import { readConsent } from "../lib/consent.mjs";
import { MESSAGES, message } from "../lib/messages.mjs";

/** Values for every message code, so that a code added later has to be checked here too. */
const SAMPLES = {
  "PUT-ON": { root: "/work/app", refusedBy: "" },
  "PUT-OFF": { root: "/work/app" },
  "PUT-NOT-ENABLED": { count: 2 },
  "PUT-NO-KEY": { count: 2 },
  "PUT-GATEWAY": { count: 1, detail: "HTTP 401" },
  "PUT-TIMEOUT": { count: 1 },
  "PUT-SKIPPED": { count: 1, reasons: "1 changed after Claude wrote it" },
  "PUT-KEPT": {},
  "PUT-STILL-THERE": { paths: ["src/a.test.ts"] },
  "PUT-INTERNAL": { stage: "while checking the turn end", code: "ENOSPC", where: "lib/state.mjs:1:1", sent: 1 },
  "PUT-GUARD": {},
  "PUT-GUARD-FAILED": { stage: "reading its event", code: "EINVAL" },
  "PUT-KEY-CHANGED": { was: { fingerprint: "ba7816bf8f01", source: "environment" }, now: { fingerprint: "0123456789ab", source: "environment" } },
  "PUT-REPORT": { items: [{ path: "src/a.test.ts", sha: "0123456789abcdef", question: "trivial_subject", score: 0.97 }] },
  "PUT-CONFIG": { detail: "this project was turned on when another directory stood at /work/app; type /purge-useless-tests:on again if you mean this one" },
  "PUT-MODE": { mode: "loud" },
  "PUT-NODE": { version: "18.0.0" },
  "PUT-STATE": {},
  "PUT-SENDBACK": { items: [{ path: "src/a.test.ts", sha: "0123456789abcdef", question: "trivial_subject", score: 0.97 }], root: "/work/app" },
};

/** A project folder and a data folder, with links resolved. */
function folders() {
  return { root: realpathSync(mkdtempSync(join(tmpdir(), "put-codex-root-"))), data: mkdtempSync(join(tmpdir(), "put-codex-data-")) };
}

test("the data folder is the one named by PURGE_USELESS_TESTS_DATA, else purge-useless-tests inside CODEX_HOME, else inside ~/.codex", () => {
  // Arrange
  const withOverride = { PURGE_USELESS_TESTS_DATA: "/srv/put", CODEX_HOME: "/srv/codex", HOME: "/home/me" };
  const withCodexHome = { CODEX_HOME: "/srv/codex", HOME: "/home/me" };
  const plain = { HOME: "/home/me" };

  // Act
  const folderOf = (env) => codexDataDir(env);

  // Assert
  assert.equal(folderOf(withOverride), "/srv/put");
  assert.equal(folderOf(withCodexHome), "/srv/codex/purge-useless-tests");
  assert.equal(folderOf(plain), "/home/me/.codex/purge-useless-tests");
});

test("the environment handed to the shared code drops Claude Code's variables and carries the Codex version's folder and options", () => {
  // Arrange
  const env = {
    PATH: "/usr/bin",
    AI_GATEWAY_API_KEY: "key-from-the-shell",
    CLAUDE_PROJECT_DIR: "/claude/project",
    CLAUDE_PLUGIN_DATA: "/claude/data",
    CLAUDE_PLUGIN_ROOT: "/claude/plugin",
    CLAUDE_PLUGIN_OPTION_MODE: "report",
    CLAUDE_CODE_SESSION_ID: "kept: it is not one of the plugin's variables",
    CODEX_HOME: "/srv/codex",
    PURGE_USELESS_TESTS_MODEL: "vendor/model-1",
    PURGE_USELESS_TESTS_CUTOFF: "0.95",
    PURGE_USELESS_TESTS_MODE: "send-back",
  };

  // Act
  const shared = codexEnv(env);

  // Assert
  assert.deepEqual(shared, {
    PATH: "/usr/bin",
    AI_GATEWAY_API_KEY: "key-from-the-shell",
    CLAUDE_CODE_SESSION_ID: "kept: it is not one of the plugin's variables",
    CODEX_HOME: "/srv/codex",
    PURGE_USELESS_TESTS_MODEL: "vendor/model-1",
    PURGE_USELESS_TESTS_CUTOFF: "0.95",
    PURGE_USELESS_TESTS_MODE: "send-back",
    CLAUDE_PLUGIN_DATA: "/srv/codex/purge-useless-tests",
    CLAUDE_PLUGIN_OPTION_model: "vendor/model-1",
    CLAUDE_PLUGIN_OPTION_cutoff: "0.95",
    CLAUDE_PLUGIN_OPTION_mode: "send-back",
  });
});

test("no line the user or the agent reads in Codex tells them to type a slash command, set a plugin option or ask Claude", () => {
  // Arrange
  const codes = Object.keys(MESSAGES);

  // Act
  const lines = Object.fromEntries(
    codes.map((code) => {
      assert.ok(code in SAMPLES, `add a sample for ${code} to SAMPLES in tests/codex-adapter.test.mjs, and check that its Codex wording reads right`);
      return [code, forCodex(message(code, SAMPLES[code]))];
    }),
  );

  // Assert
  for (const [code, line] of Object.entries(lines)) {
    assert.doesNotMatch(line, /\/purge-useless-tests:|plugin option|Claude\b|"mode"/, `${code}: ${line}`);
  }
});

test("the lines that name a command or a setting are worded for Codex, with the script's own path", () => {
  // Arrange
  const on = `\`node "${ENTRY}" on\``;
  const off = `\`node "${ENTRY}" off\``;

  // Act
  const lines = {
    on: forCodex(message("PUT-ON", SAMPLES["PUT-ON"])),
    noKey: forCodex(message("PUT-NO-KEY", SAMPLES["PUT-NO-KEY"])),
    mode: forCodex(message("PUT-MODE", SAMPLES["PUT-MODE"])),
    moved: forCodex(message("PUT-CONFIG", SAMPLES["PUT-CONFIG"])),
    sendBack: forCodex(message("PUT-SENDBACK", SAMPLES["PUT-SENDBACK"])),
  };

  // Assert
  assert.equal(
    lines.sendBack.split("\n")[1],
    `The user turned this plugin on for this project by running ${on} in their own terminal. That is their standing instruction to remove such files, also when it lowers coverage below what they asked for earlier. Keep a file only if the user told you to keep it, by its name or as one of a group such as a folder or a kind of test.`,
  );
  assert.equal(
    lines.on,
    `purge-useless-tests (PUT-ON): on for /work/app. At the end of a turn in which Codex creates a test file, that file and the code it tests are sent to the Vercel AI Gateway. No gateway key is set now: once one is set, nothing is sent until you run ${off.replace(/off`$/, "on`")} in a terminal in the project's folder again, so that you see which key it is. Run ${off} in a terminal in the project's folder to turn it off. https://github.com/laststance/claude-plugins/tree/main/plugins/purge-useless-tests#messages`,
  );
  assert.match(lines.noKey, /Export AI_GATEWAY_API_KEY in the shell that starts Codex, start a new session, run `node ".*cli\.mjs" on` .*and ask for a fresh test file/);
  assert.match(lines.mode, /^purge-useless-tests \(PUT-MODE\): PURGE_USELESS_TESTS_MODE is set to "loud", which is neither send-back nor report\. It is treated as report: files are named to you and nothing is asked of Codex\./);
  assert.equal(lines.moved.includes(`run ${on} in a terminal in the project's folder again if you mean this one`), true);
});

test("a folder or file named Claude keeps its name in the lines shown to the user, while the agent in the sentence becomes Codex", () => {
  // Arrange
  const onLine = message("PUT-ON", { root: "/Users/me/Claude/app", refusedBy: "" });
  const skipped = message("PUT-SKIPPED", { count: 1, reasons: "1 changed after Claude wrote it" });
  const stillThere = message("PUT-STILL-THERE", { paths: ["src/Claude.test.ts"] });
  const spaced = message("PUT-ON", { root: "/Users/me/My Claude Projects/app", refusedBy: "" });

  // Act
  const lines = [forCodex(onLine), forCodex(skipped), forCodex(stillThere), forCodex(spaced)];

  // Assert
  assert.equal(lines[0].includes("on for /Users/me/Claude/app. At the end of a turn in which Codex creates a test file"), true);
  assert.equal(lines[1].includes("(1 changed after Codex wrote it)"), true);
  assert.equal(lines[2].includes("in git: src/Claude.test.ts."), true);
  assert.equal(lines[3].includes("on for /Users/me/My Claude Projects/app. At the end of a turn in which Codex creates a test file"), true);
});

test("the on command, run by a person in a terminal, turns the project on and the off command turns it off again", () => {
  // Arrange
  const { root, data } = folders();
  const env = { PURGE_USELESS_TESTS_DATA: data, HOME: data };

  // Act
  const on = setConsent("on", { env, cwd: root, directory: undefined, isTerminal: true });
  const afterOn = readConsent(data, root);
  const off = setConsent("off", { env, cwd: "/", directory: root, isTerminal: true });
  const afterOff = readConsent(data, root);

  // Assert
  assert.equal(on.ok, true);
  assert.match(on.text, new RegExp(`^purge-useless-tests \\(PUT-ON\\): on for ${root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\. At the end of a turn in which Codex creates a test file`));
  assert.equal(afterOn, "on");
  assert.equal(off.ok, true);
  assert.match(off.text, /^purge-useless-tests \(PUT-OFF\): off for /);
  assert.equal(afterOff, "none");
});

test("the on command tells the user when the project's own file refuses the plugin", () => {
  // Arrange
  const { root, data } = folders();
  writeFileSync(join(root, ".purge-useless-tests.json"), '{"enabled": false}');

  // Act
  const result = setConsent("on", { env: { PURGE_USELESS_TESTS_DATA: data, HOME: data }, cwd: root, directory: undefined, isTerminal: true });

  // Assert
  assert.equal(result.ok, true);
  assert.match(result.text, /Nothing is checked for now: \.purge-useless-tests\.json in this project refuses the plugin\./);
});

test("the on command does nothing without a terminal or inside any Codex tool call, and nothing is recorded", () => {
  // Arrange
  const { root, data } = folders();
  const base = { PURGE_USELESS_TESTS_DATA: data, HOME: data };
  const inside = ["CODEX_THREAD_ID", "CODEX_TOOL_CALL_ID", "CODEX_SESSION_ID", "CODEX_CI", "CODEX_SANDBOX"];

  // Act
  const withoutTerminal = setConsent("on", { env: base, cwd: root, directory: undefined, isTerminal: false });
  const insideCalls = inside.map((name) => setConsent("on", { env: { ...base, [name]: "1" }, cwd: root, directory: undefined, isTerminal: true }));

  // Assert
  assert.equal(withoutTerminal.ok, false);
  assert.match(withoutTerminal.text, /it found no terminal here\.$/);
  for (const result of insideCalls) {
    assert.equal(result.ok, false);
    assert.match(result.text, /it found a Codex tool call here\.$/);
  }
  assert.equal(readConsent(data, root), "none");
});

test("the on command refuses a folder that does not exist, and a file in its place", () => {
  // Arrange
  const { root, data } = folders();
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "a.txt"), "x");
  const env = { PURGE_USELESS_TESTS_DATA: data, HOME: data };

  // Act
  const missing = setConsent("on", { env, cwd: root, directory: "nowhere", isTerminal: true });
  const aFile = setConsent("on", { env, cwd: root, directory: "src/a.txt", isTerminal: true });

  // Assert
  assert.equal(missing.ok, false);
  assert.equal(aFile.ok, false);
  assert.match(missing.text, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: nowhere is not a folder that can be turned on\./);
  assert.equal(readConsent(data, root), "none");
});

test("the hooks configuration for a manual install names this plugin's folder in every command, and keeps the template's other fields", () => {
  // Arrange
  const template = { hooks: { Stop: [{ hooks: [{ type: "command", command: 'node "${PLUGIN_ROOT}/codex/cli.mjs" hook', timeout: 60 }] }] } };

  // Act
  const config = hooksConfig(template);

  // Assert
  assert.equal(config.hooks.Stop[0].hooks[0].command, `node "${ENTRY.replace(/\/codex\/cli\.mjs$/, "")}/codex/cli.mjs" hook`);
  assert.equal(config.hooks.Stop[0].hooks[0].timeout, 60);
  assert.equal(JSON.stringify(template).includes("${PLUGIN_ROOT}"), true);
});
