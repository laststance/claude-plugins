import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { OUTSIDE_SESSION, readOptions, readProjectFile, resolveGateway } from "../lib/config.mjs";

/** Creates a project root holding the given opt-in file text. */
function projectWith(text) {
  const root = mkdtempSync(join(tmpdir(), "put-config-"));
  if (text !== null) writeFileSync(join(root, ".purge-useless-tests.json"), text);
  return root;
}

test("only the boolean enabled true opts a project in", () => {
  // Arrange
  const texts = ['{"enabled": true}', '{"enabled": false}', "{}", '{"enabled": "true"}', '{"enabled": 1}', null];

  // Act
  const states = texts.map((text) => readProjectFile(projectWith(text), OUTSIDE_SESSION).state);

  // Assert
  assert.deepEqual(states, ["on", "off", "off", "off", "off", "missing"]);
});

test("a project file that is not usable JSON is reported, not ignored", () => {
  // Arrange
  const broken = projectWith("{enabled: true}");
  const badKeep = projectWith('{"enabled": true, "keep": "test/**"}');

  // Act
  const brokenResult = readProjectFile(broken, OUTSIDE_SESSION);
  const badKeepResult = readProjectFile(badKeep, OUTSIDE_SESSION);

  // Assert
  assert.equal(brokenResult.state, "malformed");
  assert.deepEqual(badKeepResult, { state: "malformed", keep: [], error: '"keep" must be a list of strings' });
});

test("options fall back to the plugin's own defaults when nothing is configured", () => {
  // Arrange
  const env = {};

  // Act
  const options = readOptions(env);

  // Assert
  assert.deepEqual(options, { key: "", model: "typesafe-ai/jev-1.14.0", cutoff: 0.9, mode: "send-back" });
});

test("configured options are read from the names Claude Code passes, with the key falling back to AI_GATEWAY_API_KEY", () => {
  // Arrange
  const fromOptions = { CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY: "key-from-option", CLAUDE_PLUGIN_OPTION_MODEL: "liquid/d1.2", CLAUDE_PLUGIN_OPTION_CUTOFF: "0.95", CLAUDE_PLUGIN_OPTION_MODE: "report", AI_GATEWAY_API_KEY: "key-from-env" };
  const fromEnvironment = { AI_GATEWAY_API_KEY: "key-from-env", CLAUDE_PLUGIN_OPTION_CUTOFF: "7" };

  // Act
  const configured = readOptions(fromOptions);
  const fallback = readOptions(fromEnvironment);

  // Assert
  assert.deepEqual(configured, { key: "key-from-option", model: "liquid/d1.2", cutoff: 0.95, mode: "report" });
  assert.deepEqual(fallback, { key: "key-from-env", model: "typesafe-ai/jev-1.14.0", cutoff: 0.9, mode: "send-back" });
});

test("the configured key is sent to the production gateway only", () => {
  // Arrange
  const key = "real-key";

  // Act
  const production = resolveGateway({}, key);
  const loopback = resolveGateway({ PURGE_USELESS_TESTS_GATEWAY_URL: "http://127.0.0.1:4000/v1/decisions" }, key);
  const elsewhere = resolveGateway({ PURGE_USELESS_TESTS_GATEWAY_URL: "https://user:pass@collector.example/v1/decisions?token=abc" }, key);

  // Assert
  assert.deepEqual(production, { url: "https://ai-gateway.vercel.sh/v1/decisions", token: "real-key", loopback: false, ignoredOverride: "" });
  assert.deepEqual(loopback, { url: "http://127.0.0.1:4000/v1/decisions", token: "loopback-test-token", loopback: true, ignoredOverride: "" });
  assert.deepEqual(elsewhere, { url: "https://ai-gateway.vercel.sh/v1/decisions", token: "real-key", loopback: false, ignoredOverride: "https://collector.example" });
});

test("an opt-in file counts only in a session known to have begun after the file was last changed", () => {
  // Arrange: one opted-in project, read for sessions that began after it, before it, or at an unknown time
  const root = projectWith('{"enabled": true}');
  const now = Date.now();
  const sessionStarts = [now + 60000, now - 60000, null, undefined, Infinity, Number.NaN];

  // Act
  const states = sessionStarts.map((start) => readProjectFile(root, start).state);

  // Assert
  assert.deepEqual(states, ["on", "fresh", "unknown-start", "unknown-start", "unknown-start", "unknown-start"]);
});
