import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULTS } from "../lib/config.mjs";

/** Reads a JSON file of the plugin. */
const readJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

test("hooks.json registers the five events, and the typed-command hook reaches the on, off and status commands only", () => {
  // Arrange
  const { hooks } = readJson("hooks/hooks.json");
  const typed = new RegExp(hooks.UserPromptExpansion[0].matcher);
  const names = ["purge-useless-tests:on", "purge-useless-tests:off", "purge-useless-tests:status", "purge-useless-tests:onward", "other-plugin:on", "xpurge-useless-tests:on"];

  // Act
  const matched = names.filter((name) => typed.test(name));

  // Assert
  assert.deepEqual(Object.keys(hooks).sort(), ["PostToolUse", "PostToolUseFailure", "PreToolUse", "Stop", "UserPromptExpansion"]);
  assert.equal(hooks.UserPromptExpansion.length, 1);
  assert.deepEqual(matched, ["purge-useless-tests:on", "purge-useless-tests:off", "purge-useless-tests:status"]);
});

test("each hook matches the tools it records or guards: Bash, PowerShell and Monitor for the guard, the four file tools for what Claude writes", () => {
  // Arrange
  const { hooks } = readJson("hooks/hooks.json");
  const matches = (matcher, tool) => new RegExp(`^(?:${matcher})$`).test(tool);
  const tools = ["Bash", "PowerShell", "Monitor", "Write", "Edit", "MultiEdit", "NotebookEdit", "Read", "WriteFile", "BashOutput"];

  // Act
  const matchedBy = (event, index) => tools.filter((tool) => matches(hooks[event][index].matcher, tool));

  // Assert
  assert.deepEqual(matchedBy("PreToolUse", 0), ["Bash", "PowerShell", "Monitor"]);
  assert.deepEqual(matchedBy("PreToolUse", 1), ["Write", "Edit", "MultiEdit", "NotebookEdit"]);
  assert.deepEqual(matchedBy("PostToolUse", 0), ["Write", "Edit", "MultiEdit", "NotebookEdit"]);
  assert.deepEqual(matchedBy("PostToolUseFailure", 0), ["Write", "Edit", "MultiEdit", "NotebookEdit"]);
  assert.equal(hooks.Stop[0].matcher, undefined);
});

test("every hook runs the plugin's own cli.mjs through CLAUDE_PLUGIN_ROOT, which is there, with a limit of 10 seconds and 60 for the turn-end check", () => {
  // Arrange
  const { hooks } = readJson("hooks/hooks.json");
  const entries = Object.values(hooks).flatMap((groups) => groups.flatMap((group) => group.hooks));

  // Act
  const commands = [...new Set(entries.map((entry) => entry.command))];

  // Assert
  assert.deepEqual(commands, [
    'node "${CLAUDE_PLUGIN_ROOT}/bin/cli.mjs" hook',
    "sh -c 'command -v node >/dev/null 2>&1 || exit 0; exec node \"${CLAUDE_PLUGIN_ROOT}/bin/cli.mjs\" hook --guard'",
  ]);
  assert.equal(existsSync(new URL("../bin/cli.mjs", import.meta.url)), true);
  assert.deepEqual(entries.map((entry) => entry.type), Array.from({ length: entries.length }, () => "command"));
  assert.deepEqual(Object.fromEntries(Object.entries(hooks).map(([event, groups]) => [event, groups[0].hooks[0].timeout])), {
    UserPromptExpansion: 10,
    PreToolUse: 10,
    PostToolUse: 10,
    PostToolUseFailure: 10,
    Stop: 60,
  });
});

test("the options in plugin.json carry the defaults the code applies when nothing is configured", () => {
  // Arrange
  const { userConfig } = readJson(".claude-plugin/plugin.json");

  // Act
  const defaults = Object.fromEntries(Object.entries(userConfig).map(([key, option]) => [key, option.default]));

  // Assert
  assert.deepEqual(Object.keys(userConfig), ["gateway_api_key", "model", "cutoff", "mode"]);
  assert.deepEqual(defaults, { gateway_api_key: "", model: DEFAULTS.model, cutoff: DEFAULTS.cutoff, mode: DEFAULTS.mode });
  assert.equal(userConfig.gateway_api_key.sensitive, true);
  assert.deepEqual(userConfig.mode.options, ["send-back", "report"]);
  assert.deepEqual([userConfig.model.type, userConfig.cutoff.type, userConfig.mode.type], ["string", "number", "string"]);
});

test("the manifest names the Claude Code version it needs and the one host it reaches, and the README says the same minimum", () => {
  // Arrange
  const manifest = JSON.parse(readFileSync(new URL("../.claude-plugin/plugin.json", import.meta.url), "utf8"));
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

  // Act
  const prerequisites = readme.split("\n").find((line) => line.startsWith("You need Node.js"));

  // Assert
  assert.deepEqual(manifest.engines, { "claude-code": ">=2.1.295" });
  assert.deepEqual(manifest.network, { hosts: ["ai-gateway.vercel.sh"] });
  assert.equal(prerequisites, "You need Node.js 20.3 or later, Claude Code 2.1.295 or later, and a Vercel AI Gateway key. Allow about five minutes.");
});

// Value: protects=the two guard entries (a shell call, a file tool) are refused when the guard cannot run, and no other entry is, so a failed recording never refuses a write;
//   fails_when=onFailure is dropped from a guard entry or added to another one, or the guard entry is given more time than its 10 seconds;
//   why_new=issue 43: Claude Code lets a call go ahead when its PreToolUse hook times out or fails unless the entry says block (2.1.295 and later; 2.1.294 and earlier ignore the key);
//   seam=none;
//   no_claim=what Claude Code does with the key (measured, see the README)
test("the two PreToolUse guard entries refuse the call when they fail, and no other entry does", () => {
  // Arrange
  const { hooks } = readJson("hooks/hooks.json");
  const entries = Object.entries(hooks).flatMap(([event, groups]) => groups.flatMap((group) => group.hooks.map((entry) => ({ event, ...entry }))));

  // Act
  const blocking = entries.filter((entry) => entry.onFailure === "block");

  // Assert
  assert.deepEqual(
    blocking.map(({ event, timeout }) => [event, timeout]),
    [
      ["PreToolUse", 10],
      ["PreToolUse", 10],
    ],
  );
  assert.deepEqual(
    hooks.PreToolUse.map((group) => group.hooks.map((entry) => entry.onFailure)),
    [["block"], ["block"]],
  );
  assert.equal(entries.filter((entry) => entry.onFailure !== undefined).length, 2);
});

// Value: protects=a prompt that the agent queues for later (a scheduled or looping prompt, a wake-up, a task file shipped with a project) is not taken for the user's typed command;
//   fails_when=disable-model-invocation is dropped from the on or off command: Claude Code then expands such a prompt as a UserPromptExpansion event with the same fields as a typed one (measured on 2.1.295 and 2.1.335), and no field tells them apart;
//   why_new=issue 44: the hook cannot tell the two, only this line of the command file keeps the queued one from being expanded;
//   seam=none;
//   no_claim=other builds of Claude Code (measured on 2.1.295 and 2.1.335)
test("the on and off commands cannot be invoked by Claude, so a prompt that Claude queues for later is not expanded as the user's own command", () => {
  // Arrange
  const frontMatterOf = (name) => (/^---\n([\s\S]*?)\n---\n/.exec(readFileSync(new URL(`../commands/${name}.md`, import.meta.url), "utf8"))?.[1] ?? "").split("\n");

  // Act
  const on = frontMatterOf("on");
  const off = frontMatterOf("off");

  // Assert
  assert.equal(on.includes("disable-model-invocation: true"), true);
  assert.equal(off.includes("disable-model-invocation: true"), true);
});

// Generated by /gstack-ship coverage audit
// Value: protects=the status command may run only the plugin's own cli.mjs status, and is told to run exactly that;
//   fails_when=allowed-tools is widened again (it was Bash(node:*) before ee352e0) or no longer matches the body's command;
//   why_new=no test reads commands/*.md, and ee352e0 narrowed the rule without one; seam=none;
//   no_claim=how Claude Code expands ${CLAUDE_PLUGIN_ROOT} in allowed-tools or enforces the rule (file text only; [→E2E])
test("the status command is allowed to run the plugin's own status script and no other command", () => {
  // Arrange
  const text = readFileSync(new URL("../commands/status.md", import.meta.url), "utf8");

  // Act: the rule is read from the front matter between the two `---` lines, not from anywhere in the file
  const frontMatter = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1].split("\n") ?? [];
  const lines = text.split("\n");

  // Assert
  assert.deepEqual(
    frontMatter.filter((line) => line.startsWith("allowed-tools:")),
    ['allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/bin/cli.mjs" status *)'],
  );
  assert.equal(lines.includes('node "${CLAUDE_PLUGIN_ROOT}/bin/cli.mjs" status --data "${CLAUDE_PLUGIN_DATA}"'), true);
  // The project's folder name is the user's, so it is never written into the command line
  assert.equal(text.includes("CLAUDE_PROJECT_DIR"), false);
});

// Value: protects=every stage the hooks name for a failure passes the allow-list that the failure line applies, so the line names the stage the hook had reached;
//   fails_when=a stage is worded with a character the allow-list does not take (a capital in Claude), and the line says the wrong stage;
//   why_new=the e2e tests make two of the stages fail; the allow-list and the stage strings sit in two files;
//   seam=none;
//   no_claim=what the line says for an error that sets no stage
test("every stage the hooks name for a failure passes the allow-list of the failure line", () => {
  // Arrange
  const hooks = readFileSync(new URL("../lib/hooks.mjs", import.meta.url), "utf8");
  const cli = readFileSync(new URL("../bin/cli.mjs", import.meta.url), "utf8");
  const allowList = new RegExp(/const given = .*?\/(\^while [^/]+\$)\//.exec(cli)[1]);
  const stages = [...hooks.matchAll(/(?:progress\.stage =|stage:) "(while [^"]+)"/g)].map((match) => match[1]);

  // Act
  const refused = stages.filter((stage) => !allowList.test(stage));

  // Assert
  assert.equal(stages.length >= 4, true);
  assert.deepEqual(refused, []);
});
