import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

test("the hooks file for Codex asks for the start of every turn, apply_patch and Bash before a tool call, apply_patch after it, and the end of every turn", () => {
  // Arrange
  const command = 'node "${PLUGIN_ROOT}/codex/cli.mjs" hook';

  // Act
  const { hooks } = readJson("../codex/hooks.json");

  // Assert
  assert.deepEqual(hooks, {
    UserPromptSubmit: [{ hooks: [{ type: "command", command, timeout: 10 }] }],
    PreToolUse: [{ matcher: "^(apply_patch|Bash)$", hooks: [{ type: "command", command, timeout: 10 }] }],
    PostToolUse: [{ matcher: "^apply_patch$", hooks: [{ type: "command", command, timeout: 10 }] }],
    Stop: [{ hooks: [{ type: "command", command, timeout: 60, statusMessage: "purge-useless-tests: checking the new test files" }] }],
  });
});

test("the Codex plugin manifest has the Claude Code plugin's name and version and points Codex at the Codex hooks file", () => {
  // Arrange
  const claude = readJson("../.claude-plugin/plugin.json");

  // Act
  const codex = readJson("../.codex-plugin/plugin.json");

  // Assert
  assert.equal(codex.name, claude.name);
  assert.equal(codex.version, claude.version, "bump .codex-plugin/plugin.json together with .claude-plugin/plugin.json");
  assert.equal(codex.hooks, "./codex/hooks.json");
  assert.equal(codex.license, claude.license);
});

test("the Codex plugin manifest declares no commands, so Codex does not turn the Claude Code slash commands into skills for the agent", () => {
  // Arrange: without this key Codex converts commands/*.md at install time (seen on 0.172.0 as migrated-command-skills),
  // and the converted off and status skills name Claude Code and its environment variables

  // Act
  const codex = readJson("../.codex-plugin/plugin.json");

  // Assert
  assert.deepEqual(codex.commands, []);
});
