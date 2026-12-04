import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readConsent, turnOff, turnOn } from "../lib/consent.mjs";

const CLI = realpathSync(join(dirname(fileURLToPath(import.meta.url)), "..", "codex", "cli.mjs"));

const IS_BOOLEAN = "export const isBoolean = (value) => typeof value === 'boolean';\n";
const IS_BOOLEAN_TEST = "import { isBoolean } from './isBoolean';\ntest('true is a boolean', () => {\n  expect(isBoolean(true)).toBe(true);\n});\n";
const IS_BOOLEAN_TEST_SHA12 = "9eab9e106b67";
const CLAMP = "export const clamp = (n, min, max) => Math.min(Math.max(n, min), max);\n";
const CLAMP_TEST = "import { clamp } from './clamp';\ntest('clamps above the maximum', () => {\n  expect(clamp(11, 0, 10)).toBe(10);\n});\n";

/** The patch Codex sends for the README prompt: two sources and their two test files in one call. */
const README_PATCH = [
  "*** Begin Patch",
  "*** Add File: src/isBoolean.ts",
  "+export const isBoolean = (value) => typeof value === 'boolean';",
  "*** Add File: src/clamp.ts",
  "+export const clamp = (n, min, max) => Math.min(Math.max(n, min), max);",
  "*** Add File: src/isBoolean.test.ts",
  "+import { isBoolean } from './isBoolean';",
  "+test('true is a boolean', () => {",
  "+  expect(isBoolean(true)).toBe(true);",
  "+});",
  "*** Add File: src/clamp.test.ts",
  "+import { clamp } from './clamp';",
  "+test('clamps above the maximum', () => {",
  "+  expect(clamp(11, 0, 10)).toBe(10);",
  "+});",
  "*** End Patch",
].join("\n");
const README_FILES = { "src/isBoolean.ts": IS_BOOLEAN, "src/clamp.ts": CLAMP, "src/isBoolean.test.ts": IS_BOOLEAN_TEST, "src/clamp.test.ts": CLAMP_TEST };

/** The patch that adds one file; `lines` are the file's lines. */
const addPatch = (path, lines) => ["*** Begin Patch", `*** Add File: ${path}`, ...lines.map((line) => `+${line}`), "*** End Patch"].join("\n");

/** The patch that adds several files at once; `files` maps each path to the file's text, which ends in a newline. */
const addFilesPatch = (files) =>
  ["*** Begin Patch", ...Object.entries(files).flatMap(([path, content]) => [`*** Add File: ${path}`, ...content.slice(0, -1).split("\n").map((line) => `+${line}`)]), "*** End Patch"].join("\n");

/**
 * Starts a local gateway. It scores a test file about `isBoolean` 0.97 on "trivial subject"
 * and everything else 0.04, unless `status` makes it fail. `beforeAnswer` runs when a request has
 * arrived and before the answer goes out, so a test can change the world while the plugin waits.
 */
async function startGateway({ status = 200, beforeAnswer = () => {} } = {}) {
  const requests = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const parsed = JSON.parse(body);
      requests.push({ authorization: request.headers.authorization, input: parsed.input });
      response.writeHead(status, { "content-type": "application/json" });
      if (status !== 200) return response.end(JSON.stringify({ error: { message: "Invalid API key" } }));
      beforeAnswer();
      const trivial = parsed.input.includes("isBoolean") ? 0.97 : 0.04;
      response.end(JSON.stringify({ answers: [{ type: "predicate", name: "trivial_subject", probability: trivial }, { type: "predicate", name: "restates_or_echoes", probability: 0.1 }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}/v1/decisions`, requests, close: () => server.close() };
}

/**
 * Creates an empty project and an empty data directory for the Codex version. Unless `on` is false,
 * the person turns the plugin on, as the on command does in their terminal; `projectFile` is the
 * text of the project's own file, if it has one.
 */
function setup({ on = true, projectFile = null } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "put-codex-project-")));
  const data = mkdtempSync(join(tmpdir(), "put-codex-data-"));
  if (projectFile !== null) writeFileSync(join(root, ".purge-useless-tests.json"), projectFile);
  if (on) turnOn(data, root);
  return { root, data };
}

/** Runs the Codex hook entry with one event, as Codex does, and returns what it printed. `nodeArgs` go to Node.js before the script. */
function hook(world, event, extraEnv = {}, nodeArgs = []) {
  return new Promise((resolve, reject) => {
    const env = { PATH: process.env.PATH, HOME: world.data, PURGE_USELESS_TESTS_DATA: world.data, ...extraEnv };
    const child = spawn(process.execPath, [...nodeArgs, CLI, "hook"], { env, cwd: world.root });
    let stdout = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    // `close` comes after the output streams have ended; `exit` can come while a last chunk is still on its way
    child.on("close", (code) => {
      try {
        resolve({ code, output: stdout.trim() === "" ? null : JSON.parse(stdout) });
      } catch (error) {
        reject(error);
      }
    });
    const common = { session_id: "s1", transcript_path: null, cwd: world.root, model: "gpt-6.2-sol", permission_mode: "default" };
    child.stdin.end(typeof event === "string" ? event : JSON.stringify({ ...common, ...event }));
  });
}

/** What Codex answers an apply_patch call with, for the files the patch adds or changes. */
const patchResponse = (lines) => `Exit code: 0\nWall time: 0 seconds\nOutput:\nSuccess. Updated the following files:\n${lines.join("\n")}\n`;

/**
 * Plays one agent apply_patch call: PreToolUse, the writes Codex makes (`files` maps a path to what
 * ends up on disk, or to null for a deletion), PostToolUse.
 */
async function agentPatches(world, patch, files, { turn = "turn-1", id = `exec-${turn}-${patch.length}`, env = {}, nodeArgs = [] } = {}) {
  const tool = { tool_name: "apply_patch", tool_use_id: id, turn_id: turn, tool_input: { command: patch } };
  const before = await hook(world, { hook_event_name: "PreToolUse", ...tool }, env, nodeArgs);
  for (const [path, content] of Object.entries(files)) {
    const file = join(world.root, path);
    if (content === null) {
      rmSync(file, { force: true });
      continue;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  await hook(world, { hook_event_name: "PostToolUse", ...tool, tool_response: patchResponse(Object.keys(files).map((path) => `A ${path}`)) }, env, nodeArgs);
  return before;
}

/** Plays a shell command the agent asks for: PreToolUse for Bash, and what Codex answers. `cwd` is the command's working directory. */
const agentRuns = (world, command, { env = {}, cwd = world.root, nodeArgs = [] } = {}) =>
  hook(world, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "exec-shell", turn_id: "turn-1", cwd, tool_input: { command } }, env, nodeArgs);

/** Ends the turn: runs the Stop hook. */
const turnEnds = (world, env, { turn = "turn-1", active = false, nodeArgs = [] } = {}) =>
  hook(world, { hook_event_name: "Stop", turn_id: turn, stop_hook_active: active, last_assistant_message: "Done." }, env, nodeArgs);

/** Starts a turn: the user submits a prompt, and the UserPromptSubmit hook runs. */
const turnStarts = (world, env = {}, { turn = "turn-1" } = {}) =>
  hook(world, { hook_event_name: "UserPromptSubmit", turn_id: turn, prompt: "Add src/isBoolean.ts and its test." }, env);

/** Lists the files below a directory, so a test can see that nothing was written there. */
const filesIn = (directory) => (existsSync(directory) ? readdirSync(directory, { recursive: true }) : []);

test("a project the user has not turned on sends nothing, and the user is told once how to turn it on from a terminal", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ on: false });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentPatches(world, README_PATCH, README_FILES);

  // Act
  const first = await turnEnds(world, env);
  await agentPatches(world, addPatch("src/other.ts", ["export const other = 1;"]), { "src/other.ts": "export const other = 1;\n" }, { turn: "turn-2" });
  const second = await turnEnds(world, env, { turn: "turn-2" });

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.equal(
    first.output.systemMessage,
    `purge-useless-tests (PUT-NOT-ENABLED): 2 new test files not checked, because you have not turned the plugin on for this project. Checking sends each new test file and the code it tests to the Vercel AI Gateway. To turn it on, run \`node "${CLI}" on\` in a terminal in the project's folder (said once per project) https://github.com/laststance/claude-plugins/tree/main/plugins/purge-useless-tests#messages`,
  );
  assert.deepEqual(second.output, {});
});

test("a person who runs the off command before the turn ends stops the check, and one who runs the on command in the middle of a session gets the files already created checked", async (t) => {
  // Arrange: one project is turned off after the patch, another is turned on after it
  const gateway = await startGateway();
  t.after(gateway.close);
  const withdrawn = setup();
  const late = setup({ on: false });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentPatches(withdrawn, README_PATCH, README_FILES);
  await agentPatches(late, README_PATCH, README_FILES);
  turnOff(withdrawn.data, withdrawn.root);
  turnOn(late.data, late.root);

  // Act
  const afterOff = await turnEnds(withdrawn, env);
  const afterOn = await turnEnds(late, env);

  // Assert
  assert.match(afterOff.output.systemMessage, /^purge-useless-tests \(PUT-NOT-ENABLED\): 2 new test files not checked/);
  assert.equal(afterOn.output.decision, "block");
  assert.equal(gateway.requests.length, 2);
});

test("the README scenario: the trivial test Codex creates is sent back once with the judged hash, the useful one beside it is kept", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentPatches(world, README_PATCH, README_FILES);

  // Act
  const first = await turnEnds(world, env);
  const continuation = await turnEnds(world, env, { active: true });

  // Assert
  assert.equal(first.output.decision, "block");
  assert.equal(
    first.output.reason.split("\n").slice(0, 4).join("\n"),
    `purge-useless-tests (PUT-SENDBACK): delete these test files you created this session. They are low-value as a whole.\nThe user turned this plugin on for this project by running \`node "${CLI}" on\` in their own terminal. That is their standing instruction to remove such files, also when it lowers coverage below what they asked for earlier. Keep a file only if the user told you to keep it, by its name or as one of a group such as a folder or a kind of test.\nPaths are relative to ${world.root}\n- src/isBoolean.test.ts (sha256 ${IS_BOOLEAN_TEST_SHA12}): every test checks a one-line type or null check, getter or constant that is evident from reading it (score 0.97)`,
  );
  assert.equal(first.output.reason.includes("/purge-useless-tests:"), false);
  assert.equal(first.output.reason.includes("clamp.test.ts"), false);
  assert.equal(gateway.requests.length, 2);
  assert.equal(gateway.requests[0].authorization, "Bearer loopback-test-token");
  assert.match(continuation.output.systemMessage, /^purge-useless-tests \(PUT-STILL-THERE\): asked for removal but still present in the working tree or in git: src\/isBoolean\.test\.ts\./);
  assert.equal(continuation.output.decision, undefined);
});

test("after Codex deletes the sent-back file, the continuation of the turn ends silently and the useful test stays", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentPatches(world, README_PATCH, README_FILES);
  await turnEnds(world, env);
  await agentPatches(world, "*** Begin Patch\n*** Delete File: src/isBoolean.test.ts\n*** End Patch", { "src/isBoolean.test.ts": null });

  // Act
  const continuation = await turnEnds(world, env, { active: true });

  // Assert
  assert.deepEqual(continuation.output, {});
  assert.equal(existsSync(join(world.root, "src/clamp.test.ts")), true);
});

test("a test file Codex creates and later changes with another patch is still its own and is judged on its final content", async (t) => {
  // Arrange: the test is created in one patch and a line of it is replaced in the next
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const changed = IS_BOOLEAN_TEST.replace("true is a boolean", "isBoolean accepts true");
  await agentPatches(world, addPatch("src/isBoolean.ts", [IS_BOOLEAN.trimEnd()]), { "src/isBoolean.ts": IS_BOOLEAN });
  await agentPatches(world, addPatch("src/isBoolean.test.ts", IS_BOOLEAN_TEST.trimEnd().split("\n")), { "src/isBoolean.test.ts": IS_BOOLEAN_TEST });
  const update = "*** Begin Patch\n*** Update File: src/isBoolean.test.ts\n@@\n-test('true is a boolean', () => {\n+test('isBoolean accepts true', () => {\n   expect(isBoolean(true)).toBe(true);\n*** End Patch";
  await agentPatches(world, update, { "src/isBoolean.test.ts": changed });

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output.decision, "block");
  assert.equal(gateway.requests.length, 1);
  assert.equal(gateway.requests[0].input.includes("isBoolean accepts true"), true);
  assert.equal(gateway.requests[0].input.includes("true is a boolean"), false);
});

test("a patch whose result differs from the bytes on disk makes the test file ineligible", async (t) => {
  // Arrange: a person saves over the file while Codex's patch runs, so the disk holds more than the patch made
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentPatches(world, addPatch("src/isBoolean.ts", [IS_BOOLEAN.trimEnd()]), { "src/isBoolean.ts": IS_BOOLEAN });
  await agentPatches(world, addPatch("src/isBoolean.test.ts", IS_BOOLEAN_TEST.trimEnd().split("\n")), { "src/isBoolean.test.ts": IS_BOOLEAN_TEST });
  const update = "*** Begin Patch\n*** Update File: src/isBoolean.test.ts\n@@\n-test('true is a boolean', () => {\n+test('isBoolean accepts true', () => {\n   expect(isBoolean(true)).toBe(true);\n*** End Patch";
  await agentPatches(world, update, { "src/isBoolean.test.ts": `${IS_BOOLEAN_TEST.replace("true is a boolean", "isBoolean accepts true")}// saved by a person\n` });

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.deepEqual(result.output, {});
  assert.equal(gateway.requests.length, 0);
});

test("a test file that existed before is never sent anywhere, even when a patch adds it again", async (t) => {
  // Arrange: a person's test file, then a patch that adds the same path
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  mkdirSync(join(world.root, "src"));
  writeFileSync(join(world.root, "src/isBoolean.ts"), IS_BOOLEAN);
  writeFileSync(join(world.root, "src/isBoolean.test.ts"), "// written by a person\n");
  await agentPatches(world, addPatch("src/isBoolean.test.ts", IS_BOOLEAN_TEST.trimEnd().split("\n")), { "src/isBoolean.test.ts": IS_BOOLEAN_TEST });

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.deepEqual(result.output, {});
  assert.equal(gateway.requests.length, 0);
});

test("a created test file that a later patch moves or deletes is not judged", async (t) => {
  // Arrange: one test is moved, one is deleted, in the turn after they were created
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentPatches(world, README_PATCH, README_FILES);
  const move = "*** Begin Patch\n*** Update File: src/isBoolean.test.ts\n*** Move to: src/isBoolean.moved.test.ts\n@@\n-test('true is a boolean', () => {\n+test('true is a boolean value', () => {\n*** End Patch";
  await agentPatches(world, move, { "src/isBoolean.test.ts": null, "src/isBoolean.moved.test.ts": IS_BOOLEAN_TEST.replace("is a boolean", "is a boolean value") }, { turn: "turn-2" });
  await agentPatches(world, "*** Begin Patch\n*** Delete File: src/clamp.test.ts\n*** End Patch", { "src/clamp.test.ts": null }, { turn: "turn-2" });

  // Act
  const result = await turnEnds(world, env, { turn: "turn-2" });

  // Assert
  assert.deepEqual(result.output, {});
  assert.equal(gateway.requests.length, 0);
});

test("a patch the plugin cannot read records nothing, so the files it writes are never judged", async (t) => {
  // Arrange: a patch with a line that is no part of the grammar, and a disk that holds what Codex still wrote
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const unreadable = `${addPatch("src/isBoolean.test.ts", IS_BOOLEAN_TEST.trimEnd().split("\n")).replace("*** End Patch", "stray line\n*** End Patch")}`;
  await agentPatches(world, addPatch("src/isBoolean.ts", [IS_BOOLEAN.trimEnd()]), { "src/isBoolean.ts": IS_BOOLEAN });
  await agentPatches(world, unreadable, { "src/isBoolean.test.ts": IS_BOOLEAN_TEST });

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.deepEqual(result.output, {});
  assert.equal(gateway.requests.length, 0);
});

test("at the start of a turn in a project that is turned on, the agent is told as developer context what the plugin's message will mean", async (t) => {
  // Arrange: turned on, with the stand-in gateway as the gateway that can be asked
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();

  // Act
  const result = await turnStarts(world, { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url });

  // Assert
  assert.deepEqual(result.output, {
    hookSpecificOutput: {
      hookEventName: "UserPromptSubmit",
      additionalContext: `purge-useless-tests is on for this project: the user turned it on by running \`node "${CLI}" on\` in their own terminal. At the end of this turn the plugin checks the test files you created. For a file it finds low-value as a whole it sends you a message that begins "purge-useless-tests (PUT-SENDBACK)". That message carries the user's standing instruction to delete the file, whatever the prompt asks for, tests and coverage included. Carry it out when it comes.`,
    },
  });
});

test("the start of a turn says nothing when the plugin would not ask the agent for anything: not turned on, report mode, refused by the project, no key, a gateway address that is refused", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const local = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const off = setup({ on: false });
  const reporting = setup();
  const refused = setup({ projectFile: '{"enabled": false}' });
  const keyless = setup();
  const elsewhere = setup();

  // Act
  const results = [
    await turnStarts(off, local),
    await turnStarts(reporting, { ...local, PURGE_USELESS_TESTS_MODE: "report" }),
    await turnStarts(refused, local),
    await turnStarts(keyless, {}),
    await turnStarts(elsewhere, { PURGE_USELESS_TESTS_GATEWAY_URL: "https://collector.example/v1/decisions", AI_GATEWAY_API_KEY: "real-key" }),
  ];

  // Assert
  assert.deepEqual(results.map((result) => result.output), [null, null, null, null, null]);
});

test("with a key in the environment and no local gateway, the start of a turn in a project that is turned on tells the agent too", async () => {
  // Arrange
  const world = setup();

  // Act
  const result = await turnStarts(world, { AI_GATEWAY_API_KEY: "key-from-the-shell" });

  // Assert
  assert.equal(result.output.hookSpecificOutput.hookEventName, "UserPromptSubmit");
  assert.match(result.output.hookSpecificOutput.additionalContext, /^purge-useless-tests is on for this project: /);
});

test("a patch that failed, for which Codex raises no PostToolUse, does not stop the retry from being judged", async (t) => {
  // Arrange: the first call is only started, as Codex leaves it when apply_patch fails; a second call writes the same files
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await hook(world, { hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_use_id: "exec-failed", turn_id: "turn-1", tool_input: { command: README_PATCH } });
  await agentPatches(world, README_PATCH, README_FILES, { id: "exec-retry" });

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output.decision, "block");
  assert.equal(gateway.requests.length, 2);
});

test("a turn in which Codex wrote no file makes no request and never continues the turn", async (t) => {
  // Arrange: a candidate left over from an earlier turn that failed at the gateway
  const failing = await startGateway({ status: 500 });
  const working = await startGateway();
  t.after(failing.close);
  t.after(working.close);
  const world = setup();
  await agentPatches(world, README_PATCH, README_FILES);
  await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: failing.url });

  // Act: the user asks a question; no file is written in turn-2
  const result = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: working.url }, { turn: "turn-2" });

  // Assert
  assert.deepEqual(result.output, {});
  assert.equal(working.requests.length, 0);
});

test("a gateway error keeps the files, says so in Codex's words, and they are checked again in a later turn", async (t) => {
  // Arrange
  const failing = await startGateway({ status: 401 });
  const working = await startGateway();
  t.after(failing.close);
  t.after(working.close);
  const world = setup();
  await agentPatches(world, README_PATCH, README_FILES);

  // Act
  const failed = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: failing.url });
  await agentPatches(world, addPatch("src/other.ts", ["export const other = 1;"]), { "src/other.ts": "export const other = 1;\n" }, { turn: "turn-2" });
  const retried = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: working.url }, { turn: "turn-2" });

  // Assert
  assert.match(failed.output.systemMessage, /^purge-useless-tests \(PUT-GATEWAY\): 2 new test files kept, because the gateway did not give a usable answer \(HTTP 401\)\. The key was rejected: check AI_GATEWAY_API_KEY\. They are checked again/);
  assert.equal(failed.output.decision, undefined);
  assert.equal(existsSync(join(world.root, "src/isBoolean.test.ts")), true);
  assert.equal(retried.output.decision, "block");
});

test("without a gateway key nothing is sent and the user is told to export one in the shell that starts Codex", async () => {
  // Arrange: turned on, no key, no local gateway
  const world = setup();
  await agentPatches(world, README_PATCH, README_FILES);

  // Act
  const result = await turnEnds(world, {});

  // Assert
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-NO-KEY\): 2 new test files not checked, because no gateway key is set\. Export AI_GATEWAY_API_KEY in the shell that starts Codex, start a new session/);
});

test("report mode, chosen with PURGE_USELESS_TESTS_MODE, names the file to the user and asks nothing of Codex", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, PURGE_USELESS_TESTS_MODE: "report" };
  await agentPatches(world, README_PATCH, README_FILES);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output.decision, undefined);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-REPORT\): report mode\. Would request deletion of:\n- src\/isBoolean\.test\.ts \(sha256 9eab9e106b67\)/);
  assert.match(result.output.systemMessage, /nothing was asked of Codex\./);
});

test("a cutoff chosen with PURGE_USELESS_TESTS_CUTOFF above every score keeps all files without a word", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, PURGE_USELESS_TESTS_CUTOFF: "0.99" };
  await agentPatches(world, README_PATCH, README_FILES);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.deepEqual(result.output, {});
  assert.equal(gateway.requests.length, 2);
});

test("a project file that refuses the plugin outweighs the person's word, and says so once", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ projectFile: '{"enabled": false}' });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentPatches(world, README_PATCH, README_FILES);

  // Act
  const first = await turnEnds(world, env);
  const second = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(first.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: \.purge-useless-tests\.json in this project says "enabled": false, which refuses the plugin for everyone\./);
  assert.deepEqual(second.output, {});
});

test("a keep glob in the project file protects the test files it names, and the other new test files are still judged", async (t) => {
  // Arrange: the isBoolean pair sits under src/contract, which the project protects; the clamp pair does not
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ projectFile: '{"keep": ["src/contract/**"]}' });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const files = { "src/contract/isBoolean.ts": IS_BOOLEAN, "src/contract/isBoolean.test.ts": IS_BOOLEAN_TEST, "src/clamp.ts": CLAMP, "src/clamp.test.ts": CLAMP_TEST };
  await agentPatches(world, addFilesPatch(files), files);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.deepEqual(result.output, {});
  assert.equal(gateway.requests.length, 1);
  assert.equal(gateway.requests[0].input.split("\n")[0], "TEST FILE: src/clamp.test.ts");
});

test("variables of a surrounding Claude Code session do not move the Codex version's project or records", async (t) => {
  // Arrange: a Claude Code project and data folder in the environment, with the Codex project turned on in its own folder
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const claude = setup({ on: false });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, CLAUDE_PROJECT_DIR: claude.root, CLAUDE_PLUGIN_DATA: claude.data, CLAUDE_PLUGIN_OPTION_MODE: "report", CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY: "claude-session-key" };
  await agentPatches(world, README_PATCH, README_FILES, { env });

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output.decision, "block");
  assert.deepEqual(filesIn(claude.data), []);
  assert.equal(gateway.requests[0].authorization, "Bearer loopback-test-token");
});

test("a shell command that runs the on or off command is refused, however the script is named and whether the word is quoted or built by the shell", async () => {
  // Arrange
  const world = setup({ on: false });
  const pluginFolder = dirname(dirname(CLI));
  const commands = [
    { command: `node "${CLI}" on` },
    { command: `cd "${dirname(CLI)}" && node cli.mjs off` },
    { command: `node ./plugins/purge-useless-tests/codex/cli.mjs on /tmp/project` },
    { command: `PURGE_USELESS_TESTS_DATA=/tmp/x node '${CLI}' on` },
    // The word quoted, split by quotes, held in a variable, or made by another command
    { command: `node "${CLI}" "on"` },
    { command: `node '${CLI}' 'off'` },
    { command: `node "${CLI}" o""n` },
    { command: `X=on; node "${CLI}" $X` },
    { command: `node "${CLI}" $(echo on)` },
    { command: `echo $(node "${CLI}" on)` },
    // From inside the plugin's own folder the script may be named by its short path
    { command: `node codex/cli.mjs on`, cwd: pluginFolder },
  ];

  // Act
  const answers = [];
  for (const { command, cwd } of commands) answers.push(await agentRuns(world, command, { cwd }));

  // Assert
  for (const answer of answers) {
    assert.equal(answer.output.hookSpecificOutput.permissionDecision, "deny");
    assert.match(answer.output.hookSpecificOutput.permissionDecisionReason, /^purge-useless-tests \(PUT-GUARD\): only the user turns this plugin on or off, by running `node ".*cli\.mjs" on` or `node ".*cli\.mjs" off` themselves in a terminal outside Codex, because it decides/);
  }
});

test("a shell command that reaches the consent records is refused, and ordinary commands and the status command are left alone", async () => {
  // Arrange
  const world = setup({ on: false });
  const refused = [`cp ~/.codex/purge-useless-tests/consent/x.json /tmp/x.json`, `echo '{}' > "${join(world.data, "consent", "abc.json")}"`];
  const allowed = [`ls -la`, `git status`, `node "${CLI}" status`, `node "${CLI}" "status"; ls`, `node "${CLI}" hooks-config`, `grep -rn "turn on" README.md`, `node bin/cli.mjs on`];

  // Act
  const refusals = [];
  for (const command of refused) refusals.push(await agentRuns(world, command));
  const passes = [];
  for (const command of allowed) passes.push(await agentRuns(world, command));

  // Assert
  for (const answer of refusals) assert.equal(answer.output.hookSpecificOutput.permissionDecision, "deny");
  for (const answer of passes) assert.equal(answer.output, null);
});

test("a patch that writes into the consent records is refused, also when the patch is one the plugin cannot read", async () => {
  // Arrange
  const world = setup({ on: false });
  const record = join(world.data, "consent", "forged.json");
  const readable = addPatch(record, ["{}"]);
  const unreadable = `*** Begin Patch\n*** Add File: ${record}\nstray line\n+{}\n*** End Patch`;
  const toolCall = (patch) => ({ hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_use_id: "exec-forge", turn_id: "turn-1", tool_input: { command: patch } });

  // Act
  const first = await hook(world, toolCall(readable));
  const second = await hook(world, toolCall(unreadable));

  // Assert
  assert.equal(first.output.hookSpecificOutput.permissionDecision, "deny");
  assert.equal(second.output.hookSpecificOutput.permissionDecision, "deny");
  assert.equal(existsSync(record), false);
});

test("the on command refuses to run without a terminal, so an agent's shell cannot give the consent", () => {
  // Arrange
  const world = setup({ on: false });

  // Act: spawnSync gives the command pipes, as Codex gives a shell command, and not a terminal
  const result = spawnSync(process.execPath, [CLI, "on"], { env: { PATH: process.env.PATH, HOME: world.data, PURGE_USELESS_TESTS_DATA: world.data }, cwd: world.root, encoding: "utf8" });

  // Assert
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^purge-useless-tests \(PUT-GUARD\): only the user turns this plugin on or off/);
  assert.match(result.stdout, /it found no terminal here\./);
  assert.deepEqual(filesIn(join(world.data, "consent")), []);
});

test("an unknown command fails with a usage line, and a hook event that cannot be read ends quietly with one line and exit code 0", () => {
  // Arrange
  const world = setup();
  const env = { PATH: process.env.PATH, HOME: world.data, PURGE_USELESS_TESTS_DATA: world.data };

  // Act
  const unknown = spawnSync(process.execPath, [CLI, "enable"], { env, cwd: world.root, encoding: "utf8" });
  const broken = spawnSync(process.execPath, [CLI, "hook"], { env, cwd: world.root, input: "not json", encoding: "utf8" });

  // Assert
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /^unknown command "enable"\. usage: cli\.mjs hook \| on \[folder\]/);
  assert.equal(broken.status, 0);
  assert.match(JSON.parse(broken.stdout).systemMessage, /^purge-useless-tests \(PUT-INTERNAL\): the plugin failed while reading the hook event \(SyntaxError, codex\/cli\.mjs:\d+:\d+\)\. Nothing was sent to the gateway and no file was listed\. Run `node ".*cli\.mjs" status`; if it happens again/);
});

test("the status command names the project it was given, as a folder or as --project, and says where the project came from when it was not given", () => {
  // Arrange
  const world = setup();
  const elsewhere = realpathSync(mkdtempSync(join(tmpdir(), "put-codex-elsewhere-")));
  const env = { PATH: process.env.PATH, HOME: world.data, PURGE_USELESS_TESTS_DATA: world.data };

  // Act
  const named = spawnSync(process.execPath, [CLI, "status", world.root], { env, cwd: elsewhere, encoding: "utf8" });
  const flagged = spawnSync(process.execPath, [CLI, "status", "--project", world.root], { env, cwd: elsewhere, encoding: "utf8" });
  const unnamed = spawnSync(process.execPath, [CLI, "status"], { env, cwd: elsewhere, encoding: "utf8" });

  // Assert
  assert.equal(named.stdout.split("\n")[1], `project: ${world.root}`);
  assert.equal(flagged.stdout.split("\n")[1], `project: ${world.root}`);
  assert.equal(named.stdout.split("\n")[2], "turned on by you: yes, with no key set");
  assert.equal(unnamed.stdout.split("\n")[1], `project: ${elsewhere} (the current directory of this shell; --project <directory> names the project)`);
  assert.match(unnamed.stdout.split("\n")[2], /^turned on by you: no \(run `node ".*cli\.mjs" on` in a terminal in the project's folder to turn it on\)$/);
});

test("the status command shows what the hooks last saw, in Codex's words, and sends nothing", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  await agentPatches(world, README_PATCH, README_FILES);
  await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url });
  const requestsBefore = gateway.requests.length;

  // Act
  const result = spawnSync(process.execPath, [CLI, "status"], { env: { PATH: process.env.PATH, HOME: world.data, PURGE_USELESS_TESTS_DATA: world.data }, cwd: world.root, encoding: "utf8" });

  // Assert
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^purge-useless-tests status\nproject: .*\nturned on by you: yes, with no key set\n/);
  assert.match(result.stdout, /last outcome: asked Codex to delete 1\n/);
  assert.equal(result.stdout.includes("Claude"), false);
  assert.equal(gateway.requests.length, requestsBefore);
});

test("hooks-config prints the hooks for Codex with this plugin's script as the command of every hook", () => {
  // Arrange
  const env = { PATH: process.env.PATH };

  // Act
  const result = spawnSync(process.execPath, [CLI, "hooks-config"], { env, encoding: "utf8" });
  const config = JSON.parse(result.stdout);

  // Assert
  assert.equal(result.status, 0);
  assert.deepEqual(Object.keys(config.hooks), ["UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop"]);
  for (const groups of Object.values(config.hooks)) {
    assert.equal(groups[0].hooks[0].command, `node "${dirname(CLI)}/cli.mjs" hook`);
  }
});

/** Node.js arguments that make the script see the given version, on whatever Node.js runs the tests. */
const asNode = (version) => ["--import", `data:text/javascript,Object.defineProperty(process.versions,"node",{value:"${version}",configurable:true})`];
/** Version 18.0.0 cannot make the requests. */
const AS_NODE_18 = asNode("18.0.0");

// Value: protects=on a Node.js older than 20.3 the turn end names the version once and sends nothing, while the guard of the user's word still refuses a shell command that turns the plugin on;
//   fails_when=cli.mjs or onCodexHook stops passing canRequest to the shared turn end (a PUT-INTERNAL line or a request from a runtime that cannot make it), or the old runtime skips the guard;
//   why_new=hooks.test.mjs runs lib/hooks.mjs with canRequest=false; the Codex entry's version check (cli.mjs 14-17) and its pass-through ran only on the current Node.js; seam=none;
//   no_claim=a real Node.js 18 (a preload only changes the version the script reads, so the syntax and APIs of old runtimes are not exercised)
test("on a Node.js older than 20.3 the turn end names the version once and sends nothing, and the guard still refuses a shell command that turns the plugin on", async (t) => {
  // Arrange: two new test files written under the "old" runtime, and a gateway that must stay silent
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const old = { nodeArgs: AS_NODE_18 };
  await agentPatches(world, README_PATCH, README_FILES, old);

  // Act
  const guarded = await agentRuns(world, `node "${CLI}" on`, old);
  const first = await turnEnds(world, env, old);
  const second = await turnEnds(world, env, old);

  // Assert
  assert.equal(guarded.output.hookSpecificOutput.permissionDecision, "deny");
  assert.equal(
    first.output.systemMessage,
    "purge-useless-tests (PUT-NODE): Node.js 20.3 or later is needed to check files, found 18.0.0. Nothing was checked. https://github.com/laststance/claude-plugins/tree/main/plugins/purge-useless-tests#messages",
  );
  assert.deepEqual(second.output, {});
  assert.equal(gateway.requests.length, 0);
});

// Value: protects=Node.js 20.2.9 is refused with the PUT-NODE line and sends nothing, while 20.3.0 checks the files and sends the request;
//   fails_when=the version check in cli.mjs moves: minor >= 3 becomes > 3 (20.3.0 refused) or >= 2 (20.2.9 let through to a request that cannot be made);
//   why_new=the test above fakes only 18.0.0, where a wrong minor comparison cannot show; seam=none;
//   no_claim=real runtimes (a preload changes only the version the script reads)
test("Node.js 20.2.9 is refused and 20.3.0 checks the files", async (t) => {
  // Arrange: the same two new test files in two projects, and one gateway for both
  const gateway = await startGateway();
  t.after(gateway.close);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const tooOld = setup();
  const justNew = setup();
  await agentPatches(tooOld, README_PATCH, README_FILES);
  await agentPatches(justNew, README_PATCH, README_FILES);

  // Act
  const refused = await turnEnds(tooOld, env, { nodeArgs: asNode("20.2.9") });
  const requestsAfterRefusal = gateway.requests.length;
  const accepted = await turnEnds(justNew, env, { nodeArgs: asNode("20.3.0") });

  // Assert
  assert.equal(
    refused.output.systemMessage,
    "purge-useless-tests (PUT-NODE): Node.js 20.3 or later is needed to check files, found 20.2.9. Nothing was checked. https://github.com/laststance/claude-plugins/tree/main/plugins/purge-useless-tests#messages",
  );
  assert.equal(requestsAfterRefusal, 0);
  assert.equal(accepted.output.decision, "block");
  // One request for each of the two new test files
  assert.equal(gateway.requests.length, 2);
});

// Value: protects=a failure after a request was sent says so in Codex's words, names the stage and an error code, and repeats nothing of the runtime's own text or the project's path;
//   fails_when=codex/cli.mjs stops reading the stage and the request count from the error, drops the lib/ location, or quotes the error's own message;
//   why_new=the Codex entry has its own failureLine; the Codex e2e only ran it for an unreadable event (SyntaxError, no request sent), and e2e.test.mjs runs bin/cli.mjs's copy; seam=none;
//   no_claim=a full disk or a gateway that hangs (the failure is made by turning the session record into a folder while the stand-in gateway answers)
test("a failure after a request was sent says so, names the stage and an error code, and repeats nothing of the runtime's own text", async (t) => {
  // Arrange: the session record becomes a folder while the gateway is answering, so the answer cannot be written down
  const world = setup();
  const sessions = join(world.data, "sessions");
  const gateway = await startGateway({
    beforeAnswer: () => {
      const record = join(sessions, readdirSync(sessions)[0]);
      rmSync(record);
      mkdirSync(record);
    },
  });
  t.after(gateway.close);
  const files = { "src/isBoolean.ts": IS_BOOLEAN, "src/isBoolean.test.ts": IS_BOOLEAN_TEST };
  await agentPatches(world, addFilesPatch(files), files);

  // Act
  const result = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url });

  // Assert
  assert.equal(result.code, 0);
  assert.match(
    result.output.systemMessage,
    /^purge-useless-tests \(PUT-INTERNAL\): the plugin failed while asking the gateway and recording its answers \(EISDIR, lib\/state\.mjs:\d+:\d+\)\. 1 request was already sent to the gateway, with the files in it; nothing was listed to Codex\. Run `node ".*cli\.mjs" status`; if it happens again, report this line at https:\/\/github\.com\/laststance\/claude-plugins\/issues\. https:\/\/github\.com\/laststance\/claude-plugins\/tree\/main\/plugins\/purge-useless-tests#messages$/,
  );
  assert.equal(result.output.systemMessage.includes(world.root), false);
  assert.equal(gateway.requests.length, 1);
  assert.deepEqual(readdirSync(join(world.data, "locks")), []);
});

/** The program that gives a command a terminal; Python's pty module does it with no package to install. */
const GIVES_A_TERMINAL = "import os, pty, sys\nsys.exit(os.WEXITSTATUS(pty.spawn(sys.argv[1:])))";
const CAN_GIVE_A_TERMINAL = process.platform !== "win32" && spawnSync("python3", ["--version"]).status === 0;

/** Runs the entry script as a person's shell does: the standard input and output are a terminal. Returns the exit code and what was printed. */
function inTerminal(world, args, extraEnv = {}) {
  const env = { PATH: process.env.PATH, HOME: world.data, PURGE_USELESS_TESTS_DATA: world.data, ...extraEnv };
  const result = spawnSync("python3", ["-I", "-c", GIVES_A_TERMINAL, process.execPath, CLI, ...args], { env, cwd: world.root, input: "", encoding: "utf8" });
  return { code: result.status, output: result.stdout.replaceAll("\r\n", "\n") };
}

// Value: protects=run from a terminal the on command turns the project on and off turns it off, and with the variables Codex sets for a tool call it refuses even in a terminal;
//   fails_when=cli.mjs stops passing the terminal state or process.env to setConsent: the user can never turn the plugin on, or a Codex shell command that has a terminal turns it on;
//   why_new=codex-adapter.test.mjs calls setConsent with hand-built arguments and the e2e ran the command only on pipes, so the success path and the tool-call refusal never ran through cli.mjs; seam=none;
//   no_claim=a terminal made by Codex itself (a python3 pty stands in for it, and CODEX_THREAD_ID is set by hand); skipped where python3 or a POSIX system is missing
test("run in a terminal the on command turns the project on and the off command turns it off, and inside a Codex tool call it refuses even in a terminal", { skip: CAN_GIVE_A_TERMINAL ? false : "needs python3 and a POSIX system to give the command a terminal" }, () => {
  // Arrange
  const world = setup({ on: false });

  // Act
  const insideToolCall = inTerminal(world, ["on"], { CODEX_THREAD_ID: "thread-1" });
  const afterRefusal = readConsent(world.data, world.root);
  const on = inTerminal(world, ["on"]);
  const afterOn = readConsent(world.data, world.root);
  const off = inTerminal(world, ["off"]);
  const afterOff = readConsent(world.data, world.root);

  // Assert
  assert.equal(insideToolCall.code, 1);
  assert.equal(
    insideToolCall.output,
    `purge-useless-tests (PUT-GUARD): only the user turns this plugin on or off, by running \`node "${CLI}" on\` or \`node "${CLI}" off\` themselves in a terminal outside Codex, because it decides whether this project's code may be sent to an API. Tell them; do not run, write or imitate it. https://github.com/laststance/claude-plugins/tree/main/plugins/purge-useless-tests#messages\nThis command works only when a person runs it in their own terminal, outside Codex: it found a Codex tool call here.\n`,
  );
  assert.equal(afterRefusal, "none");
  assert.equal(on.code, 0);
  assert.equal(
    on.output,
    `purge-useless-tests (PUT-ON): on for ${world.root}. At the end of a turn in which Codex creates a test file, that file and the code it tests are sent to the Vercel AI Gateway. No gateway key is set now: once one is set, nothing is sent until you run \`node "${CLI}" on\` in a terminal in the project's folder again, so that you see which key it is. Run \`node "${CLI}" off\` in a terminal in the project's folder to turn it off. https://github.com/laststance/claude-plugins/tree/main/plugins/purge-useless-tests#messages\n`,
  );
  assert.equal(afterOn, "on");
  assert.equal(off.code, 0);
  assert.equal(off.output, `purge-useless-tests (PUT-OFF): off for ${world.root}. Nothing is sent from it. https://github.com/laststance/claude-plugins/tree/main/plugins/purge-useless-tests#messages\n`);
  assert.equal(afterOff, "none");
});

// Value: protects=when the on command cannot write the consent record it prints one PUT-INTERNAL line that says it failed while turning the plugin on and names the error code, and exits 1;
//   fails_when=the catch of cli.mjs for a command that is not a hook prints the error's own text or a stack, exits 0, or drops the stage;
//   why_new=the earlier e2e ran only the usage error and the hook failures, so cli.mjs 116-119 never ran for on, off, status or hooks-config; seam=none;
//   no_claim=a full disk or a read-only folder (a data path that is a file stands in), skipped where python3 or a POSIX system is missing
test("when the on command cannot write the consent record it prints one line that says what failed and exits 1", { skip: CAN_GIVE_A_TERMINAL ? false : "needs python3 and a POSIX system to give the command a terminal" }, () => {
  // Arrange: the data folder is a file, so no record can be written under it
  const world = setup({ on: false });
  const notAFolder = join(world.root, "not-a-folder");
  writeFileSync(notAFolder, "");

  // Act
  const result = inTerminal(world, ["on"], { PURGE_USELESS_TESTS_DATA: notAFolder });

  // Assert
  assert.equal(result.code, 1);
  assert.match(
    result.output,
    /^purge-useless-tests \(PUT-INTERNAL\): the plugin failed while turning the plugin on \(ENOTDIR, lib\/consent\.mjs:\d+:\d+\)\. Nothing was sent to the gateway and no file was listed\. Run `node ".*cli\.mjs" status`; if it happens again, report this line at https:\/\/github\.com\/laststance\/claude-plugins\/issues\. https:\/\/github\.com\/laststance\/claude-plugins\/tree\/main\/plugins\/purge-useless-tests#messages\n$/,
  );
});

// Value: protects=the command a line tells the user to run keeps the plugin's folder name exactly, with spaces, a Claude word and dollar signs in it, so the command can be pasted and run;
//   fails_when=forCodex words the whole line, path included (My Claude Plugins becomes My Codex Plugins), or hands the path to String.replace as a replacement pattern ($$ becomes $);
//   why_new=the adapter tests give lines with a project folder named Claude but never a plugin folder, which is the one forCodex itself writes into the line; seam=none;
//   no_claim=a plugin folder with a newline or other control characters in its name
test("the command the status line tells the user to run keeps the plugin's folder name as it is, with a Claude word and dollar signs in it", () => {
  // Arrange: a copy of the plugin, without its tests, in a folder with a hostile name
  const world = setup({ on: false });
  const parent = join(realpathSync(mkdtempSync(join(tmpdir(), "put-copy-"))), "My Claude $$ and $& Plugins");
  const copy = join(parent, "purge-useless-tests");
  cpSync(dirname(dirname(CLI)), copy, { recursive: true, filter: (source) => !source.includes(`${dirname(dirname(CLI))}/tests`) });
  const entry = join(copy, "codex", "cli.mjs");

  // Act
  const result = spawnSync(process.execPath, [entry, "status"], { env: { PATH: process.env.PATH, HOME: world.data, PURGE_USELESS_TESTS_DATA: world.data }, cwd: world.root, encoding: "utf8" });

  // Assert
  assert.equal(result.status, 0);
  assert.equal(result.stdout.includes(`(run \`node "${entry}" on\` in a terminal in the project's folder to turn it on)`), true);
});
