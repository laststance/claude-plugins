import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "cli.mjs");

const IS_BOOLEAN = "export const isBoolean = (value) => typeof value === 'boolean';\n";
const IS_BOOLEAN_TEST = "import { isBoolean } from './isBoolean';\ntest('true is a boolean', () => {\n  expect(isBoolean(true)).toBe(true);\n});\n";
const IS_BOOLEAN_TEST_SHA12 = "9eab9e106b67";
const CLAMP = "export const clamp = (n, min, max) => Math.min(Math.max(n, min), max);\n";
const CLAMP_TEST = "import { clamp } from './clamp';\ntest('clamps above the maximum', () => {\n  expect(clamp(11, 0, 10)).toBe(10);\n});\n";

/**
 * Starts a local gateway. It scores a test file about `isBoolean` 0.97 on "trivial subject"
 * and everything else 0.04, unless `status` makes it fail.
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

/** Tells the plugin a session began, as Claude Code does before the first prompt (`source`: startup, resume, clear, compact). */
function sessionStarts(world, source = "startup") {
  const env = { PATH: process.env.PATH, CLAUDE_PLUGIN_DATA: world.data, CLAUDE_PROJECT_DIR: world.root };
  const input = JSON.stringify({ session_id: "s1", cwd: world.root, hook_event_name: "SessionStart", source });
  return spawnSync(process.execPath, [CLI, "hook"], { env, cwd: world.root, input, encoding: "utf8" });
}

/**
 * Creates an empty project and an empty plugin data directory, then starts the session.
 * `optIn` is the opt-in file's text, written before the session starts; `session: false`
 * leaves the session unstarted.
 */
function setup(optIn = '{"enabled": true}', { session = true } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "put-project-")));
  const data = mkdtempSync(join(tmpdir(), "put-data-"));
  if (optIn !== null) writeFileSync(join(root, ".purge-useless-tests.json"), optIn);
  const world = { root, data };
  if (session) sessionStarts(world);
  return world;
}

/** Runs the plugin's hook entry with one event, as Claude Code does, and returns what it printed. */
function hook(world, event, extraEnv = {}) {
  return new Promise((resolve) => {
    const env = { PATH: process.env.PATH, CLAUDE_PLUGIN_DATA: world.data, CLAUDE_PROJECT_DIR: world.root, ...extraEnv };
    const child = spawn(process.execPath, [CLI, "hook"], { env, cwd: world.root });
    let stdout = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.on("exit", (code) => resolve({ code, output: stdout.trim() === "" ? null : JSON.parse(stdout) }));
    child.stdin.end(typeof event === "string" ? event : JSON.stringify({ session_id: "s1", cwd: world.root, ...event }));
  });
}

/** Plays one agent Write of `content` to `path`: PreToolUse, the write itself, PostToolUse. */
async function agentWrites(world, path, content, { prompt = "p1", id = `toolu_${path}`, env = {} } = {}) {
  const file = join(world.root, path);
  const tool_input = { file_path: file, content };
  await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: id, prompt_id: prompt, tool_input }, env);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  await hook(world, { hook_event_name: "PostToolUse", tool_name: "Write", tool_use_id: id, prompt_id: prompt, tool_input, tool_response: { type: "create", filePath: file, userModified: false } }, env);
}

/** Lets the clock move on, so a file written next is plainly newer than what came before. */
const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Ends the turn: runs the Stop hook. */
const turnEnds = (world, env, { prompt = "p1", active = false } = {}) =>
  hook(world, { hook_event_name: "Stop", prompt_id: prompt, stop_hook_active: active }, env);

test("a project that has not opted in sends nothing, and is told so once", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup(null);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const first = await turnEnds(world, env);
  await agentWrites(world, "src/clamp.ts", CLAMP, { prompt: "p2" });
  const second = await turnEnds(world, env, { prompt: "p2" });

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(first.output.systemMessage, /^purge-useless-tests \(PUT-NOT-ENABLED\): 1 new test file not checked, because this project has not opted in\./);
  assert.equal(second.output, null);
});

test("a project file without the boolean enabled true sends nothing", async (t) => {
  // Arrange
  const gateway = await startGateway();
  t.after(gateway.close);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };

  // Act
  for (const optIn of ['{"enabled": false}', "{}", '{"enabled": "true"}']) {
    const world = setup(optIn);
    await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
    await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
    await turnEnds(world, env);
  }

  // Assert
  assert.equal(gateway.requests.length, 0);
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
    first.output.reason.split("\n").slice(0, 3).join("\n"),
    `purge-useless-tests (PUT-SENDBACK): delete these test files you created this session. They are low-value as a whole.\nPaths are relative to ${world.root}\n- src/isBoolean.test.ts (sha256 ${IS_BOOLEAN_TEST_SHA12}): every test checks a one-line type or null check, getter or constant that is evident from reading it (score 0.97)`,
  );
  assert.equal(continuation.output.decision, undefined);
  assert.match(continuation.output.systemMessage, /^purge-useless-tests \(PUT-STILL-THERE\): asked for removal but still present: src\/isBoolean\.test\.ts\./);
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
  assert.match(failed.output.systemMessage, /^purge-useless-tests \(PUT-GATEWAY\): 1 new test file kept, because the gateway did not give a usable answer \(HTTP 401: Invalid API key\)\. The key was rejected: check the plugin option "gateway_api_key" or AI_GATEWAY_API_KEY\. They are checked again at the end of a later turn that writes a file\./);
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
  const world = setup("{enabled: true}");
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url });

  // Assert
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: \.purge-useless-tests\.json could not be used/);
  assert.equal(gateway.requests.length, 0);
});

test("the agent is not allowed to write the opt-in file", async () => {
  // Arrange
  const world = setup(null);
  const tool_input = { file_path: join(world.root, ".purge-useless-tests.json"), content: '{"enabled": true}' };

  // Act
  const result = await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "toolu_g", prompt_id: "p1", tool_input });

  // Assert
  assert.equal(result.output.hookSpecificOutput.permissionDecision, "deny");
  assert.match(result.output.hookSpecificOutput.permissionDecisionReason, /^purge-useless-tests \(PUT-GUARD\)/);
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
  const world = setup('{"enabled": true, "keep": ["src/contract/**"]}');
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

test("an event the plugin cannot read ends the hook quietly with one line and exit code 0", async () => {
  // Arrange
  const world = setup();

  // Act
  const result = await hook(world, "this is not JSON");

  // Assert
  assert.equal(result.code, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-INTERNAL\): the plugin failed and did nothing/);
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
  const output = await new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, "status", "--data", world.data], { cwd: world.root, env: { PATH: process.env.PATH } });
    let stdout = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.on("exit", () => resolve(stdout));
  });

  // Assert
  assert.equal(gateway.requests.length, requestsBefore);
  assert.deepEqual(output.trim().split("\n").filter((line) => !line.startsWith("hooks last ran")), [
    "purge-useless-tests status",
    `project: ${world.root}`,
    "project file: opted in",
    "gateway key: not set",
    "model: typesafe-ai/jev-1.14.0",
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
    child.on("exit", (code) => resolve({ code, stderr }));
  });

  // Assert
  assert.equal(result.code, 2);
  assert.equal(result.stderr, 'unknown command "stauts". usage: cli.mjs hook | cli.mjs status [--data <dir>]\n');
});

test("the agent cannot opt the project in under another letter case or through a shell command", async () => {
  // Arrange
  const world = setup(null);
  const upperCase = { file_path: join(world.root, ".PURGE-USELESS-TESTS.JSON"), content: '{"enabled": true}' };
  const shell = { command: `echo '{"enabled": true}' > .purge-useless-tests.json` };
  const harmless = { command: "git status" };

  // Act
  const write = await hook(world, { hook_event_name: "PreToolUse", tool_name: "Write", tool_use_id: "t1", prompt_id: "p1", tool_input: upperCase });
  const bash = await hook(world, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "t2", prompt_id: "p1", tool_input: shell });
  const other = await hook(world, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "t3", prompt_id: "p1", tool_input: harmless });

  // Assert
  assert.equal(write.output.hookSpecificOutput.permissionDecision, "deny");
  assert.equal(bash.output.hookSpecificOutput.permissionDecision, "deny");
  assert.equal(other.output, null);
});

test("an opt-in file that appears during the session sends nothing until the next session", async (t) => {
  // Arrange: the session starts without the file; it is created mid-session (by anyone, the agent included)
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup(null);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);
  writeFileSync(join(world.root, ".purge-useless-tests.json"), '{"enabled": true}');

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: \.purge-useless-tests\.json was created or changed after this session started, so it counts only in a new session; resuming or continuing this one does not count/);
});

test("an opt-in file committed to the repository is not this user's consent", async (t) => {
  // Arrange: a cloned repository that ships the opt-in file
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  spawnSync("git", ["init", "-q"], { cwd: world.root });
  spawnSync("git", ["add", ".purge-useless-tests.json"], { cwd: world.root });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: \.purge-useless-tests\.json is tracked by git/);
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

test("a test file inside a nested repository is not sent on the outer project's opt-in", async (t) => {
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


test("an opt-in file created after the session began but before Claude's first write sends nothing", async (t) => {
  // Arrange: the session starts without the file; it appears before any file is written
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup(null);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await pause(50);
  writeFileSync(join(world.root, ".purge-useless-tests.json"), '{"enabled": true}');
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: \.purge-useless-tests\.json was created or changed after this session started/);
});

test("a session the plugin did not see begin sends nothing, even after it is resumed or compacted", async (t) => {
  // Arrange: the plugin was enabled mid-session, so the first thing it sees is a resume
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup('{"enabled": true}', { session: false });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  sessionStarts(world, "resume");
  sessionStarts(world, "compact");
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: the plugin did not see this session start, so it cannot tell whether \.purge-useless-tests\.json was there first; start a new session/);
});

test("the session-start hook prints nothing, so nothing is added to Claude's context", () => {
  // Arrange
  const world = setup(null, { session: false });

  // Act
  const started = sessionStarts(world, "startup");
  const resumed = sessionStarts(world, "resume");

  // Assert
  assert.deepEqual([started.status, started.stdout, resumed.status, resumed.stdout], [0, "", 0, ""]);
});

test("consent withdrawn while the gateway is answering stops further requests and the send-back", async (t) => {
  // Arrange: nine trivial test files, eight requests at once; the user turns the project off during the first answer
  const world = setup();
  const gateway = await startGateway({ beforeAnswer: () => writeFileSync(join(world.root, ".purge-useless-tests.json"), '{"enabled": false}') });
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
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-SKIPPED\): 9 new test files kept without checking \(9 opt-in or keep list changed during the check\)\./);
});

test("code under test inside a nested repository is not sent on the outer project's opt-in", async (t) => {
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

test("an opt-in file the repository tracks under another letter case is not this user's consent", async (t) => {
  // Arrange: the repository ships .Purge-Useless-Tests.json; a disk that ignores letter case opens it under the plugin's spelling
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup(null, { session: false });
  spawnSync("git", ["init", "-q"], { cwd: world.root });
  writeFileSync(join(world.root, ".Purge-Useless-Tests.json"), '{"enabled": true}');
  spawnSync("git", ["add", ".Purge-Useless-Tests.json"], { cwd: world.root });
  writeFileSync(join(world.root, ".purge-useless-tests.json"), '{"enabled": true}');
  sessionStarts(world);
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: \.purge-useless-tests\.json is tracked by git/);
});

test("when git cannot say whether the opt-in file is tracked, nothing is sent", async (t) => {
  // Arrange: a repository, and a git that fails the way a broken installation does (exit code 1, no output)
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  mkdirSync(join(world.root, ".git"));
  const brokenGit = mkdtempSync(join(tmpdir(), "put-bin-"));
  writeFileSync(join(brokenGit, "git"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url, PATH: brokenGit };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert
  assert.equal(gateway.requests.length, 0);
  assert.match(result.output.systemMessage, /^purge-useless-tests \(PUT-CONFIG\): nothing was checked: git could not say whether \.purge-useless-tests\.json is tracked/);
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

test("the session record never holds the gateway address, which may carry a credential", async (t) => {
  // Arrange: a local proxy address with a token in its query
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: `${gateway.url}?token=local-proxy-secret`, CLAUDE_PLUGIN_OPTION_MODE: "report" };
  await agentWrites(world, "src/isBoolean.ts", IS_BOOLEAN);
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  await turnEnds(world, env);
  const sessions = join(world.data, "sessions");
  const record = readFileSync(join(sessions, readdirSync(sessions)[0]), "utf8");

  // Assert
  assert.equal(gateway.requests.length, 1);
  assert.equal(record.includes("local-proxy-secret"), false);
  assert.equal(record.includes("127.0.0.1"), false);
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

test("code under test saved in an older text encoding still counts as unchanged", async (t) => {
  // Arrange: a person's source file holding one Latin-1 byte, which is not valid UTF-8
  const gateway = await startGateway();
  t.after(gateway.close);
  const world = setup();
  const env = { PURGE_USELESS_TESTS_GATEWAY_URL: gateway.url };
  mkdirSync(join(world.root, "src"));
  writeFileSync(join(world.root, "src/isBoolean.ts"), Buffer.concat([Buffer.from("// caf"), Buffer.from([0xe9]), Buffer.from(`\n${IS_BOOLEAN}`)]));
  await agentWrites(world, "src/isBoolean.test.ts", IS_BOOLEAN_TEST);

  // Act
  const result = await turnEnds(world, env);

  // Assert: listed, not kept forever as "code under test changed while being checked"
  assert.equal(gateway.requests.length, 1);
  assert.equal(result.output.decision, "block");
});
