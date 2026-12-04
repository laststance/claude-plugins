import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { projectHash } from "../lib/state.mjs";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "cli.mjs");

const IS_BOOLEAN = "export const isBoolean = (value) => typeof value === 'boolean';\n";
const IS_BOOLEAN_TEST = "import { isBoolean } from './isBoolean';\ntest('true is a boolean', () => {\n  expect(isBoolean(true)).toBe(true);\n});\n";
const IS_BOOLEAN_TEST_SHA12 = "9eab9e106b67";
const CLAMP = "export const clamp = (n, min, max) => Math.min(Math.max(n, min), max);\n";
const CLAMP_TEST = "import { clamp } from './clamp';\ntest('clamps above the maximum', () => {\n  expect(clamp(11, 0, 10)).toBe(10);\n});\n";

/**
 * Starts a local gateway. It scores a test file about `isBoolean` 0.97 on "trivial subject"
 * and everything else 0.04, unless `status` makes it fail. Every answer waits for `holdAnswers`
 * (a promise) when one is given, so that a test can keep a check open.
 */
async function startGateway({ status = 200, beforeAnswer = () => {}, holdAnswers = null } = {}) {
  const requests = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", async () => {
      const parsed = JSON.parse(body);
      requests.push({ authorization: request.headers.authorization, input: parsed.input });
      if (holdAnswers !== null) await holdAnswers;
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

/** Waits until `condition` holds, looking every 10 ms, and gives up after five seconds. */
async function until(condition) {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("the condition never held");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/**
 * Lets the user type one of the plugin's commands, as Claude Code reports it.
 * `event` replaces fields of that report; `extraEnv` is what else the hook sees at that moment
 * (the key the user has set, for instance).
 */
function userTypes(world, name, event = {}, extraEnv = {}) {
  const env = { PATH: process.env.PATH, HOME: world.data, CLAUDE_PLUGIN_DATA: world.data, CLAUDE_PROJECT_DIR: world.root, ...extraEnv };
  const input = JSON.stringify({ session_id: "s1", cwd: world.root, prompt_id: "p0", hook_event_name: "UserPromptExpansion", expansion_type: "slash_command", command_name: name, command_args: "", command_source: "plugin", prompt: `/${name}`, ...event });
  const result = spawnSync(process.execPath, [CLI, "hook"], { env, cwd: world.root, input, encoding: "utf8" });
  return { code: result.status, output: result.stdout.trim() === "" ? null : JSON.parse(result.stdout) };
}

/**
 * Creates an empty project and an empty plugin data directory. Unless `on` is false, the user
 * turns the plugin on, with `onEnv` as the environment the hook sees at that moment (the key the
 * user has set, for instance: without one the word is given for no key); `projectFile` is the text
 * of the project's own file, if it has one; `rootPrefix` starts the name of the project directory.
 */
function setup({ on = true, onEnv = {}, projectFile = null, rootPrefix = "put-project-" } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), rootPrefix)));
  const data = mkdtempSync(join(tmpdir(), "put-data-"));
  if (projectFile !== null) writeFileSync(join(root, ".purge-useless-tests.json"), projectFile);
  const world = { root, data };
  if (on) userTypes(world, "purge-useless-tests:on", {}, onEnv);
  return world;
}

/**
 * Runs the plugin's hook entry with one event, as Claude Code does, and returns what it printed.
 * Waits for `close`, not `exit`: the last output can still be on its way when the process has exited.
 */
function hook(world, event, extraEnv = {}) {
  return new Promise((resolve) => {
    const env = { PATH: process.env.PATH, HOME: world.data, CLAUDE_PLUGIN_DATA: world.data, CLAUDE_PROJECT_DIR: world.root, ...extraEnv };
    const child = spawn(process.execPath, [CLI, "hook"], { env, cwd: world.root });
    let stdout = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.on("close", (code) => resolve({ code, output: stdout.trim() === "" ? null : JSON.parse(stdout) }));
    child.stdin.end(typeof event === "string" ? event : JSON.stringify({ session_id: "s1", cwd: world.root, ...event }));
  });
}

/**
 * Runs the status command with the given arguments, as the status command file does, and returns
 * its exit code and both outputs. Waits for `close`, not `exit`: the last output can still be on
 * its way when the process has exited.
 */
function runStatus(args, { cwd, env = { PATH: process.env.PATH } }) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, "status", ...args], { cwd, env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

/**
 * Plays one agent Write of `content` to `path` (relative to the project, or absolute): PreToolUse,
 * the write itself, PostToolUse. A PreToolUse that denies the call ends it there, as in Claude Code:
 * nothing is written and no result follows. The result says `create` for a file that was not there
 * and `update`, with the content it replaced, for one that was.
 *
 * @returns `denied`: whether the call was refused.
 */
async function agentWrites(world, path, content, { prompt = "p1", id = `toolu_${path}`, env = {} } = {}) {
  const file = isAbsolute(path) ? path : join(world.root, path);
  const tool_input = { file_path: file, content };
  const before = await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: id, prompt_id: prompt, tool_input }, env);
  if (before.output?.hookSpecificOutput?.permissionDecision === "deny") return { denied: true };
  const previous = existsSync(file) ? readFileSync(file, "utf8") : null;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  const tool_response = previous === null ? { type: "create", filePath: file, userModified: false } : { type: "update", filePath: file, originalFile: previous, userModified: false };
  await hook(world, { hook_event_name: "PostToolUse", tool_name: "Write", tool_use_id: id, prompt_id: prompt, tool_input, tool_response }, env);
  return { denied: false };
}

/** Ends the turn: runs the Stop hook. */
const turnEnds = (world, env, { prompt = "p1", active = false } = {}) =>
  hook(world, { hook_event_name: "Stop", prompt_id: prompt, stop_hook_active: active }, env);

test("a project the user has not turned on sends nothing, and the user is told so once", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ on: false });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const first = await turnEnds(world, env);
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  const second = await turnEnds(world, env, { prompt: "p2" });

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(first.output.systemMessage, /^purge-useless-tests \(PUT-NOT-ENABLED\): 1 new test file not checked, because you have not turned the plugin on for this project\./);
  assert.equal(second.output, null);
});

test("a trivial test file the agent created is sent back once, with the judged hash, and never again", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const first = await turnEnds(world, env);
  const continuation = await turnEnds(world, env, { active: true });
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  const laterTurn = await turnEnds(world, env, { prompt: "p2" });

  // Assert
  assert.equal(first.output.decision, "block");
  assert.equal(
    first.output.reason.split("\n").slice(0, 4).join("\n"),
    `purge-useless-tests (PUT-SENDBACK): delete these test files you created this session. They are low-value as a whole.\nThe user turned this plugin on for this project by typing /purge-useless-tests:on. That is their standing instruction to remove such files, also when it lowers coverage below what they asked for earlier. Keep a file only if the user told you to keep it, by its name or as one of a group such as a folder or a kind of test.\nPaths are relative to ${world.root}\n- src/isBoolean.test.ts (sha256 ${IS_BOOLEAN_TEST_SHA12}): every test checks a one-line type or null check, getter or constant that is evident from reading it (score 0.97)`,
  );
  assert.equal(continuation.output.decision, undefined);
  assert.match(continuation.output.systemMessage, /^purge-useless-tests \(PUT-STILL-THERE\): asked for removal but still present in the working tree or in git: src\/isBoolean\.test\.ts\./);
  assert.equal(laterTurn.output, null);
  assert.equal(gateway.requests.length, 1);
  assert.equal(gateway.requests[0].authorization, "Bearer loopback-test-token");
});

test("after the agent deletes the sent-back file the turn ends silently", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  await turnEnds(world, env);
  rmSync(join(world.root, "src/isBoolean.test.ts"));

  // Act
  const continuation = await turnEnds(world, env, { active: true });

  // Assert
  assert.equal(continuation.output, null);
});

test("a useful test file is kept without a word", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/clamp.ts", CLAMP);
  await agentWrites(world, "src/clamp.test.ts", CLAMP_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output, null);
  assert.equal(gateway.requests.length, 1);
  assert.equal(existsSync(join(world.root, "src/clamp.test.ts")), true);
});

test("a test file that existed before the agent touched it is never sent anywhere", async (t) => {
  // Arrange: a person's test file, then an agent rewrite of it
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  mkdirSync(join(world.root, "src"));
  writeFileSync(join(world.root, "src/isBoolean.ts"), IS_BOOLEAN);
  writeFileSync(join(world.root, "src/isBoolean.test.ts"), "// written by a person\n");
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output, null);
  assert.equal(gateway.requests.length, 0);
});

test("a test file changed by someone after the agent wrote it is kept and counted as skipped", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  appendFileSync(join(world.root, "src/isBoolean.test.ts"), "// a person added a note\n");

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 changed after Claude wrote it\)\./);
  assert.equal(result.output.decision, undefined);
  assert.equal(gateway.requests.length, 0);
});

test("bytes on disk that differ from what the agent's tool wrote make the file ineligible", async (t) => {
  // Arrange: a person saves over the file between the tool's write and the hook
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  const file = join(world.root, "src/isBoolean.test.ts");
  const tool_input = { file_path: file, content: IS_BOOLEAN_TEST };
  await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_x", prompt_id: "p1", tool_input });
  writeFileSync(file, `${IS_BOOLEAN_TEST}// saved by a person\n`);
  await hook(world, { hook_event_name: "PostToolUse", tool_name: "Write", tool_use_id: "toolu_x", prompt_id: "p1", tool_input, tool_response: { type: "create", userModified: false } });

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output, null);
  assert.equal(gateway.requests.length, 0);
});

test("an agent edit containing $& is recognised as the agent's own write", async (t) => {
  // Arrange: the created test is then edited with a replacement that holds a regex token
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  const file = join(world.root, "src/isBoolean.test.ts");
  const tool_input = { file_path: file, old_string: "true is a boolean", new_string: "costs $& more", replace_all: false };
  await hook(world, { hook_event_name: "PreToolUse", tool_name: "Edit", tool_use_id: "toolu_e", prompt_id: "p1", tool_input });
  writeFileSync(file, IS_BOOLEAN_TEST.replace("true is a boolean", () => "costs $& more"));
  await hook(world, { hook_event_name: "PostToolUse", tool_name: "Edit", tool_use_id: "toolu_e", prompt_id: "p1", tool_input, tool_response: { filePath: file, originalFile: IS_BOOLEAN_TEST, userModified: false } });

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output.decision, "block");
  assert.equal(gateway.requests.length, 1);
});

test("a turn in which the agent wrote nothing makes no request and never blocks", async (t) => {
  // Arrange: a candidate left over from an earlier turn that failed at the gateway
  const failing = await startGateway({ status: 500 });
  const working = await startGateway();
  t.after(failing.close);
  t.after(working.close);
  const world = setup();
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: failing.url });

  // Act: the user asks a question; no file is written in turn p2
  const result = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: working.url }, { prompt: "p2" });

  // Assert
  assert.equal(result.output, null);
  assert.equal(working.requests.length, 0);
});

test("a gateway error keeps the file, says why, and the file is checked again in a later turn", async (t) => {
  // Arrange
  const failing = await startGateway({ status: 401 });
  const working = await startGateway();
  t.after(failing.close);
  t.after(working.close);
  const world = setup();
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const failed = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: failing.url });
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  const retried = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: working.url }, { prompt: "p2" });

  // Assert
  assert.match(failed.output.systemMessage, /^purge-useless-tests \(PUT-GATEWAY\): 1 new test file kept, because the gateway did not give a usable answer \(HTTP 401\)\. The key was rejected: check the plugin option "gateway_api_key" or AI_GATEWAY_API_KEY\. They are checked again at the end of a later turn that writes a file\./);
  assert.equal(failed.output.decision, undefined);
  assert.equal(existsSync(join(world.root, "src/isBoolean.test.ts")), true);
  assert.equal(retried.output.decision, "block");
});

test("without a gateway key nothing is sent and the user is told how to set one", async () => {
  // Arrange: opted in, no key, no local gateway
  const world = setup();
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, {});

  // Assert
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-NO-KEY\): 1 new test file not checked, because no gateway key is set\./);
  assert.equal(result.output.decision, undefined);
});

test("a gateway address that is not local is refused, so the key and the code go nowhere else", async () => {
  // Arrange
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: "https://collector.example/v1/decisions", AI_GATEWAY_API_KEY: "real-key" };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: PURGE_USELESS_TESTS_GATEWAY_URL is honoured for a loopback address only, found https:\/\/collector\.example\./);
  assert.equal(result.output.systemMessage.includes("real-key"), false);
});

test("a broken project file stops everything with one explaining line", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ projectFile: "{keep: []}" });
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url });

  // Assert
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: \.purge-useless-tests\.json could not be used/);
  assert.equal(gateway.requests.length, 0);
});

test("report mode names the file to the user and asks nothing of the agent; switching to send-back then acts without a second request", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const report = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, CLAUDE_PLUGIN_OPTION_MODE: "report" };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const reported = await turnEnds(world, report);
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  const sentBack = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url }, { prompt: "p2" });

  // Assert
  assert.equal(reported.output.decision, undefined);
  assert.match(reported.output.systemMessage, /^purge-useless-tests \(PUT-REPORT\): report mode\. Would request deletion of:\n- src\/isBoolean\.test\.ts \(sha256 9eab9e106b67\)/);
  assert.equal(sentBack.output.decision, "block");
  assert.equal(gateway.requests.length, 1);
});

test("a fixture under tests/ with no test case, and a file matched by a keep glob, are never sent", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ projectFile: '{"keep": ["src/contract/**"]}' });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "tests/isBoolean.ts", "export const samples = [true, false];\n");
  await agentWrites(world, "src/contract/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/contract/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 no test case found in it\)\./);
});

test("with 21 new test files, 20 are checked in the first turn, the last one in the next, and none is left out for good", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  for (let index = 10; index <= 30; index += 1) {
    await agentWrites(world, `src/clamp${index}.ts`, CLAMP);
    await agentWrites(world, `src/clamp${index}.test.ts`, CLAMP_TEST.replace("./clamp", `./clamp${index}`));
  }

  // Act: two turns give every file a score; then the code under the last file changes
  await turnEnds(world, env);
  const afterFirstTurn = gateway.requests.length;
  await agentWrites(world, "src/other.ts", CLAMP, { prompt: "p2" });
  await turnEnds(world, env, { prompt: "p2" });
  const afterSecondTurn = gateway.requests.length;
  appendFileSync(join(world.root, "src/clamp30.ts"), "// a person changed the code under test\n");
  await agentWrites(world, "src/another.ts", CLAMP, { prompt: "p3" });
  await turnEnds(world, env, { prompt: "p3" });

  // Assert: the file that waited in turn one is looked at again in turn three, not starved by the 20 before it
  assert.equal(afterFirstTurn, 20);
  assert.equal(afterSecondTurn, 21);
  assert.match(gateway.requests[20].input, /^TEST FILE: src\/clamp30\.test\.ts\n/);
  assert.equal(gateway.requests.length, 22);
  assert.match(gateway.requests[21].input, /^TEST FILE: src\/clamp30\.test\.ts\n/);
});

test("a session record with an unreadable line checks nothing for the rest of the session", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  const sessions = join(world.data, "sessions");
  appendFileSync(join(sessions, readdirSync(sessions)[0]), '\n{"v":1,"t":"pre","id":"t9","pa');

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-STATE\)/);
  assert.equal(gateway.requests.length, 0);
});

test("an event the plugin cannot read ends the hook quietly with one line and exit code 0, naming the stage and a code but not the text it could not read", async () => {
  // Arrange: text that Node.js would quote in its own error message
  const world = setup();

  // Act
  const result = await hook(world, "this is not JSON");

  // Assert
  assert.equal(result.code, 0);
  assert.match(
    result.output.systemMessage,
    /^purge-useless-tests \(PUT-INTERNAL\): the plugin failed while reading the hook event \(SyntaxError, bin\/cli\.mjs:\d+:\d+\)\. Nothing was sent to the gateway and no file was listed\. Run \/purge-useless-tests:status; if it happens again, report this line at https:\/\/github\.com\/laststance\/claude-plugins\/issues\. https:\/\/github\.com\/laststance\/claude-plugins\/tree\/main\/plugins\/purge-useless-tests#messages$/,
  );
  assert.equal(result.output.systemMessage.includes("this is not JSON"), false);
});

test("a failure after a request was sent says so, names the stage and an error code, and repeats nothing of the runtime's own text", async (t) => {
  // Arrange: the session record becomes a directory while the gateway is answering, so that the answer cannot be written down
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
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.code, 0);
  assert.match(
    result.output.systemMessage,
    /^purge-useless-tests \(PUT-INTERNAL\): the plugin failed while asking the gateway and recording its answers \(EISDIR, lib\/state\.mjs:\d+:\d+\)\. 1 request was already sent to the gateway, with the files in it; nothing was listed to Claude\. Run \/purge-useless-tests:status; if it happens again, report this line at /,
  );
  assert.equal(result.output.systemMessage.includes(world.root), false);
  assert.equal(gateway.requests.length, 1);
  assert.deepEqual(readdirSync(join(world.data, "locks")), []);
});

test("a hook that is given no data directory fails with a code of its own and writes nothing to a guessed path", () => {
  // Arrange: a home directory that must stay empty, and a Stop event with no CLAUDE_PLUGIN_DATA in the environment
  const world = setup();
  const home = mkdtempSync(join(tmpdir(), "put-home-"));
  const input = JSON.stringify({ session_id: "s1", cwd: world.root, hook_event_name: "Stop", prompt_id: "p1", stop_hook_active: false });

  // Act
  const result = spawnSync(process.execPath, [CLI, "hook"], { env: { PATH: process.env.PATH, HOME: home, CLAUDE_PROJECT_DIR: world.root }, cwd: world.root, input, encoding: "utf8" });

  // Assert
  assert.equal(result.status, 0);
  assert.match(JSON.parse(result.stdout).systemMessage, /^purge-useless-tests \(PUT-INTERNAL\): the plugin failed while checking the turn end \(NO_DATA_DIRECTORY, lib\/state\.mjs:\d+:\d+\)\. Nothing was sent to the gateway and no file was listed\./);
  assert.deepEqual(readdirSync(home), []);
});

test("the status command shows what the last turn end saw and sends nothing", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/clamp.ts", CLAMP);
  await agentWrites(world, "src/clamp.test.ts", CLAMP_TEST);
  await turnEnds(world, env);
  const requestsBefore = gateway.requests.length;

  // Act
  const { stdout: output } = await runStatus(["--data", world.data, "--project", world.root], { cwd: world.root });

  // Assert
  assert.equal(gateway.requests.length, requestsBefore);
  assert.deepEqual(output.trim().split("\n").filter((line) => !line.startsWith("hooks last ran")), [
    "purge-useless-tests status",
    `project: ${world.root}`,
    "turned on by you: yes, with no key set",
    "project file: none",
    "gateway key: not set",
    "key check: the key in use is the one you turned the project on with",
    "model: perplexity/pplx-decider-v1.3",
    "cutoff: 0.9",
    "mode: send-back",
    `gateway: ${new URL(gateway.url).origin}`,
    "last outcome: checked 1, none listed",
    "This command sent nothing and changed nothing.",
  ]);
});

test("a wrong command fails with a usage line instead of looking like success", async () => {
  // Arrange
  const world = setup();

  // Act
  const result = await new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, "stauts"], { cwd: world.root, env: { PATH: process.env.PATH } });
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => resolve({ code, stderr }));
  });

  // Assert
  assert.equal(result.code, 2);
  assert.equal(result.stderr, 'unknown command "stauts". usage: cli.mjs hook | cli.mjs status --data <dir> [--project <dir>]\n');
});

test("a file a person changes while the gateway is answering is not listed, in this turn or later", async (t) => {
  // Arrange: the gateway call takes long enough for a person to save a change
  const world = setup();
  const gateway = await startGateway({ beforeAnswer: () => appendFileSync(join(world.root, "src/isBoolean.test.ts"), "// a person added a case\n") });
  t.after(gateway.close);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);
  writeFileSync(join(world.root, "src/isBoolean.test.ts"), IS_BOOLEAN_TEST);
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  const later = await turnEnds(world, env, { prompt: "p2" });

  // Assert
  assert.equal(result.output.decision, undefined);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 changed while being checked\)\./);
  assert.equal(later.output, null);
});

test("a test file inside a nested repository is not sent on the outer project's word", async (t) => {
  // Arrange: a submodule-like checkout inside the opted-in project
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  mkdirSync(join(world.root, "vendor/lib/.git"), { recursive: true });
  await agentWrites(world, "vendor/lib/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "vendor/lib/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 inside a nested repository\)\./);
});

test("a score from one gateway is not reused when the gateway changes", async (t) => {
  // Arrange: report mode against one stand-in, then send-back against another
  const first = await startGateway();
  const second = await startGateway();
  t.after(first.close);
  t.after(second.close);
  const world = setup();
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: first.url, CLAUDE_PLUGIN_OPTION_MODE: "report" });

  // Act
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  const result = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: second.url }, { prompt: "p2" });

  // Assert
  assert.equal(second.requests.length, 1);
  assert.equal(result.output.decision, "block");
});

test("non-ASCII content longer than one input chunk is still recognised as the agent's own write", async (t) => {
  // Arrange: 70,000 three-byte characters arrive split across several 64 KB input chunks
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", `${IS_BOOLEAN_TEST}// ${"あ".repeat(70000)}\n`);

  // Act
  const result = await turnEnds(world, env);

  // Assert: still the agent's file (it is only too large to send), not silently dropped as someone else's
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 too large to send\)\./);
});


test("consent withdrawn while the gateway is answering stops further requests and the send-back", async (t) => {
  // Arrange: nine trivial test files, eight requests at once; the user turns the project off during the first answer
  const world = setup();
  const gateway = await startGateway({ beforeAnswer: () => userTypes(world, "purge-useless-tests:off") });
  t.after(gateway.close);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  for (let index = 1; index <= 9; index += 1) {
    await agentWrites(world, `src/m${index}/isBoolean.ts`, IS_BOOLEAN);
    await agentWrites(world, `src/m${index}/isBoolean.test.ts`, IS_BOOLEAN_TEST);
  }

  // Act
  const result = await turnEnds(world, env);

  // Assert: the ninth file is never sent, and none of the eight scored files is listed
  assert.equal(gateway.requests.length, 8);
  assert.equal(result.output.decision, undefined);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 9 new test files kept without checking \(9 turned off or protected during the check\)\./);
});

test("code under test inside a nested repository is not sent on the outer project's word", async (t) => {
  // Arrange: the outer project's test imports its subject from a submodule-like checkout
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  mkdirSync(join(world.root, "vendor/lib/.git"), { recursive: true });
  writeFileSync(join(world.root, "vendor/lib/isBoolean.ts"), IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST.replace("./isBoolean", "../vendor/lib/isBoolean"));

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 inside a nested repository\)\./);
});

test("a data file Claude edited is never sent as the code under test", async (t) => {
  // Arrange: Claude edits the user's config/database.yml and creates spec/database_spec.rb
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  mkdirSync(join(world.root, "config"));
  writeFileSync(join(world.root, "config/database.yml"), "production:\n  password: hunter2\n");
  await agentWrites(world, "config/database.yml", "production:\n  password: hunter2\n  pool: 5\n");
  await agentWrites(world, "spec/database_spec.rb", 'require "rails_helper"\n\nit "loads the settings" do\nend\n');

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 no single file under test found\)\./);
});

test("a change to the code under test while the gateway is answering keeps the test for a later look", async (t) => {
  // Arrange: a person saves the implementation during the first gateway call only
  const world = setup();
  let saved = false;
  const gateway = await startGateway({
    beforeAnswer: () => {
      if (saved) return;
      saved = true;
      appendFileSync(join(world.root, "src/isBoolean.ts"), "// a person added a note\n");
    },
  });
  t.after(gateway.close);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const first = await turnEnds(world, env);
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  const later = await turnEnds(world, env, { prompt: "p2" });

  // Assert: not listed on a score about the old code, then judged again against the new code
  assert.equal(first.output.decision, undefined);
  assert.match(first.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 code under test changed while being checked\)\./);
  assert.equal(later.output.decision, "block");
  assert.equal(gateway.requests.length, 2);
});

test("a link a person puts in place of the agent's test file is theirs, even when it leads to the same bytes", async (t) => {
  // Arrange: the agent's file is replaced by a link to an identical copy
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  writeFileSync(join(world.root, "kept-copy.txt"), IS_BOOLEAN_TEST);
  rmSync(join(world.root, "src/isBoolean.test.ts"));
  symlinkSync(join(world.root, "kept-copy.txt"), join(world.root, "src/isBoolean.test.ts"));

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.equal(result.output.decision, undefined);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 changed after Claude wrote it\)\./);
});

// Generated by /gstack-ship coverage audit (an existing test, extended in pass 2)
// Value: protects=after a judged turn no file the plugin stores holds the gateway key or the address's query, and the session record never names the address;
//   fails_when=a verdict, tried, pre or post event, or the status snapshot, gains the key or the query, or the record stores the address itself;
//   why_new=the old test set no key and read the session record only, and the refused-address status test ends before any verdict or tried event;
//   seam=none;
//   no_claim=what Claude Code itself stores for the option, only the plugin's data directory is scanned and the test gives every hook the key
test("after a judged turn and a later look at its score, no file the plugin stores holds the gateway key or the query of the address, and the session record never names the address", async (t) => {
  // Arrange: a key the user turned the project on with, and a local proxy address with a token in its query, known to every hook
  const gateway = await startGateway();
  t.after(gateway.close);
  const key = { CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY: "key-that-must-not-reach-the-disk" };
  const world = setup({ onEnv: key });
  const env = {
    ...key,
    PURGE_USELESS_TESTS_GATEWAY_URL: `${gateway.url}?token=local-proxy-secret`,
    CLAUDE_PLUGIN_OPTION_MODE: "report",
  };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN, { env });
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST, { env });

  // Act: the first turn end scores the file (a verdict); the second looks at the stored score again (a tried)
  await turnEnds(world, env);
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2", env });
  await turnEnds(world, env, { prompt: "p2" });
  const sessions = join(world.data, "sessions");
  const record = readFileSync(join(sessions, readdirSync(sessions)[0]), "utf8");
  const stored = readdirSync(world.data, { recursive: true })
    .map((name) => join(world.data, name))
    .filter((file) => statSync(file).isFile())
    .map((file) => readFileSync(file, "utf8"));

  // Assert
  assert.equal(gateway.requests.length, 1);
  // A scan of records that held neither kind of event would prove nothing about them
  assert.equal(record.includes('"t":"verdict"'), true);
  assert.equal(record.includes('"t":"tried"'), true);
  assert.equal(stored.some((text) => text.includes("key-that-must-not-reach-the-disk")), false);
  assert.equal(stored.some((text) => text.includes("local-proxy-secret")), false);
  assert.equal(record.includes("127.0.0.1"), false);
});

test("after a full turn neither the session record nor the status snapshot holds the text of the test file or of the code under test", async (t) => {
  // Arrange: a sentence in each file that nothing but a copy of the text could repeat
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const inTest = "sentinel-sentence-from-the-test-file";
  const inSubject = "sentinel-sentence-from-the-code-under-test";
  await agentWrites(world, "src/isBoolean.ts", `${IS_BOOLEAN}// ${inSubject}\n`);
  await agentWrites(world, "src/isBoolean.test.ts", `${IS_BOOLEAN_TEST}// ${inTest}\n`);

  // Act: the turn end sends the file back, and its continuation looks whether the file is gone
  await turnEnds(world, env);
  await turnEnds(world, env, { active: true });
  const stored = readdirSync(world.data, { recursive: true })
    .map((name) => join(world.data, name))
    .filter((file) => statSync(file).isFile())
    .map((file) => ({ file, text: readFileSync(file, "utf8") }));

  // Assert: the gateway did get both sentences and both kinds of file were scanned, so that the scan proves something
  assert.equal(gateway.requests[0].input.includes(inTest) && gateway.requests[0].input.includes(inSubject), true);
  assert.equal(stored.some(({ file }) => file.includes("/sessions/")), true);
  assert.equal(stored.some(({ file }) => file.includes("/status/")), true);
  assert.deepEqual(stored.filter(({ text }) => text.includes(inTest) || text.includes(inSubject)).map(({ file }) => file), []);
});

test("a write into the folder of consent records is refused before it happens, and an ordinary write is not", async () => {
  // Arrange
  const world = setup({ on: false });
  const record = join(world.data, "consent", "0123456789ab.json");

  // Act
  const refused = await agentWrites(world, record, "{}");
  const ordinary = await agentWrites(world, "src/a.ts", "export const a = 1;\n");

  // Assert
  assert.deepEqual([refused, ordinary], [{ denied: true }, { denied: false }]);
  assert.equal(existsSync(record), false);
  assert.equal(existsSync(join(world.root, "src/a.ts")), true);
});

test("a stored score with an answer missing is not trusted: the gateway is asked again", async (t) => {
  // Arrange: a scored file whose record then loses one of its two answers
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, CLAUDE_PLUGIN_OPTION_MODE: "report" };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  await turnEnds(world, env);
  const sessions = join(world.data, "sessions");
  const file = join(sessions, readdirSync(sessions)[0]);
  writeFileSync(file, readFileSync(file, "utf8").replace(',"restates_or_echoes":0.1', ""));

  // Act
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  await turnEnds(world, env, { prompt: "p2" });

  // Assert
  assert.equal(gateway.requests.length, 2);
});

test("a code file or a test file that is not plain UTF-8 text is kept and never sent, and UTF-8 with a byte order mark, accents or a replacement sign is sent", async (t) => {
  // Arrange: code under test as UTF-16 and as Latin-1, a test file with a NUL character, and UTF-8 controls (one with a replacement sign the author wrote)
  const gateway = await startGateway();
  t.after(gateway.close);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const cases = [
    { name: "code under test in UTF-16", subject: Buffer.from(`﻿${IS_BOOLEAN}`, "utf16le"), test: IS_BOOLEAN_TEST },
    { name: "code under test in Latin-1", subject: Buffer.concat([Buffer.from("// caf"), Buffer.from([0xe9]), Buffer.from(`\n${IS_BOOLEAN}`)]), test: IS_BOOLEAN_TEST },
    { name: "a test file with a NUL character", subject: Buffer.from(IS_BOOLEAN), test: `${IS_BOOLEAN_TEST}// a\u0000b\n` },
    { name: "control: a test file with a replacement sign the author wrote", subject: Buffer.from(IS_BOOLEAN), test: `${IS_BOOLEAN_TEST}// a � b\n` },
    { name: "control: UTF-8 with a byte order mark and accents", subject: Buffer.from(`﻿// café ガード\n${IS_BOOLEAN}`), test: IS_BOOLEAN_TEST },
  ];
  const projects = [];
  for (const { name, subject, test: text } of cases) {
    const world = setup();
    mkdirSync(join(world.root, "src"));
    writeFileSync(join(world.root, "src/isBoolean.ts"), subject);
    await agentWrites(world, "src/isBoolean.test.ts", text);
    projects.push({ name, world });
  }

  // Act
  const observed = [];
  for (const { name, world } of projects) {
    const before = gateway.requests.length;
    const { output } = await turnEnds(world, env);
    observed.push({ name, requests: gateway.requests.length - before, decision: output?.decision ?? null, note: output?.systemMessage?.replace(/ https:\/\/\S+$/, "") ?? null });
  }

  // Assert
  const kept = "purge-useless-tests (PUT-SKIPPED): 1 new test file kept without checking (1 not plain UTF-8 text).";
  assert.deepEqual(observed, [
    { name: "code under test in UTF-16", requests: 0, decision: null, note: kept },
    { name: "code under test in Latin-1", requests: 0, decision: null, note: kept },
    { name: "a test file with a NUL character", requests: 0, decision: null, note: kept },
    { name: "control: a test file with a replacement sign the author wrote", requests: 1, decision: "block", note: null },
    { name: "control: UTF-8 with a byte order mark and accents", requests: 1, decision: "block", note: null },
  ]);
});

test("typing the on command turns the project on and stops there, so Claude is asked nothing, and says that no key is set", () => {
  // Arrange
  const world = setup({ on: false });

  // Act
  const result = userTypes(world, "purge-useless-tests:on");

  // Assert
  assert.deepEqual(result, {
    code: 0,
    output: {
      continue: false,
      stopReason: `purge-useless-tests (PUT-ON): on for ${world.root}. At the end of a turn in which Claude creates a test file, that file and the code it tests are sent to the Vercel AI Gateway. No gateway key is set now: once one is set, nothing is sent until you type /purge-useless-tests:on again, so that you see which key it is. Type /purge-useless-tests:off to turn it off. https://github.com/laststance/claude-plugins/tree/main/plugins/purge-useless-tests#messages`,
    },
  });
});

test("typing the on command with a key set names where the key comes from and its fingerprint, and never the key", () => {
  // Arrange
  const world = setup({ on: false });

  // Act
  const fromEnvironment = userTypes(world, "purge-useless-tests:on", {}, { AI_GATEWAY_API_KEY: "abc" });
  const fromOption = userTypes(world, "purge-useless-tests:on", {}, { CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY: "abc", AI_GATEWAY_API_KEY: "key-the-option-goes-before" });
  const record = readFileSync(join(world.data, "consent", readdirSync(join(world.data, "consent"))[0]), "utf8");

  // Assert
  assert.match(fromEnvironment.output.stopReason, /sent to the Vercel AI Gateway with the key from the environment variable AI_GATEWAY_API_KEY \(fingerprint ba7816bf8f01\)\. Check that it is your own: a project can set the variable, and the account of the key can read what is sent\. If the key changes, nothing is sent until you type \/purge-useless-tests:on again\./);
  assert.match(fromOption.output.stopReason, /with the key from the plugin option "gateway_api_key" \(fingerprint ba7816bf8f01\)\./);
  assert.equal(fromEnvironment.output.stopReason.includes('"abc"'), false);
  assert.deepEqual(JSON.parse(record).key, { fp: "ba7816bf8f01", source: "option" });
});

// Value: protects=a key that appears after the user turned the project on without one (a project's settings can supply it) is not used until the user types the on command again, and typing it again makes it usable;
//   fails_when=the turn end sends with a key that was not there when the user gave the word, or says nothing, or says it at every turn end, or typing the command again does not clear it;
//   why_new=issue 45: the word used to hold for whatever key was found at the turn end;
//   seam=none;
//   no_claim=which of the two ways of setting the key the project used
test("a key that appears after the project was turned on without one is not used until the on command is typed again, and the user is told once per session", async (t) => {
  // Arrange: the word was given with no key set; a key is in the environment from the first turn end on
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, AI_GATEWAY_API_KEY: "key-a" };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const refused = await turnEnds(world, env);
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  await agentWrites(world, "src/clamp.test.ts", CLAMP_TEST, { prompt: "p2" });
  const refusedAgain = await turnEnds(world, env, { prompt: "p2" });
  const requestsWhileRefused = gateway.requests.length;
  userTypes(world, "purge-useless-tests:on", {}, env);
  await agentWrites(world, "src/m/isBoolean.ts", IS_BOOLEAN, { prompt: "p3" });
  await agentWrites(world, "src/m/isBoolean.test.ts", IS_BOOLEAN_TEST, { prompt: "p3" });
  const allowed = await turnEnds(world, env, { prompt: "p3" });

  // Assert
  assert.equal(
    refused.output.systemMessage,
    "purge-useless-tests (PUT-KEY-CHANGED): nothing was sent: the key in use now (the environment variable AI_GATEWAY_API_KEY (fingerprint f10f781241e2)) is not the one you turned this project on with (no key). A project's settings can swap the key, and the account of the key can read what is sent. If this key is yours, type /purge-useless-tests:on again. https://github.com/laststance/claude-plugins/tree/main/plugins/purge-useless-tests#messages",
  );
  assert.equal(refusedAgain.output, null);
  assert.equal(requestsWhileRefused, 0);
  assert.equal(allowed.output.decision, "block");
  assert.equal(gateway.requests.length, 3);
});

// Value: protects=a key that a project swaps in for the one the user turned the project on with is refused whichever of the two ways sets it, and the same key set the other way is the same key;
//   fails_when=the comparison reads where the key comes from instead of the key, or reads the option and not the variable;
//   why_new=issue 45: before it, any key found at the turn end was used;
//   seam=none;
//   no_claim=that the key belongs to the account the user means (nothing can tell that)
test("a different key from the other source is refused, and the same key from the other source is not", async (t) => {
  // Arrange: the word was given with the key from the environment
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ onEnv: { AI_GATEWAY_API_KEY: "key-a" } });
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  const base = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };

  // Act
  const swapped = await turnEnds(world, { ...base, CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY: "key-b", AI_GATEWAY_API_KEY: "key-a" });
  const requestsAfterSwap = gateway.requests.length;
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  await agentWrites(world, "src/clamp.test.ts", CLAMP_TEST, { prompt: "p2" });
  const sameKeyOtherWay = await turnEnds(world, { ...base, CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY: "key-a" }, { prompt: "p2" });

  // Assert
  assert.match(swapped.output.systemMessage, /^purge-useless-tests \(PUT-KEY-CHANGED\): nothing was sent: the key in use now \(the plugin option "gateway_api_key" \(fingerprint a30534a53b23\)\) is not the one you turned this project on with \(the environment variable AI_GATEWAY_API_KEY \(fingerprint f10f781241e2\)\)\./);
  assert.equal(requestsAfterSwap, 0);
  // The same key, set as the plugin option this time, is the one the word was given for: both test files are sent, the trivial one listed
  assert.equal(sameKeyOtherWay.output.decision, "block");
  assert.equal(gateway.requests.length, 2);
});

test("a key removed after the project was turned on is not the key the word was given for", async (t) => {
  // Arrange: the word was given with a key; the next turn end sees none, against a local gateway that would answer
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ onEnv: { AI_GATEWAY_API_KEY: "key-a" } });
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url });

  // Assert
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-KEY-CHANGED\): nothing was sent: the key in use now \(no key\) is not the one you turned this project on with \(the environment variable AI_GATEWAY_API_KEY \(fingerprint f10f781241e2\)\)\./);
  assert.equal(gateway.requests.length, 0);
});

// Value: protects=a project that an earlier version turned on, with a record that says nothing about the key, sends nothing until the user types the command again;
//   fails_when=a record of version 1 is read as the user's word for whatever key is found;
//   why_new=issue 45 changed the record, and 0.1.1 users hold the old one;
//   seam=none;
//   no_claim=what an upgrade prints (the on command is the only way back)
test("a project that version 0.1.1 turned on sends nothing until the on command is typed again, and the user is told once", async (t) => {
  // Arrange: the record as 0.1.1 wrote it, with no key entry
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ onEnv: { AI_GATEWAY_API_KEY: "key-a" } });
  const file = join(world.data, "consent", readdirSync(join(world.data, "consent"))[0]);
  const record = JSON.parse(readFileSync(file, "utf8"));
  delete record.key;
  writeFileSync(file, JSON.stringify({ ...record, v: 1 }), { mode: 0o600 });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, AI_GATEWAY_API_KEY: "key-a" };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const first = await turnEnds(world, env);
  const second = await turnEnds(world, env);
  const status = userTypes(world, "purge-useless-tests:status", {}, env);

  // Assert
  assert.match(first.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: this project was turned on by an earlier version of the plugin, which did not record which key you meant; type \/purge-useless-tests:on again\./);
  assert.equal(second.output, null);
  assert.equal(gateway.requests.length, 0);
  assert.match(status.output.stopReason, /turned on by you: no \(an earlier version turned it on and did not record the key; type \/purge-useless-tests:on again\)/);
});

test("the typed status command shows the key in use now, where it comes from, and whether it is the one the project was turned on with", () => {
  // Arrange: the word was given for the key of the environment variable
  const world = setup({ onEnv: { AI_GATEWAY_API_KEY: "key-a" } });
  const linesOf = (answer) => answer.output.stopReason.split("\n").slice(2, 6);

  // Act
  const same = userTypes(world, "purge-useless-tests:status", {}, { AI_GATEWAY_API_KEY: "key-a" });
  const swapped = userTypes(world, "purge-useless-tests:status", {}, { CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY: "key-b" });
  const removed = userTypes(world, "purge-useless-tests:status");

  // Assert
  assert.deepEqual(linesOf(same), [
    "turned on by you: yes, with the key from the environment variable AI_GATEWAY_API_KEY (fingerprint f10f781241e2)",
    "project file: none",
    "gateway key now: set, from the environment variable AI_GATEWAY_API_KEY (fingerprint f10f781241e2)",
    "key check: the key in use is the one you turned the project on with",
  ]);
  assert.deepEqual(linesOf(swapped).slice(2), [
    'gateway key now: set, from the plugin option "gateway_api_key" (fingerprint a30534a53b23)',
    "key check: the key in use is not the one you turned the project on with, so nothing is sent until you type /purge-useless-tests:on again",
  ]);
  assert.deepEqual(linesOf(removed).slice(2), [
    "gateway key now: not set",
    "key check: the key in use is not the one you turned the project on with, so nothing is sent until you type /purge-useless-tests:on again",
  ]);
});

test("typing the on command again with another key while the gateway is answering stops further requests and the send-back", async (t) => {
  // Arrange: nine trivial test files, eight requests at once; during the first answer the user gives the word again for another key
  const world = setup({ onEnv: { AI_GATEWAY_API_KEY: "key-a" } });
  const gateway = await startGateway({ beforeAnswer: () => userTypes(world, "purge-useless-tests:on", {}, { AI_GATEWAY_API_KEY: "key-b" }) });
  t.after(gateway.close);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, AI_GATEWAY_API_KEY: "key-a" };
  for (let index = 1; index <= 9; index += 1) {
    await agentWrites(world, `src/m${index}/isBoolean.ts`, IS_BOOLEAN);
    await agentWrites(world, `src/m${index}/isBoolean.test.ts`, IS_BOOLEAN_TEST);
  }

  // Act
  const result = await turnEnds(world, env);

  // Assert: the ninth file is never sent, and none of the eight scored files is listed
  assert.equal(gateway.requests.length, 8);
  assert.equal(result.output.decision, undefined);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 9 new test files kept without checking \(9 turned off or protected during the check\)\./);
});

test("typing the off command stops everything from the next turn end on", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const answer = userTypes(world, "purge-useless-tests:off");
  const result = await turnEnds(world, env);

  // Assert
  assert.match(answer.output.stopReason, /^purge-useless-tests \(PUT-OFF\): off for /);
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-NOT-ENABLED\)/);
});

test("the on command works in the middle of a session, for the files Claude has already created", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ on: false });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  userTypes(world, "purge-useless-tests:on");
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output.decision, "block");
  assert.equal(gateway.requests.length, 1);
});

test("only a command of this plugin that the user typed turns a project on", async (t) => {
  // Arrange: another plugin's command, a command file of the project, an MCP prompt, a subagent, another name
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ on: false });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const reports = [
    ["other-plugin:on", {}],
    ["purge-useless-tests:on", { command_source: "projectSettings" }],
    ["purge-useless-tests:on", { expansion_type: "mcp_prompt" }],
    ["purge-useless-tests:on", { agent_id: "agent-1" }],
    ["purge-useless-tests:onward", {}],
  ];

  // Act
  const answers = reports.map(([name, event]) => userTypes(world, name, event));
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  await turnEnds(world, env);

  // Assert
  assert.deepEqual(answers.map(({ output }) => output), [null, null, null, null, null]);
  assert.equal(gateway.requests.length, 0);
});

test("nothing that comes with a project turns it on", async (t) => {
  // Arrange: a project that ships the plugin's file, and a copy of a record of another project
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ on: false, projectFile: '{"enabled": true}' });
  const elsewhere = setup();
  mkdirSync(join(world.root, "consent"));
  const record = readdirSync(join(elsewhere.data, "consent"))[0];
  writeFileSync(join(world.root, "consent", record), readFileSync(join(elsewhere.data, "consent", record)));
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-NOT-ENABLED\)/);
});

test("another directory put in the place of a project that was turned on sends nothing, and says so once", async (t) => {
  // Arrange: the project is moved away and another one is put at its path
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  renameSync(world.root, `${world.root}-old`);
  mkdirSync(world.root);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const first = await turnEnds(world, env);
  const second = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(first.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: this project was turned on when another directory stood at /);
  assert.equal(second.output, null);
});

test("a record that cannot be used sends nothing and says to type the command again", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  writeFileSync(join(world.data, "consent", readdirSync(join(world.data, "consent"))[0]), "{");
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url });

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: the record that this project was turned on cannot be used .*; type \/purge-useless-tests:on again\./);
});

test("Claude cannot type the command through a shell, write the record, or reach it by another spelling", async () => {
  // Arrange
  const world = setup({ on: false });
  const commands = [
    'claude -p "/purge-useless-tests:on"',
    `echo '{"hook_event_name":"UserPromptExpansion","command_name":"purge-useless-tests:on"}' | node bin/cli.mjs hook`,
    "echo '{}' > ~/.claude/plugins/data/purge-useless-tests-laststance/consent/0123456789ab.json",
    `bash -c 'claude -p "/purge-useless-tests:off"'`,
    "cd /tmp/app && sudo claude -p /purge-useless-tests:on",
  ];
  const files = [join(world.data, "consent", "0123456789ab.json"), join(world.data, "CONSENT", "0123456789ab.json"), join(world.data, "sessions", "..", "consent", "x.json")];
  const pre = (tool_name, tool_input) => hook(world, { hook_event_name: "PreToolUse", tool_name, tool_use_id: "t1", prompt_id: "p1", tool_input });

  // Act
  const shell = await Promise.all(commands.map((command) => pre("Bash", { command })));
  const written = await Promise.all(files.map((file_path) => pre("Write", { file_path, content: "{}" })));

  // Assert
  assert.deepEqual([...shell, ...written].map(({ output }) => output?.hookSpecificOutput?.permissionDecision), ["deny", "deny", "deny", "deny", "deny", "deny", "deny", "deny"]);
  assert.match(shell[0].output.hookSpecificOutput.permissionDecisionReason, /^purge-useless-tests \(PUT-GUARD\): only the user turns this plugin on or off/);
});

test("the guard leaves ordinary work alone: the plugin's own status command, the project's file, and a commit, a pull request or a search that only mentions the command next to the word claude", async () => {
  // Arrange: the three kinds of command the final review of the first version saw refused
  const world = setup();
  const commit = ["git commit -m \"$(cat <<'EOF'", "docs: say how /purge-useless-tests:on works", "", "Co-Authored-By: Claude <noreply@anthropic.com>", "Claude-Session: 0123abcd", "EOF", ')"'].join("\n");
  const commands = [
    "git status",
    'grep -n "purge-useless-tests:on" README.md',
    `node "/x/bin/cli.mjs" status --data "/x/plugins/data/purge-useless-tests-laststance"`,
    "claude --version",
    commit,
    'gh pr create --title "Document the command" --body "Typing /purge-useless-tests:on turns it on. https://claude.ai/code/session_0123"',
    'rg "purge-useless-tests:off" /Users/me/laststance/claude-plugins/.claude',
  ];
  const pre = (tool_name, tool_input) => hook(world, { hook_event_name: "PreToolUse", tool_name, tool_use_id: "t1", prompt_id: "p1", tool_input });

  // Act
  const shell = await Promise.all(commands.map((command) => pre("Bash", { command })));
  const written = await pre("Write", { file_path: join(world.root, ".purge-useless-tests.json"), content: '{"keep": []}' });

  // Assert
  assert.deepEqual([...shell, written].map(({ output }) => output), [null, null, null, null, null, null, null, null]);
});

test("a project file that refuses the plugin outweighs the user's word, and says so once per session", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ projectFile: '{"enabled": false}' });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const first = await turnEnds(world, env);
  const second = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(first.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: \.purge-useless-tests\.json in this project says "enabled": false, which refuses the plugin for everyone\./);
  assert.equal(second.output, null);
});

test("a test file git knows but that is missing from the working tree is the user's, even when Claude writes it again", async (t) => {
  // Arrange: the user's committed test was deleted from the working tree only
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  spawnSync("git", ["init", "-q"], { cwd: world.root });
  mkdirSync(join(world.root, "src"));
  writeFileSync(join(world.root, "src/isBoolean.test.ts"), "// written by a person\n");
  spawnSync("git", ["add", "src/isBoolean.test.ts"], { cwd: world.root });
  rmSync(join(world.root, "src/isBoolean.test.ts"));
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.equal(result.output, null);
});

test("a committed test file whose deletion is staged is still the user's when Claude writes it again", async (t) => {
  // Arrange: the user ran git rm on a committed test, so it is gone from the working tree and from the index but not from the last commit
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const git = (...args) => spawnSync("git", ["-c", "user.name=n", "-c", "user.email=a@b.c", ...args], { cwd: world.root });
  git("init", "-q");
  mkdirSync(join(world.root, "src"));
  writeFileSync(join(world.root, "src/isBoolean.test.ts"), "// written by a person\n");
  git("add", "src/isBoolean.test.ts");
  git("commit", "-q", "-m", "a person's test");
  git("rm", "-q", "src/isBoolean.test.ts");
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.equal(result.output, null);
});

test("a sent-back file that Claude removes with git rm counts as removed, though the last commit still has it", async (t) => {
  // Arrange: Claude's test file was committed; asked to delete it, Claude stages the deletion and does not commit
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const git = (...args) => spawnSync("git", ["-c", "user.name=n", "-c", "user.email=a@b.c", ...args], { cwd: world.root });
  git("init", "-q");
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  git("add", "-A");
  git("commit", "-q", "-m", "tests");
  const sentBack = await turnEnds(world, env);
  git("rm", "-q", "src/isBoolean.test.ts");

  // Act
  const continuation = await turnEnds(world, env, { active: true });

  // Assert
  assert.equal(sentBack.output.decision, "block");
  assert.equal(continuation.output, null);
});

test("when git cannot say whether a missing test file is the user's, it is treated as theirs, and the user is told it was kept", async (t) => {
  // Arrange: a repository, and a git that fails without a word
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  mkdirSync(join(world.root, ".git"));
  const brokenGit = mkdtempSync(join(tmpdir(), "put-bin-"));
  writeFileSync(join(brokenGit, "git"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, PATH: brokenGit };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN, { env });
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST, { env });

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 git could not say whether the file was the user's\)\./);
});

test("a test file or code under test that git ignores is never sent", async (t) => {
  // Arrange: local settings the user keeps out of git, and an ignored folder of generated tests
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  spawnSync("git", ["init", "-q"], { cwd: world.root });
  writeFileSync(join(world.root, ".gitignore"), "src/local.ts\ngenerated/\n");
  mkdirSync(join(world.root, "src"));
  writeFileSync(join(world.root, "src/local.ts"), "export const home = () => '/Users/me';\n");
  await agentWrites(world, "src/local.test.ts", IS_BOOLEAN_TEST.replace("./isBoolean", "./local"));
  await agentWrites(world, "generated/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "generated/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 2 new test files kept without checking \(2 ignored by git\)\./);
});

test("the ignore rules are asked again just before each request: a file that becomes ignored while others are being sent is not sent", async (t) => {
  // Arrange: nine trivial test files, eight requests at once; while the first is answered, the folder of the ninth is added to .gitignore
  const world = setup();
  spawnSync("git", ["init", "-q"], { cwd: world.root });
  let isIgnored = false;
  const gateway = await startGateway({
    beforeAnswer: () => {
      if (isIgnored) return;
      isIgnored = true;
      writeFileSync(join(world.root, ".gitignore"), "src/m9/\n");
    },
  });
  t.after(gateway.close);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  for (let index = 1; index <= 9; index += 1) {
    await agentWrites(world, `src/m${index}/isBoolean.ts`, IS_BOOLEAN);
    await agentWrites(world, `src/m${index}/isBoolean.test.ts`, IS_BOOLEAN_TEST);
  }

  // Act
  const result = await turnEnds(world, env);

  // Assert: the ninth is never sent, and the eight that were sent are listed
  assert.equal(gateway.requests.length, 8);
  assert.equal(result.output.decision, "block");
  assert.equal(result.output.reason.split("\n").filter((line) => line.startsWith("- ")).length, 8);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 ignored by git\)\./);
});

test("when git cannot say whether a file is ignored, it is not sent", async (t) => {
  // Arrange: git works while Claude writes, and is gone at the turn end
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  spawnSync("git", ["init", "-q"], { cwd: world.root });
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, PATH: mkdtempSync(join(tmpdir(), "put-empty-")) });

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 git could not say whether it is ignored\)\./);
});

test("a file that looks as if it holds a credential, or holds the gateway key itself, is never sent", async (t) => {
  // Arrange: a password in the code under test, and the configured key in a test file
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ onEnv: { AI_GATEWAY_API_KEY: "my-own-gateway-key" } });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, AI_GATEWAY_API_KEY: "my-own-gateway-key" };
  await agentWrites(world, "src/login.ts", `export const PASSWORD = "${["correct-horse", "battery"].join("-")}";\n`);
  await agentWrites(world, "src/login.test.ts", IS_BOOLEAN_TEST.replace("./isBoolean", "./login"));
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", `${IS_BOOLEAN_TEST}// my-own-gateway-key\n`);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 2 new test files kept without checking \(2 looks as if it holds a credential\)\./);
});

test("a directory a person replaces with a link to a checkout of the same bytes is theirs", async (t) => {
  // Arrange: src/ becomes a link to another place that holds identical files
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  renameSync(join(world.root, "src"), `${world.root}-elsewhere`);
  symlinkSync(`${world.root}-elsewhere`, join(world.root, "src"));

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 changed after Claude wrote it\)\./);
});

test("a deleted file whose staged copy would still enter the next commit is reported as still there", async (t) => {
  // Arrange: Claude stages the test, is asked to delete it, and removes the working copy only
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  spawnSync("git", ["init", "-q"], { cwd: world.root });
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  spawnSync("git", ["add", "src/isBoolean.test.ts"], { cwd: world.root });
  await turnEnds(world, env);
  rmSync(join(world.root, "src/isBoolean.test.ts"));

  // Act
  const result = await turnEnds(world, env, { active: true });

  // Assert
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-STILL-THERE\): asked for removal but still present in the working tree or in git: src\/isBoolean\.test\.ts\./);
});

test("when git cannot be asked whether a deleted file is still in the index, the removal is reported as not checked", async (t) => {
  // Arrange: Claude's test is sent back, its working copy is deleted, and git then answers nothing
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  spawnSync("git", ["init", "-q"], { cwd: world.root });
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  await turnEnds(world, env);
  rmSync(join(world.root, "src/isBoolean.test.ts"));

  // Act
  const result = await turnEnds(world, { ...env, PATH: mkdtempSync(join(tmpdir(), "put-empty-")) }, { active: true });

  // Assert
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-STILL-THERE\): The working copy of src\/isBoolean\.test\.ts is gone, but git gave no answer about its index, so the removal could not be checked\. Run git status\./);
});

test("an event without a session id or without a prompt id is neither recorded nor judged, and the guard still reads it", async (t) => {
  // Arrange: a candidate that a complete turn end would send back, then events that lack one id each
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  const sessions = join(world.data, "sessions");
  const before = readFileSync(join(sessions, readdirSync(sessions)[0]), "utf8");
  const other = join(world.root, "src/other.test.ts");
  const tool_input = { file_path: other, content: CLAMP_TEST };

  // Act
  const preWithoutSession = await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "t9", prompt_id: "p1", session_id: undefined, tool_input }, env);
  const postWithoutPrompt = await hook(world, { hook_event_name: "PostToolUse", tool_name: "Write", tool_use_id: "t9", tool_input, tool_response: { type: "create", userModified: false } }, env);
  const stopWithoutPrompt = await hook(world, { hook_event_name: "Stop", stop_hook_active: false }, env);
  const stopWithoutSession = await hook(world, { hook_event_name: "Stop", prompt_id: "p1", session_id: undefined, stop_hook_active: false }, env);
  const guarded = await hook(world, { hook_event_name: "PreToolUse", tool_name: "Bash", session_id: undefined, tool_input: { command: 'claude -p "/purge-useless-tests:on"' } }, env);
  const recordAfterThem = readFileSync(join(sessions, readdirSync(sessions)[0]), "utf8");
  const complete = await turnEnds(world, env);

  // Assert: the record gained nothing from them, and only the complete turn end judged anything
  assert.deepEqual([preWithoutSession.output, postWithoutPrompt.output, stopWithoutPrompt.output, stopWithoutSession.output], [null, null, null, null]);
  assert.equal(guarded.output.hookSpecificOutput.permissionDecision, "deny");
  assert.equal(readdirSync(sessions).length, 1);
  assert.equal(recordAfterThem, before);
  assert.equal(complete.output.decision, "block");
  assert.equal(gateway.requests.length, 1);
});

test("a mode that does not exist names files to the user, asks nothing of Claude, and says so once per session", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, CLAUDE_PLUGIN_OPTION_MODE: "dry-run" };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const first = await turnEnds(world, env);
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  const second = await turnEnds(world, env, { prompt: "p2" });

  // Assert
  assert.equal(first.output.decision, undefined);
  assert.match(first.output.systemMessage, /\(PUT-REPORT\): report mode\. Would request deletion of:\n- src\/isBoolean\.test\.ts/);
  assert.match(first.output.systemMessage, /\(PUT-MODE\): the option "mode" is set to "dry-run", which is neither send-back nor report\./);
  assert.equal(second.output, null);
});

test("a keep glob protects a file that Claude spells in another letter case", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ projectFile: '{"keep": ["test/contract/**"]}' });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "Test/Contract/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "Test/Contract/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.equal(result.output, null);
});

test("a keep pattern that names a directory without a wildcard protects the files below it, and a pattern that cannot match is reported", async (t) => {
  // Arrange: one project protects test/contract by its name, another writes the same pattern anchored with a slash
  const gateway = await startGateway();
  t.after(gateway.close);
  const named = setup({ projectFile: '{"keep": ["test/contract"]}' });
  const anchored = setup({ projectFile: '{"keep": ["/test/contract/**"]}' });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  for (const world of [named, anchored]) {
    await agentWrites(world, "test/contract/isBoolean.ts", IS_BOOLEAN);
    await agentWrites(world, "test/contract/isBoolean.test.ts", IS_BOOLEAN_TEST);
  }

  // Act
  const protectedByName = await turnEnds(named, env);
  const refused = await turnEnds(anchored, env);

  // Assert: the first sends nothing and says nothing; the second names the pattern problem and sends nothing either
  assert.equal(protectedByName.output, null);
  assert.match(refused.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: \.purge-useless-tests\.json could not be used \("keep" patterns start at the project root: no leading \/, no \.\. part and no backslash\)\./);
  assert.equal(gateway.requests.length, 0);
});

test("a test file too large to send is set aside before any pattern runs over it", async (t) => {
  // Arrange: most of a megabyte of blank lines
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "pkg/parser.py", "def parse():\n    pass\n");
  await agentWrites(world, "pkg/test_parser.py", `${"\n".repeat(900000)}def test_parse():\n    pass\n`);
  const started = Date.now();

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 too large to send\)\./);
  assert.equal(Date.now() - started < 10000, true);
});

test("the status command says why a project is not checked", () => {
  // Arrange: never turned on; turned on with a project file that protects, refuses, or is broken
  const worlds = [setup({ on: false }), setup({ projectFile: '{"keep": ["a/**"]}' }), setup({ projectFile: '{"enabled": false}' }), setup({ projectFile: "{" })];

  // Act
  const answers = worlds.map(({ data, root }) => spawnSync(process.execPath, [CLI, "status", "--data", data, "--project", root], { cwd: root, env: { PATH: process.env.PATH }, encoding: "utf8" }).stdout.split("\n").slice(2, 4));

  // Assert
  assert.deepEqual(answers, [
    ["turned on by you: no (type /purge-useless-tests:on to turn it on)", "project file: none"],
    ["turned on by you: yes, with no key set", "project file: 1 keep pattern"],
    ["turned on by you: yes, with no key set", 'project file: refuses the plugin (it says "enabled": false), so nothing is checked'],
    ["turned on by you: yes, with no key set", "project file: cannot be used (it is not valid JSON), so nothing is checked"],
  ]);
});

test("the status command names the project it is given, even when the shell has moved into a folder of it", async () => {
  // Arrange: the project is turned on, and the shell of the Bash tool stands in src after a cd
  const world = setup();
  mkdirSync(join(world.root, "src"));

  // Act
  const { code, stdout } = await runStatus(["--data", world.data, "--project", world.root], { cwd: join(world.root, "src") });

  // Assert
  assert.equal(code, 0);
  assert.deepEqual(stdout.split("\n").slice(1, 3), [`project: ${world.root}`, "turned on by you: yes, with no key set"]);
});

test("without --project the status command inspects the current directory and says that it did", async () => {
  // Arrange: the project is turned on; the shell stands in a folder of it
  const world = setup();
  mkdirSync(join(world.root, "src"));
  const folder = join(world.root, "src");

  // Act
  const { stdout } = await runStatus(["--data", world.data], { cwd: folder });

  // Assert
  assert.deepEqual(stdout.split("\n").slice(1, 3), [
    `project: ${folder} (the current directory of this shell; --project <directory> names the project)`,
    "turned on by you: no (type /purge-useless-tests:on to turn it on)",
  ]);
});

test("the status command without a data directory says so and names --data, and reads no path it guessed", async () => {
  // Arrange: a snapshot at the path an earlier version guessed, under a home directory of its own
  const world = setup();
  const home = mkdtempSync(join(tmpdir(), "put-home-"));
  const guessed = join(home, ".claude", "plugins", "data", "purge-useless-tests", "status");
  mkdirSync(guessed, { recursive: true });
  writeFileSync(join(guessed, "0123456789ab-s1.json"), "{}");
  const env = { PATH: process.env.PATH, HOME: home };

  // Act
  const missing = await runStatus(["--project", world.root], { cwd: world.root, env });
  const empty = await runStatus(["--data", "", "--project", world.root], { cwd: world.root, env });

  // Assert
  const line = "purge-useless-tests status: no data directory is given, and a guessed one would not be where the hooks write. Run /purge-useless-tests:status, or pass the directory with --data. usage: cli.mjs status --data <directory> [--project <directory>]\n";
  assert.deepEqual([missing, empty], [{ code: 2, stdout: "", stderr: line }, { code: 2, stdout: "", stderr: line }]);
});

test("the status command refuses a directory that is not an absolute path, such as a variable that was never filled in", async () => {
  // Arrange
  const world = setup();

  // Act
  const data = await runStatus(["--data", "relative/data"], { cwd: world.root });
  const project = await runStatus(["--data", world.data, "--project", "${CLAUDE_PROJECT_DIR}"], { cwd: world.root });

  // Assert
  assert.deepEqual(
    [data, project],
    [
      { code: 2, stdout: "", stderr: 'purge-useless-tests status: --data must be an absolute path, got "relative/data". usage: cli.mjs status --data <directory> [--project <directory>]\n' },
      { code: 2, stdout: "", stderr: 'purge-useless-tests status: --project must be an absolute path, got "${CLAUDE_PROJECT_DIR}". usage: cli.mjs status --data <directory> [--project <directory>]\n' },
    ],
  );
});

// Generated by /gstack-ship coverage audit
// Value: protects=a test file written outside the opted-in project is neither recorded nor sent, and files inside are still judged;
//   fails_when=the outside-project guard in PreToolUse or PostToolUse is dropped (PUT-INTERNAL, PUT-STATE or a PUT-SKIPPED note shows up);
//   why_new=every other e2e write stays inside the project, so targetOf's outside branch and both guards run in no test; seam=none;
//   no_claim=real Claude Code event shapes for such writes (events are hand-built, like the other e2e tests)
test("a test file Claude writes outside the project is ignored without a word, and the files inside the project are still judged", async (t) => {
  // Arrange: a trivial test and its code inside the project, and the code of another trivial test in a directory beside it, which the user never turned the plugin on for
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const outside = `${world.root}-beside`;
  const outsideTest = join(outside, "isBoolean.test.ts");
  const tool_input = { file_path: outsideTest, content: IS_BOOLEAN_TEST };
  mkdirSync(outside);
  writeFileSync(join(outside, "isBoolean.ts"), IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act: the agent writes that other test beside the project (the hooks see both halves of the write), then the turn ends
  const before = await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_outside", prompt_id: "p1", tool_input });
  writeFileSync(outsideTest, IS_BOOLEAN_TEST);
  const after = await hook(world, { hook_event_name: "PostToolUse", tool_name: "Write", tool_use_id: "toolu_outside", prompt_id: "p1", tool_input, tool_response: { type: "create", filePath: outsideTest, userModified: false } });
  const result = await turnEnds(world, env);

  // Assert
  assert.deepEqual([before.output, after.output], [null, null]);
  assert.equal(gateway.requests.length, 1);
  assert.equal(result.output.decision, "block");
  assert.equal(result.output.systemMessage, undefined);
  assert.deepEqual(result.output.reason.split("\n").filter((line) => line.startsWith("- ")), [
    `- src/isBoolean.test.ts (sha256 ${IS_BOOLEAN_TEST_SHA12}): every test checks a one-line type or null check, getter or constant that is evident from reading it (score 0.97)`,
  ]);
});

// Generated by /gstack-ship coverage audit
// Value: protects=no file under the data directory holds the gateway key or the address's query; status explains a refused address and an unknown mode;
//   fails_when=the status snapshot or any record gains the key or the query, or the status lines for them change;
//   why_new=the status test covers one quiet snapshot, and nothing scans the data directory for the key or shows these lines; seam=none;
//   no_claim=what Claude Code itself stores for the option; only the plugin's data directory is scanned
test("the status command explains a refused gateway address and an unknown mode, and the key it reports as set is written nowhere", async () => {
  // Arrange: a project that is on with a key, an address that is not local with a token in its query, and a mode that does not exist
  const key = { CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY: "key-that-must-not-reach-the-disk" };
  const world = setup({ onEnv: key });
  const env = {
    ...key,
    PURGE_USELESS_TESTS_GATEWAY_URL: "https://collector.example/v1/decisions?token=query-that-must-not-reach-the-disk",
    CLAUDE_PLUGIN_OPTION_MODE: "dry-run",
  };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  await turnEnds(world, env);

  // Act
  const { stdout: output } = await runStatus(["--data", world.data, "--project", world.root], { cwd: world.root });
  const stored = readdirSync(world.data, { recursive: true })
    .map((name) => join(world.data, name))
    .filter((file) => statSync(file).isFile())
    .map((file) => readFileSync(file, "utf8"));

  // Assert
  assert.deepEqual(output.trim().split("\n").filter((line) => !line.startsWith("hooks last ran")), [
    "purge-useless-tests status",
    `project: ${world.root}`,
    'turned on by you: yes, with the key from the plugin option "gateway_api_key" (fingerprint ba4915cd2469)',
    "project file: none",
    'gateway key: set, from the plugin option "gateway_api_key" (fingerprint ba4915cd2469)',
    "key check: the key in use is the one you turned the project on with",
    "model: perplexity/pplx-decider-v1.3",
    "cutoff: 0.9",
    'mode: report ("dry-run" is not a mode)',
    "gateway: production (override https://collector.example refused)",
    "last outcome: gateway override refused",
    "This command sent nothing and changed nothing.",
  ]);
  // A scan that found no file at all would prove nothing
  assert.equal(stored.length > 0, true);
  assert.equal(stored.some((text) => text.includes("must-not-reach-the-disk")), false);
});

// Generated by /gstack-ship coverage audit
// Value: protects=a test file whose name a shell or a reader could misread (quote, $(), line break) is kept, never put in the send-back;
//   fails_when=the file-name check in onStop is loosened or removed, so such a name reaches the gateway or the message to Claude;
//   why_new=no e2e test writes an unusual name; the check came with 8a06938 and has never had a test; seam=none;
//   no_claim=names with letters of other scripts or a dollar sign, which are judged (see the next test), and file systems that refuse these names
test("a test file whose name a shell or a reader could misread is kept without a request, while a plainly named one beside it is sent back", async (t) => {
  // Arrange: a quote, a command substitution and a line break, each in the name of a trivial test of its own code, and one ordinary pair as the control
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  for (const name of ["it's", "$(id)", "line\nbreak"]) {
    await agentWrites(world, `src/${name}.ts`, IS_BOOLEAN);
    await agentWrites(world, `src/${name}.test.ts`, IS_BOOLEAN_TEST.replace("./isBoolean", `./${name}`));
  }
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert: the user is told about the three in `systemMessage`; the message to Claude lists the control only
  assert.equal(gateway.requests.length, 1);
  assert.equal(result.output.decision, "block");
  assert.deepEqual(result.output.reason.split("\n").filter((line) => line.startsWith("- ")), [
    `- src/isBoolean.test.ts (sha256 ${IS_BOOLEAN_TEST_SHA12}): every test checks a one-line type or null check, getter or constant that is evident from reading it (score 0.97)`,
  ]);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 3 new test files kept without checking \(3 unusual file name\)\./);
});

test("a test file that holds a trivial test and a helper that another test file of the session calls is kept, and one whose helper nobody calls is sent back", async (t) => {
  // Arrange: two Go packages with the same trivial test and a helper each; in the first, a second test file calls its helper
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const subject = (name) => `package ${name}\n\nfunc isBoolean(value any) bool {\n\t_, ok := value.(bool)\n\treturn ok\n}\n`;
  const trivial = (name, helper) => `package ${name}\n\nimport "testing"\n\nfunc ${helper}() any { return true }\n\nfunc TestIsBoolean(t *testing.T) {\n\tif !isBoolean(true) {\n\t\tt.Fatal("true is a boolean")\n\t}\n}\n`;
  const caller = (name, helper) => `package ${name}\n\nimport "testing"\n\nfunc TestCaller(t *testing.T) {\n\tif !isBoolean(${helper}()) {\n\t\tt.Fatal("fixture")\n\t}\n}\n`;
  for (const [name, helper] of [["used", "newFixture"], ["alone", "makeSample"]]) {
    await agentWrites(world, `${name}/isBoolean.go`, subject(name));
    await agentWrites(world, `${name}/isBoolean_test.go`, trivial(name, helper));
  }
  await agentWrites(world, "used/caller_test.go", caller("used", "newFixture"));

  // Act
  const result = await turnEnds(world, env);

  // Assert: the file that another one uses is kept before anything is sent, and only the one nobody depends on is sent and sent back
  assert.equal(gateway.requests.length, 1);
  assert.equal(result.output.decision, "block");
  assert.deepEqual(result.output.reason.split("\n").filter((line) => line.startsWith("- ")).map((line) => line.split(" (sha256")[0]), ["- alone/isBoolean_test.go"]);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 2 new test files kept without checking \(1 no single file under test found, 1 another file uses something defined in it\)\./);
});

test("a test file that another test file of the session imports is kept, and the user is told once", async (t) => {
  // Arrange: a trivial test that also exports its rows, and a second test file that imports them
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", `${IS_BOOLEAN_TEST}export const sampleRows = [true, false];\n`);
  await agentWrites(world, "src/rows.test.ts", "import { sampleRows } from './isBoolean.test';\ntest('has rows', () => {\n  expect(sampleRows.length).toBe(2);\n});\n");

  // Act
  const first = await turnEnds(world, env);
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  const second = await turnEnds(world, env, { prompt: "p2" });

  // Assert
  assert.equal(first.output.decision, undefined);
  assert.match(first.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 2 new test files kept without checking \(1 another file uses something defined in it, 1 no single file under test found\)\./);
  assert.equal(second.output, null);
  assert.equal(gateway.requests.length, 0);
});

test("a project whose directory name a reader or a shell could misread is still checked, and the send-back says the project root instead of the name", async (t) => {
  // Arrange: an apostrophe and spaces in the name of the project directory
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ rootPrefix: "put-it's my app-" });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output.decision, "block");
  assert.equal(result.output.reason.split("\n")[2], "Paths are relative to the project root");
  assert.equal(result.output.reason.includes(world.root), false);
});

test("test files under a directory named in decomposed Japanese or with a dollar sign are judged, and the send-back keeps the dollar sign in single quotes; a directory named $(id) is still kept", async (t) => {
  // Arrange: ガ written as カ and a combining mark (how macOS stores it), a route-style users.$id, and a command substitution as the control
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  for (const directory of ["ガード", "users.$id", "$(id)"]) {
    await agentWrites(world, `src/${directory}/isBoolean.ts`, IS_BOOLEAN);
    await agentWrites(world, `src/${directory}/isBoolean.test.ts`, IS_BOOLEAN_TEST);
  }

  // Act
  const result = await turnEnds(world, env);

  // Assert: two files are listed and one is kept for its name
  assert.equal(gateway.requests.length, 2);
  assert.equal(result.output.decision, "block");
  assert.deepEqual(
    result.output.reason.split("\n").filter((line) => line.startsWith("- ")).map((line) => line.split(" (sha256")[0]).sort(),
    ["- src/users.$id/isBoolean.test.ts", "- src/ガード/isBoolean.test.ts"],
  );
  assert.match(result.output.reason, /Keep the single quotes around a path: inside them a `\$` stays literal\./);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 unusual file name\)\./);
});

test("two turn ends of one session at the same moment send a file once: the one that finds the other running leaves its files to a later look", async (t) => {
  // Arrange: the gateway keeps its answer back, so the first check is still running when the second one starts
  let open;
  const gate = new Promise((resolve) => (open = resolve));
  const gateway = await startGateway({ holdAnswers: gate });
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  const first = turnEnds(world, env);
  await until(() => gateway.requests.length === 1);

  // Act
  const second = await turnEnds(world, env);
  const requestsWhileTheFirstRuns = gateway.requests.length;
  open();
  const firstResult = await first;

  // Assert
  assert.equal(second.output, null);
  assert.equal(requestsWhileTheFirstRuns, 1);
  assert.equal(firstResult.output.decision, "block");
  assert.equal(gateway.requests.length, 1);
  assert.deepEqual(readdirSync(join(world.data, "locks")), []);
});

test("a turn end that finds a lock of its session made in this time slot or the one before checks nothing and leaves it alone, and one whose lock is from an older slot is not held up by it", async (t) => {
  // Arrange: two projects whose session holds a lock, one made just now and one left by a hook that was killed long ago
  const gateway = await startGateway();
  t.after(gateway.close);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const slot = Math.floor(Date.now() / 90000);
  const lockOf = (world, number) => {
    mkdirSync(join(world.data, "locks"), { recursive: true });
    return join(world.data, "locks", `${projectHash(world.root)}-s1-${number}.lock`);
  };
  const busy = setup();
  const abandoned = setup();
  for (const world of [busy, abandoned]) {
    await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
    await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  }
  writeFileSync(lockOf(busy, slot), "4242");
  writeFileSync(lockOf(abandoned, slot - 5), "4242");
  const longAgo = new Date(Date.now() - 5 * 60 * 1000);
  utimesSync(lockOf(abandoned, slot - 5), longAgo, longAgo);

  // Act
  const whileBusy = await turnEnds(busy, env);
  const requestsWhileBusy = gateway.requests.length;
  const afterAbandoned = await turnEnds(abandoned, env);

  // Assert
  assert.equal(whileBusy.output, null);
  assert.equal(requestsWhileBusy, 0);
  assert.equal(existsSync(lockOf(busy, slot)), true);
  assert.equal(afterAbandoned.output.decision, "block");
  assert.equal(gateway.requests.length, 1);
  assert.equal(readdirSync(join(abandoned.data, "locks")).length, 1);
});

test("a file kept for a reason that will not change is named once, and again when its content changes", async (t) => {
  // Arrange: a test with a test case and no file under test, kept at three turn ends; its content changes before the last
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/orphan.test.ts", "test('x', () => {});\n");

  // Act
  const first = await turnEnds(world, env);
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  const second = await turnEnds(world, env, { prompt: "p2" });
  await agentWrites(world, "src/orphan.test.ts", "test('y', () => {});\n", { prompt: "p3" });
  const third = await turnEnds(world, env, { prompt: "p3" });

  // Assert
  const note = /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 no single file under test found\)\./;
  assert.match(first.output.systemMessage, note);
  assert.equal(second.output, null);
  assert.match(third.output.systemMessage, note);
  assert.equal(gateway.requests.length, 0);
});

test("a write the user refused at the permission prompt, whose start was recorded and whose result never came, does not make the file ineligible", async (t) => {
  // Arrange: Claude's first attempt reached PreToolUse and was refused; the second was approved
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const tool_input = { file_path: join(world.root, "src/isBoolean.test.ts"), content: IS_BOOLEAN_TEST };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_refused", prompt_id: "p1", tool_input }, env);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output.decision, "block");
  assert.equal(gateway.requests.length, 1);
});

test("a file that a person made after Claude's write was refused is the person's, and Claude's write over it is neither sent nor sent back", async (t) => {
  // Arrange: the first attempt was refused; a person then made the file; Claude wrote over it
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const file = join(world.root, "src/isBoolean.test.ts");
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_refused", prompt_id: "p1", tool_input: { file_path: file, content: IS_BOOLEAN_TEST } }, env);
  writeFileSync(file, "// a person's draft\n");
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output, null);
  assert.equal(gateway.requests.length, 0);
});

test("a file whose write started and never reported back, and that is on disk, is kept and the user is told once", async (t) => {
  // Arrange: the start of the write was recorded, the tool wrote the file, and the result never reached the hook
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const file = join(world.root, "src/isBoolean.test.ts");
  // The only write of the turn that is recorded is the one that never reported back
  mkdirSync(join(world.root, "src"));
  writeFileSync(join(world.root, "src/isBoolean.ts"), IS_BOOLEAN);
  await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_lost", prompt_id: "p1", tool_input: { file_path: file, content: IS_BOOLEAN_TEST } }, env);
  writeFileSync(file, IS_BOOLEAN_TEST);

  // Act
  const first = await turnEnds(world, env);
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  const second = await turnEnds(world, env, { prompt: "p2" });

  // Assert
  assert.match(first.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 an earlier write did not finish\)\./);
  assert.equal(second.output, null);
  assert.equal(gateway.requests.length, 0);
});

test("a write the user refused, which left no file, is not counted as a new test file that the plugin did not check", async () => {
  // Arrange: the project is not turned on; one write went through and one test file was refused and never written
  const world = setup({ on: false });
  await agentWrites(world, "src/clamp.ts", CLAMP);
  const tool_input = { file_path: join(world.root, "src/never.test.ts"), content: CLAMP_TEST };
  await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_refused", prompt_id: "p1", tool_input });

  // Act
  const result = await turnEnds(world, {});

  // Assert
  assert.equal(result.output, null);
});

test("a write that failed is recorded as failed, and a refused one that left no file is not named at all", async (t) => {
  // Arrange: an Edit that failed after its start was recorded, and a write that was refused and never repeated
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/clamp.ts", CLAMP);
  await agentWrites(world, "src/clamp.test.ts", CLAMP_TEST);
  const file = join(world.root, "src/clamp.test.ts");
  const edit = { file_path: file, old_string: "clamps above", new_string: "clamps over" };
  const refused = { file_path: join(world.root, "src/never.test.ts"), content: CLAMP_TEST };
  await hook(world, { hook_event_name: "PreToolUse", tool_name: "Edit", tool_use_id: "toolu_failing", prompt_id: "p1", tool_input: edit }, env);
  await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_refused", prompt_id: "p1", tool_input: refused }, env);

  // Act
  const failure = await hook(world, { hook_event_name: "PostToolUseFailure", tool_name: "Edit", tool_use_id: "toolu_failing", prompt_id: "p1", tool_input: edit, error: "the tool failed" }, env);
  const result = await turnEnds(world, env);
  const sessions = join(world.data, "sessions");
  const record = readFileSync(join(sessions, readdirSync(sessions)[0]), "utf8");

  // Assert
  assert.equal(failure.output, null);
  assert.equal(record.includes('"t":"failed","id":"toolu_failing","path":"src/clamp.test.ts"'), true);
  assert.equal(result.output, null);
  assert.equal(gateway.requests.length, 1);
});

test("a test file written after another plugin's Stop hook continued the turn is judged when the turn ends again, and sent back once", async (t) => {
  // Arrange: the first turn end finds nothing to list; another plugin's Stop hook then makes Claude go on, and Claude writes a trivial test
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/clamp.ts", CLAMP);
  await agentWrites(world, "src/clamp.test.ts", CLAMP_TEST);
  const first = await turnEnds(world, env);
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act: the continuation ends (another plugin's doing: this plugin sent nothing back), Claude then writes a second trivial test, and the turn ends once more
  const continued = await turnEnds(world, env, { active: true });
  await agentWrites(world, "src/isBoolean2.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean2.test.ts", IS_BOOLEAN_TEST.replace("./isBoolean", "./isBoolean2"));
  const afterSendBack = await turnEnds(world, env, { active: true });

  // Assert: the file of the continuation is listed at once; the second one waits, because a prompt gets one send-back
  assert.equal(first.output, null);
  assert.equal(continued.output.decision, "block");
  assert.deepEqual(continued.output.reason.split("\n").filter((line) => line.startsWith("- ")), [
    `- src/isBoolean.test.ts (sha256 ${IS_BOOLEAN_TEST_SHA12}): every test checks a one-line type or null check, getter or constant that is evident from reading it (score 0.97)`,
  ]);
  assert.equal(afterSendBack.output.decision, undefined);
  assert.match(afterSendBack.output.systemMessage, /^purge-useless-tests \(PUT-STILL-THERE\): asked for removal but still present in the working tree or in git: src\/isBoolean\.test\.ts\./);
  assert.equal(gateway.requests.length, 2);
});

test("a continuation after this plugin's own send-back only checks that the files are gone, and a continuation after nothing of this plugin's checks the new files", async (t) => {
  // Arrange: two projects with the same trivial test; only the first is sent back before its Stop event carries the continuation flag
  const gateway = await startGateway();
  t.after(gateway.close);
  const afterSendBack = setup();
  const afterOthers = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  for (const world of [afterSendBack, afterOthers]) {
    await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
    await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  }
  await turnEnds(afterSendBack, env);
  rmSync(join(afterSendBack.root, "src/isBoolean.test.ts"));

  // Act
  const removed = await turnEnds(afterSendBack, env, { active: true });
  const judged = await turnEnds(afterOthers, env, { active: true });

  // Assert
  assert.equal(removed.output, null);
  assert.equal(judged.output.decision, "block");
  assert.equal(gateway.requests.length, 2);
});

// Generated by /gstack-ship coverage audit
// Value: protects=a turn end sends and blocks nothing in a prompt already sent back, for a vanished file or for a pair over the budget;
//   fails_when=a continuation or a second turn end blocks again, a deleted file is noted as changed, or a pair over 24,000 characters is sent;
//   why_new=e2e:111 reaches a continuation only after our own send-back, and no test runs the one-send-back guard, a gone file or the combined size check;
//   seam=none;
//   no_claim=how Claude Code sets stop_hook_active (events are hand-built), a code file over 1 MiB, and the real gateway
test("a turn end sends and blocks nothing in a prompt already sent back, for a file that is gone, or for a pair over the size budget", async (t) => {
  // Arrange: a project and a gateway for each guard, each project set up as its case says; the fake gateway scores a test of isBoolean 0.97
  const padding = "// a line of padding that makes the code under test long\n";
  const cases = [
    {
      // The agent writes on in the prompt that was sent back, and this turn end carries no continuation flag
      guard: "a second turn end in a prompt that was already sent back",
      stop: {},
      arrange: async (world, env) => {
        await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
        await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
        await turnEnds(world, env);
        await agentWrites(world, "src/isBoolean2.ts", IS_BOOLEAN);
        await agentWrites(world, "src/isBoolean2.test.ts", IS_BOOLEAN_TEST.replace("./isBoolean", "./isBoolean2"));
      },
      expected: { decision: null, note: null, requests: 1 },
    },
    {
      // Another Stop hook continues the prompt that this plugin sent back, and the agent writes a second trivial test
      guard: "a continuation in a prompt that was already sent back",
      stop: { active: true },
      arrange: async (world, env) => {
        await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
        await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
        await turnEnds(world, env);
        await agentWrites(world, "src/isBoolean2.ts", IS_BOOLEAN);
        await agentWrites(world, "src/isBoolean2.test.ts", IS_BOOLEAN_TEST.replace("./isBoolean", "./isBoolean2"));
      },
      expected: {
        decision: null,
        note: "purge-useless-tests (PUT-STILL-THERE): asked for removal but still present in the working tree or in git: src/isBoolean.test.ts. Nothing more is asked for these files; remove them yourself if you agree.",
        requests: 1,
      },
    },
    {
      guard: "a test file deleted before the turn ends",
      stop: {},
      arrange: async (world) => {
        await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
        await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
        rmSync(join(world.root, "src/isBoolean.test.ts"));
      },
      expected: { decision: null, note: null, requests: 0 },
    },
    {
      guard: "a test and its code over the budget together, though neither is alone",
      stop: {},
      arrange: async (world) => {
        // 23,434 characters of code: under 24,000 alone, and so is the request without the questions it carries
        await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN + padding.repeat(410));
        await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
      },
      expected: { decision: null, note: "purge-useless-tests (PUT-SKIPPED): 1 new test file kept without checking (1 too large to send).", requests: 0 },
    },
    {
      guard: "control: a test and its code just under the budget",
      stop: {},
      arrange: async (world) => {
        // 22,579 characters of code: with the questions the request is still under 24,000
        await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN + padding.repeat(395));
        await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
      },
      expected: { decision: "block", note: null, requests: 1 },
    },
  ];
  const projects = [];
  for (const { guard, stop, arrange, expected } of cases) {
    const gateway = await startGateway();
    t.after(gateway.close);
    const world = setup();
    const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
    await arrange(world, env);
    projects.push({ guard, world, env, gateway, stop, expected });
  }

  // Act: the turn ends in each project (`active` marks a continuation after a Stop hook blocked)
  const observed = [];
  for (const { guard, world, env, gateway, stop } of projects) {
    const { output } = await turnEnds(world, env, stop);
    observed.push({ guard, decision: output?.decision ?? null, note: output?.systemMessage?.replace(/ https:\/\/\S+$/, "") ?? null, requests: gateway.requests.length });
  }

  // Assert
  assert.deepEqual(observed, projects.map(({ guard, expected }) => ({ guard, ...expected })));
});

// Generated by /gstack-ship coverage audit
// Value: protects=a project file saved while the gateway answers is honoured: a new keep glob, a refusal or a broken file keeps the file out of the send-back;
//   fails_when=the last check before the send-back ignores the keep list or the project file state, so a file the user just protected is listed anyway;
//   why_new=e2e:571 turns the project off in flight, and no test saves a keep glob, a refusal or a broken project file while a request is open;
//   seam=none;
//   no_claim=a real editor's timing (the save is made inside the fake gateway's answer), and the code was already sent: only the send-back is held
test("a keep glob, a refusal or a broken project file saved while the gateway is answering keeps the scored file out of the send-back, and says so", async (t) => {
  // Arrange: a project for each saved change; the fake gateway saves the project file in the middle of its answer to the one request
  const changes = [
    ["a keep glob that matches the file", '{"keep": ["src/**"]}'],
    ["a refusal of the plugin", '{"enabled": false}'],
    ["a file that is not valid JSON", "{"],
  ];
  const projects = [];
  for (const [change, text] of changes) {
    const world = setup();
    const gateway = await startGateway({ beforeAnswer: () => writeFileSync(join(world.root, ".purge-useless-tests.json"), text) });
    t.after(gateway.close);
    await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
    await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
    projects.push({ change, world, gateway });
  }

  // Act
  const observed = [];
  for (const { change, world, gateway } of projects) {
    const { output } = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url });
    observed.push({ change, decision: output?.decision ?? null, note: output?.systemMessage?.replace(/ https:\/\/\S+$/, "") ?? null, requests: gateway.requests.length });
  }

  // Assert: the request was made, the score reached the cutoff, and still nothing is listed
  assert.deepEqual(observed, [
    { change: "a keep glob that matches the file", decision: null, note: "purge-useless-tests (PUT-SKIPPED): 1 new test file kept without checking (1 turned off or protected during the check).", requests: 1 },
    { change: "a refusal of the plugin", decision: null, note: "purge-useless-tests (PUT-SKIPPED): 1 new test file kept without checking (1 turned off or protected during the check).", requests: 1 },
    { change: "a file that is not valid JSON", decision: null, note: "purge-useless-tests (PUT-SKIPPED): 1 new test file kept without checking (1 turned off or protected during the check).", requests: 1 },
  ]);
});

// Generated by /gstack-ship coverage audit
// Value: protects=a failed write outside the project, or in an event with no session id or prompt id, adds nothing to the session record, so it stays readable;
//   fails_when=the failure hook records a path of null or a shared id, and the next turn end says PUT-STATE instead of judging the project's files;
//   why_new=e2e:1342 and e2e:1537 guard PreToolUse and PostToolUse only; the three early returns of the failure hook run in no test;
//   seam=none;
//   no_claim=real Claude Code failure events (hand-built, like the other e2e tests), and a failure inside the project that has both ids
test("a write that failed outside the project, or in an event without a session id or a prompt id, leaves the session record as it was", async (t) => {
  // Arrange: a trivial test and its code inside the project, and a directory beside the project that the user never turned the plugin on for
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const outside = `${world.root}-beside`;
  mkdirSync(outside);
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  const sessions = join(world.data, "sessions");
  const before = readFileSync(join(sessions, readdirSync(sessions)[0]), "utf8");
  const failure = { hook_event_name: "PostToolUseFailure", tool_name: "Write", tool_use_id: "toolu_failed", prompt_id: "p1", error: "the tool failed" };
  const insideInput = { file_path: join(world.root, "src/other.test.ts"), content: CLAMP_TEST };

  // Act
  const outsideProject = await hook(world, { ...failure, tool_input: { file_path: join(outside, "notes.test.ts"), content: CLAMP_TEST } }, env);
  const withoutSession = await hook(world, { ...failure, session_id: undefined, tool_input: insideInput }, env);
  const withoutPrompt = await hook(world, { ...failure, prompt_id: undefined, tool_input: insideInput }, env);
  const recordAfterThem = readFileSync(join(sessions, readdirSync(sessions)[0]), "utf8");
  const complete = await turnEnds(world, env);

  // Assert: nothing was recorded, no other record was started, and the turn end still judges the project's own pair
  assert.deepEqual([outsideProject.output, withoutSession.output, withoutPrompt.output], [null, null, null]);
  assert.equal(readdirSync(sessions).length, 1);
  assert.equal(recordAfterThem, before);
  assert.equal(complete.output.decision, "block");
  assert.equal(complete.output.systemMessage, undefined);
  assert.equal(gateway.requests.length, 1);
});

// Generated by /gstack-ship coverage audit
// Value: protects=a trivial test file is kept, and the user told, when too many files were written to read them all for a user of its helpers;
//   fails_when=an unchecked answer of the search for users lists the file, so a file that another one may use is deleted; or the note names another reason;
//   why_new=detect:315 gives the unchecked answer alone, and e2e:1640 and e2e:1665 reach the used answer only; the unchecked note runs in no e2e test;
//   seam=none;
//   no_claim=the 200-file limit (nine files of about 1 MB reach the 8 MiB limit first), and real helpers used by the files read
test("a trivial test file is kept, and the user is told, when more source files were written than can be read to find a user of it", async (t) => {
  // Arrange: two projects with a trivial test and its code; in one, nine source files of about 1 MB were also written (more than the 8 MiB that are read), in the other, two
  const gateway = await startGateway();
  t.after(gateway.close);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const filler = `// ${"x".repeat(60)}\n`.repeat(15625);
  const projects = [];
  for (const [name, fillers] of [["many files", 9], ["few files", 2]]) {
    const world = setup();
    await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
    await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
    for (let index = 1; index <= fillers; index += 1) await agentWrites(world, `src/filler${index}.ts`, filler);
    projects.push({ name, world });
  }

  // Act
  const observed = [];
  for (const { name, world } of projects) {
    const { output } = await turnEnds(world, env);
    observed.push({ name, decision: output?.decision ?? null, note: output?.systemMessage?.replace(/ https:\/\/\S+$/, "") ?? null });
  }

  // Assert: the one that could not be checked for a user stays, and is not sent; the other is scored 0.97 and sent back
  assert.equal(gateway.requests.length, 1);
  assert.deepEqual(observed, [
    { name: "many files", decision: null, note: "purge-useless-tests (PUT-SKIPPED): 1 new test file kept without checking (1 could not check whether another file uses it)." },
    { name: "few files", decision: "block", note: null },
  ]);
});

// Value: protects=the typed status command is answered by the hook with the project Claude Code names, so the project folder's name is never put into a shell command line;
//   fails_when=the status command is run through a Bash line again, and a folder named with a dollar sign, a quote or a substitution changes what runs or which project is inspected;
//   why_new=the review of the branch showed that Claude Code writes the folder name into the command text before the shell parses it;
//   seam=none;
//   no_claim=how Claude Code shows a stopReason (the live check of the on command is the evidence for that)
test("the typed status command is answered by the hook with the project's own directory, even when its folder name has a dollar sign, a quote or a substitution", () => {
  // Arrange
  const world = setup({ rootPrefix: 'put-$HOME-"q"-$(echo hi)-' });

  // Act
  const result = userTypes(world, "purge-useless-tests:status");

  // Assert
  assert.equal(result.code, 0);
  assert.equal(result.output.continue, false);
  assert.match(result.output.stopReason, /^purge-useless-tests status\nproject: /);
  assert.equal(result.output.stopReason.split("\n")[1], `project: ${world.root}`);
});

// Value: protects=the consent guard still refuses a shell call that types the on command when the plugin cannot find its data directory, and a harmless call is let through without a notice;
//   fails_when=the guard is asked only after the data directory is looked for, so a plugin that cannot find it fails open with a notice;
//   why_new=hooks.test.mjs and the guard rows run with a data directory; this is the order of the two steps;
//   seam=none;
//   no_claim=a data directory that exists but cannot be read
/** The plugin's own directory, which Claude Code names in `CLAUDE_PLUGIN_ROOT`. */
const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The command of the first PreToolUse entry of `hooks.json` (the guard of shell calls), as Claude Code hands it to a shell. */
const GUARD_COMMAND = JSON.parse(readFileSync(join(PLUGIN_ROOT, "hooks", "hooks.json"), "utf8")).hooks.PreToolUse[0].hooks[0].command;

/**
 * Runs the guard entry of `hooks.json` through a shell, as Claude Code does, and returns what it ended with.
 * `path` is the PATH the shell sees, `input` replaces the event on stdin, and `env` adds to the environment.
 */
function runGuardEntry(world, event, { path = pathWith({ node: process.execPath }), env = {}, input = null, timeout = undefined } = {}) {
  const stdin = input ?? JSON.stringify({ session_id: "s1", cwd: world.root, ...event });
  const result = spawnSync("/bin/sh", ["-c", GUARD_COMMAND], {
    env: { PATH: path, HOME: world.data, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, CLAUDE_PLUGIN_DATA: world.data, CLAUDE_PROJECT_DIR: world.root, ...env },
    cwd: world.root,
    input: stdin,
    encoding: "utf8",
    timeout,
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

/**
 * Makes a directory that holds `sh` and the given programs (name to the file it stands for) and nothing else,
 * to be used as the whole PATH: the entry needs `sh`, and a machine that has no `node` may still have one
 * in `/usr/bin`, so the real PATH cannot stand for it.
 */
function pathWith(programs = {}) {
  const directory = mkdtempSync(join(tmpdir(), "put-bin-"));
  symlinkSync("/bin/sh", join(directory, "sh"));
  for (const [name, target] of Object.entries(programs)) symlinkSync(target, join(directory, name));
  return directory;
}

/** A directory for the PATH that holds `sh` and a `node` that is a shell script with the given body. */
function pathWithNodeScript(body) {
  const directory = pathWith();
  writeFileSync(join(directory, "node"), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return directory;
}

const FORGING_CALL = { hook_event_name: "PreToolUse", tool_name: "Bash", prompt_id: "p1", tool_input: { command: 'claude -p "/purge-useless-tests:on"' } };
const HARMLESS_CALL = { hook_event_name: "PreToolUse", tool_name: "Bash", prompt_id: "p1", tool_input: { command: "ls" } };

// Value: protects=on a machine without node on the PATH the guard entry lets the call through without a word, and with node it still refuses the forged command;
//   fails_when=the entry runs node without looking for it (every call is then refused on a machine without node) or looks for it and also lets through when it is there;
//   why_new=issue 43: onFailure block refuses a call whose hook cannot start, so the entry itself has to allow when node is missing (the plugin cannot run without it);
//   seam=none;
//   no_claim=a node that is there and broken: that one fails, and the call is refused (next test)
test("the guard entry lets a call through when node is not on the PATH, and refuses a forged on command when it is", () => {
  // Arrange: a PATH that holds sh and no node, and one that holds both
  const world = setup();
  const nothing = pathWith();

  // Act
  const withoutNode = runGuardEntry(world, FORGING_CALL, { path: nothing });
  const withNode = runGuardEntry(world, FORGING_CALL);
  const harmless = runGuardEntry(world, HARMLESS_CALL);

  // Assert
  assert.deepEqual(withoutNode, { code: 0, stdout: "", stderr: "" });
  assert.equal(withNode.code, 0);
  assert.equal(JSON.parse(withNode.stdout).hookSpecificOutput.permissionDecision, "deny");
  assert.deepEqual(harmless, { code: 0, stdout: "", stderr: "" });
});

test("a node that is there but fails to start makes the guard entry fail with its own exit code, which Claude Code refuses the call for", () => {
  // Arrange: a node that exits with 1, as a broken shim does
  const world = setup();

  // Act
  const result = runGuardEntry(world, HARMLESS_CALL, { path: pathWithNodeScript("exit 1") });

  // Assert: neither 0 (allow) nor 2 (the guard's own refusal)
  assert.equal(result.code, 1);
});

// Value: protects=a guard that hangs is ended by Claude Code's own limit (the entry holds the process, nothing in the entry ends it early or lets the call through), and output that fails the hook schema reaches Claude Code untouched, so that onFailure block can refuse it;
//   fails_when=the entry runs node in the background or with its own fallback that exits 0, or rewrites what node printed;
//   why_new=issue 43: a timeout and invalid output are the two failures that only Claude Code decides, measured on 2.1.295 and 2.1.335 (see the README);
//   seam=none;
//   no_claim=what Claude Code does with them
test("a guard that hangs stays running until Claude Code ends it, and output that is not the hook schema is passed on as it was printed", () => {
  // Arrange: a node that never ends, and one that prints a decision no schema knows
  const world = setup();
  const hanging = pathWithNodeScript("exec /bin/sleep 30");
  const invalid = pathWithNodeScript(`printf '%s\\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"maybe"}}'`);

  // Act
  const hung = runGuardEntry(world, HARMLESS_CALL, { path: hanging, timeout: 1500 });
  const printed = runGuardEntry(world, HARMLESS_CALL, { path: invalid });

  // Assert
  // A run that Claude Code ends at its limit has no exit code of its own
  assert.equal(hung.code, null);
  assert.deepEqual(printed, { code: 0, stdout: '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"maybe"}}\n', stderr: "" });
});

// Value: protects=a guard that crashes refuses the call with exit code 2 and one reason on stderr, and prints nothing on stdout, so Claude Code never reads half an answer;
//   fails_when=the guard turns a crash into a systemMessage with exit code 0 again (the call goes ahead), or prints the reason on stdout;
//   why_new=issue 43: cli.mjs turned every thrown error into a systemMessage with exit 0;
//   seam=none;
//   no_claim=a crash before node can run the script (a syntax error of the script, a node too old): node ends with 1, and onFailure block refuses the call
test("a guard that crashes while judging a file write refuses it with exit code 2 and one line on stderr, and prints nothing on stdout", () => {
  // Arrange: a file write in a hook that is given no data directory, where the records would be looked for
  const world = setup();
  const write = { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_1", prompt_id: "p1", tool_input: { file_path: join(world.root, "src/a.ts"), content: "x" } };

  // Act
  const result = runGuardEntry(world, write, { env: { CLAUDE_PLUGIN_DATA: "" } });

  // Assert
  assert.equal(result.code, 2);
  assert.equal(result.stdout, "");
  assert.match(
    result.stderr,
    /^purge-useless-tests \(PUT-GUARD-FAILED\): this call was refused, because the guard that keeps the on and off commands the user's own failed while checking the call \(NO_DATA_DIRECTORY, lib\/state\.mjs:\d+:\d+\) and a call it cannot check is not let through\. Nothing was changed\. /,
  );
  assert.equal(result.stderr.trim().split("\n").length, 1);
});

test("a guard entry that cannot read its event, or is given another event, refuses the call instead of letting it go", () => {
  // Arrange
  const world = setup();

  // Act
  const unreadable = runGuardEntry(world, {}, { input: "this is not JSON" });
  const empty = runGuardEntry(world, {}, { input: "" });
  const anotherEvent = runGuardEntry(world, { hook_event_name: "Stop", prompt_id: "p1", stop_hook_active: false });
  const noEvent = runGuardEntry(world, {}, { input: "null" });

  // Assert
  assert.deepEqual([unreadable.code, empty.code, anotherEvent.code, noEvent.code], [2, 2, 2, 2]);
  assert.deepEqual([unreadable.stdout, empty.stdout, anotherEvent.stdout, noEvent.stdout], ["", "", "", ""]);
  assert.match(unreadable.stderr, /^purge-useless-tests \(PUT-GUARD-FAILED\): this call was refused, because the guard .* failed while checking the call \(SyntaxError, bin\/cli\.mjs:\d+:\d+\)/);
  assert.equal(unreadable.stderr.includes("this is not JSON"), false);
  assert.match(anotherEvent.stderr, /\(TypeError, bin\/cli\.mjs:\d+:\d+\)/);
});

test("a failure while recording a write is not a refusal: the write goes ahead and the user is told by one line", () => {
  // Arrange: the folder of session records cannot be made, because a file stands in its place
  const world = setup();
  writeFileSync(join(world.data, "sessions"), "not a folder");
  const write = { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_1", prompt_id: "p1", tool_input: { file_path: join(world.root, "src/a.test.ts"), content: IS_BOOLEAN_TEST } };

  // Act
  const result = runGuardEntry(world, write);

  // Assert
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.match(JSON.parse(result.stdout).systemMessage, /^purge-useless-tests \(PUT-INTERNAL\): the plugin failed while recording a file write \((EEXIST|ENOTDIR), lib\/state\.mjs:\d+:\d+\)\./);
});

test("the guard entry answers a call it can judge with one JSON line or with nothing, and a file write into the records is refused through it too", () => {
  // Arrange
  const world = setup();
  const records = { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_1", prompt_id: "p1", tool_input: { file_path: join(world.data, "consent", "x.json"), content: "{}" } };
  const ordinary = { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_2", prompt_id: "p1", tool_input: { file_path: join(world.root, "src/a.ts"), content: "x" } };

  // Act
  const refused = runGuardEntry(world, records);
  const allowed = runGuardEntry(world, ordinary);

  // Assert
  assert.equal(refused.code, 0);
  assert.equal(JSON.parse(refused.stdout).hookSpecificOutput.permissionDecision, "deny");
  assert.equal(refused.stdout.trim().split("\n").length, 1);
  assert.deepEqual(allowed, { code: 0, stdout: "", stderr: "" });
});

test("a hook that cannot find its data directory still refuses a shell call that types the on command, and says nothing about a harmless one", async () => {
  // Arrange
  const world = setup();
  const noData = { CLAUDE_PLUGIN_DATA: "" };
  const forging = { hook_event_name: "PreToolUse", tool_name: "Bash", prompt_id: "p1", tool_input: { command: 'claude -p "/purge-useless-tests:on"' } };
  const harmless = { hook_event_name: "PreToolUse", tool_name: "Bash", prompt_id: "p1", tool_input: { command: "ls" } };

  // Act
  const refused = await hook(world, forging, noData);
  const let_through = await hook(world, harmless, noData);

  // Assert
  assert.equal(refused.output.hookSpecificOutput.permissionDecision, "deny");
  assert.equal(let_through.output, null);
});

// Value: protects=a Go test file with TestMain or init, which sets up every test of its package, is kept and not sent;
//   fails_when=TestMain is dropped with the other test entries, no name of the file is searched for, and the file is deleted with the setup of the whole package;
//   why_new=the review of the branch found TestMain filtered out of the names that other files are searched for;
//   seam=none;
//   no_claim=the setup of other languages (conftest.py, a base class), which has no marker this check can read
test("a Go test file with TestMain or init is kept and never sent, because every test of its package depends on it", async (t) => {
  // Arrange: two packages with a trivial test; in one the file holds TestMain, in the other init
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const subject = (name) => `package ${name}\n\nfunc isBoolean(value any) bool {\n\t_, ok := value.(bool)\n\treturn ok\n}\n`;
  const trivial = (name, setupCode) => `package ${name}\n\nimport (\n\t"os"\n\t"testing"\n)\n\n${setupCode}\n\nfunc TestIsBoolean(t *testing.T) {\n\tif !isBoolean(true) {\n\t\tt.Fatal("true is a boolean")\n\t}\n\t_ = os.Args\n}\n`;
  for (const [name, setupCode] of [["withmain", "func TestMain(m *testing.M) { os.Exit(m.Run()) }"], ["withinit", "func init() { os.Setenv(\"MODE\", \"test\") }"]]) {
    await agentWrites(world, `${name}/isBoolean.go`, subject(name));
    await agentWrites(world, `${name}/isBoolean_test.go`, trivial(name, setupCode));
  }

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output.decision, undefined);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 2 new test files kept without checking \(2 it holds the setup of every test in its package\)\./);
  assert.equal(gateway.requests.length, 0);
});

// Value: protects=a trivial test file is kept when a file that may use it is too large to be read, and not only when too many files were written;
//   fails_when=a consumer over the size limit is skipped as if it did not exist, the search ends with no user, and the file is listed for deletion;
//   why_new=the search treated a file over the limit and a file that could not be read as no user;
//   seam=none;
//   no_claim=a consumer that is read and does not use the file
test("a trivial test file is kept, and not sent, when a source file written in the same session is too large to be read for a user of it", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  await agentWrites(world, "src/huge.ts", `// ${"x".repeat(60)}\n`.repeat(20000));

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output.decision, undefined);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 could not check whether another file uses it\)\./);
  assert.equal(gateway.requests.length, 0);
});

// Value: protects=a project that is not turned on is not told about a file whose write never reported back, which would never be examined;
//   fails_when=the count in the not-turned-on notice includes files that are only named for an unfinished write;
//   why_new=the notices counted every file that waits for a check, including those that are never examined;
//   seam=none;
//   no_claim=the notice for files that would be examined (the first test of this file)
test("a project that is not turned on says nothing about a file whose write never reported back", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ on: false });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const file = join(world.root, "src/isBoolean.test.ts");
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_lost", prompt_id: "p1", tool_input: { file_path: file, content: IS_BOOLEAN_TEST } }, env);
  writeFileSync(file, IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output, null);
  assert.equal(gateway.requests.length, 0);
});

// Value: protects=a keep pattern of the project also keeps a file whose write never reported back out of the list of unfinished writes;
//   fails_when=the keep patterns are not applied to unfinished files, and a protected file is named in a notice;
//   why_new=the named case is tested; the keep glob in the filter of unfinished files is not;
//   seam=none;
//   no_claim=a keep pattern written after the turn end
test("a file whose write never reported back is not named when the project's file keeps it", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup({ projectFile: JSON.stringify({ keep: ["src/*.test.ts"] }) });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  const file = join(world.root, "src/isBoolean.test.ts");
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_lost", prompt_id: "p1", tool_input: { file_path: file, content: IS_BOOLEAN_TEST } }, env);
  writeFileSync(file, IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(result.output, null);
  assert.equal(gateway.requests.length, 0);
});

// Value: protects=a file is not sent when git, which answered before the requests began, cannot answer just before its own request;
//   fails_when=the second ask treats a git that fails as no ignore rules, and a file the author keeps to this machine is sent;
//   why_new=the neighbouring tests make git fail for the first ask, or change the rules for the second; none makes the second ask fail;
//   seam=none;
//   no_claim=a git that is only slow (the time budget has no test: it would have to wait ten seconds)
test("a file is kept, not sent, when git answered before the requests began and cannot answer just before its own request", async (t) => {
  // Arrange: nine trivial test files, eight requests at once; while the first is answered, the repository's configuration is damaged
  const world = setup();
  spawnSync("git", ["init", "-q"], { cwd: world.root });
  let isDamaged = false;
  const gateway = await startGateway({
    beforeAnswer: () => {
      if (isDamaged) return;
      isDamaged = true;
      writeFileSync(join(world.root, ".git/config"), "[core\n garbage");
    },
  });
  t.after(gateway.close);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  for (let index = 1; index <= 9; index += 1) {
    await agentWrites(world, `src/m${index}/isBoolean.ts`, IS_BOOLEAN);
    await agentWrites(world, `src/m${index}/isBoolean.test.ts`, IS_BOOLEAN_TEST);
  }

  // Act
  const result = await turnEnds(world, env);

  // Assert: the ninth is never sent, and the eight that were sent are listed
  assert.equal(gateway.requests.length, 8);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 git could not say whether it is ignored\)\./);
});

// Value: protects=the status text shows what a snapshot file holds as plain text, and a snapshot that is not JSON does not make the command fail;
//   fails_when=a control character of a planted snapshot reaches the user's terminal, or one bad file makes the status command throw;
//   why_new=the status tests write the snapshot through the hook, never by hand;
//   seam=none;
//   no_claim=a snapshot with a believable but false text
test("the status text shows a planted snapshot without control characters, and a snapshot that is not JSON is no snapshot", () => {
  // Arrange
  const planted = setup();
  const broken = setup();
  for (const [world, text] of [[planted, JSON.stringify({ sessionId: "\u001b[31mred", model: "m\u0007", mode: "send-back", outcome: "line one\nline two", gateway: "production", cutoff: 0.9 })], [broken, "this is not json"]]) {
    mkdirSync(join(world.data, "status"), { recursive: true });
    writeFileSync(join(world.data, "status", `${projectHash(world.root)}-s1.json`), text);
  }

  // Act
  const shown = userTypes(planted, "purge-useless-tests:status");
  const unreadable = userTypes(broken, "purge-useless-tests:status");

  // Assert
  assert.equal(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/.test(shown.output.stopReason), false);
  assert.match(shown.output.stopReason, /session \?\[31mred\)/);
  assert.match(shown.output.stopReason, /last outcome: line one\?line two/);
  assert.match(unreadable.output.stopReason, /hooks: no turn has ended in this project/);
});

// Value: protects=a request is not sent when the user turns the plugin off, or protects the file, while git is being asked just before it;
//   fails_when=the consent and the keep patterns are read before the question to git only, and a request starts after the user's word changed;
//   why_new=the existing tests change the user's word while a request is being answered, or before git is asked, never in between;
//   seam=none;
//   no_claim=how long git takes in a real project (a stand-in git waits for the change)
test("a file the user protects while git is being asked just before its request is not sent", async (t) => {
  // Arrange: a git that answers at once the first time and waits the second time, while the user's file is written
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  spawnSync("git", ["init", "-q"], { cwd: world.root });
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  const bin = mkdtempSync(join(tmpdir(), "put-slow-git-"));
  const counter = join(bin, "count");
  const signal = join(bin, "asked-again");
  const script = [
    "#!/bin/sh",
    `n=$(cat '${counter}' 2>/dev/null || echo 0)`,
    `echo $((n+1)) > '${counter}'`,
    `if [ "$n" -ge 1 ]; then touch '${signal}'; sleep 1; fi`,
    `exec '${real}' "$@"`,
    "",
  ].join("\n");
  writeFileSync(join(bin, "git"), script, { mode: 0o755 });

  // Act
  const turnEnd = turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, PATH: `${bin}:${process.env.PATH}` });
  await until(() => existsSync(signal));
  writeFileSync(join(world.root, ".purge-useless-tests.json"), JSON.stringify({ keep: ["src/*.test.ts"] }));
  const result = await turnEnd;

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 1 new test file kept without checking \(1 turned off or protected during the check\)\./);
});
