import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { keyFingerprint } from "../lib/config.mjs";
import { turnOn } from "../lib/consent.mjs";
import { onPostToolUse, onPreToolUse, onStop } from "../lib/hooks.mjs";

test("on a Node.js that cannot make the requests, the hooks still record and guard, and the user is told once per session", async () => {
  // Arrange: a project that is on, with one new test file, seen by a runtime without the request deadline
  const root = realpathSync(mkdtempSync(join(tmpdir(), "put-project-")));
  const data = mkdtempSync(join(tmpdir(), "put-data-"));
  const env = { CLAUDE_PLUGIN_DATA: data, CLAUDE_PROJECT_DIR: root, AI_GATEWAY_API_KEY: "unused-key" };
  turnOn(data, root, { fingerprint: keyFingerprint("unused-key"), source: "environment" });
  mkdirSync(join(root, "src"));
  const content = "import { isBoolean } from './isBoolean';\ntest('true is a boolean', () => {});\n";
  const write = { session_id: "s1", cwd: root, tool_name: "Write", tool_use_id: "t1", prompt_id: "p1", tool_input: { file_path: join(root, "src/isBoolean.test.ts"), content } };
  onPreToolUse({ ...write, hook_event_name: "PreToolUse" }, env, false);
  writeFileSync(join(root, "src/isBoolean.test.ts"), content);
  onPostToolUse({ ...write, hook_event_name: "PostToolUse", tool_response: { type: "create", userModified: false } }, env, false);
  const stop = { session_id: "s1", cwd: root, hook_event_name: "Stop", prompt_id: "p1", stop_hook_active: false };

  // Act
  const guarded = onPreToolUse({ session_id: "s1", cwd: root, tool_name: "Bash", tool_input: { command: 'claude -p "/purge-useless-tests:on"' } }, env, false);
  const first = await onStop(stop, env, false);
  const second = await onStop(stop, env, false);

  // Assert
  assert.equal(guarded.hookSpecificOutput.permissionDecision, "deny");
  assert.match(first.systemMessage, /^purge-useless-tests \(PUT-NODE\): Node\.js 20\.3 or later is needed to check files, found /);
  assert.equal(second, null);
});
