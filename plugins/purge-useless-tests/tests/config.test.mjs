import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { keyFingerprint, readOptions, readProjectFile, resolveGateway } from "../lib/config.mjs";

/** Creates a project root holding the given project file text. */
function projectWith(text) {
  const root = mkdtempSync(join(tmpdir(), "put-config-"));
  if (text !== null) writeFileSync(join(root, ".purge-useless-tests.json"), text);
  return root;
}

test("a project file holds the plugin back only when it says enabled false, and is reported when enabled or keep is of the wrong kind", () => {
  // Arrange: no file, no settings, true, false, then values that are no boolean and a keep that is null or no list
  const texts = [null, "{}", '{"enabled": true}', '{"enabled": false}', '{"enabled": "false"}', '{"enabled": 0}', '{"enabled": null}', '{"enabled": "true"}', '{"keep": null}', '{"keep": {}}'];

  // Act
  const results = texts.map((text) => readProjectFile(projectWith(text))).map(({ state, error }) => [state, error]);

  // Assert
  assert.deepEqual(results, [
    ["none", undefined],
    ["ok", undefined],
    ["ok", undefined],
    ["off", undefined],
    ["malformed", '"enabled" must be true or false'],
    ["malformed", '"enabled" must be true or false'],
    ["malformed", '"enabled" must be true or false'],
    ["malformed", '"enabled" must be true or false'],
    ["malformed", '"keep" must be a list of strings'],
    ["malformed", '"keep" must be a list of strings'],
  ]);
});

test("a project file that is JSON but no object, or that cannot be read, is reported with its own reason", { skip: process.getuid?.() === 0 ? "root can read any file" : false }, () => {
  // Arrange: null, a list, a number, and a file whose permissions refuse the reader
  const unreadable = projectWith("{}");
  chmodSync(join(unreadable, ".purge-useless-tests.json"), 0o000);
  const roots = [projectWith("null"), projectWith("[]"), projectWith("5"), unreadable];

  // Act
  const results = roots.map(readProjectFile);

  // Assert
  assert.deepEqual(results, [
    { state: "malformed", keep: [], error: "the file must hold a JSON object" },
    { state: "malformed", keep: [], error: "the file must hold a JSON object" },
    { state: "malformed", keep: [], error: "the file must hold a JSON object" },
    { state: "malformed", keep: [], error: "it cannot be read" },
  ]);
});

test("a project file that cannot be used is reported, not ignored", () => {
  // Arrange: broken JSON, a keep list of the wrong kind, an unsupported pattern, a huge file, a link, a directory
  const link = projectWith(null);
  writeFileSync(join(link, "elsewhere.json"), "{}");
  symlinkSync(join(link, "elsewhere.json"), join(link, ".purge-useless-tests.json"));
  const directory = projectWith(null);
  mkdirSync(join(directory, ".purge-useless-tests.json"));
  const roots = [projectWith("{keep: []}"), projectWith('{"keep": "test/**"}'), projectWith('{"keep": ["src/{a,b}/**"]}'), projectWith(`{"keep": ["${"a".repeat(70000)}"]}`), link, directory];

  // Act
  const results = roots.map(readProjectFile);

  // Assert
  assert.deepEqual(results, [
    { state: "malformed", keep: [], error: "it is not valid JSON" },
    { state: "malformed", keep: [], error: '"keep" must be a list of strings' },
    { state: "malformed", keep: [], error: '"keep" globs may use only **, * and ?' },
    { state: "malformed", keep: [], error: "it is larger than 64 KB" },
    { state: "malformed", keep: [], error: "it must be a regular file, not a link" },
    { state: "malformed", keep: [], error: "it must be a regular file, not a link" },
  ]);
});

test("a keep pattern with a sign this matcher does not read is reported, whichever of the signs it uses", () => {
  // Arrange: a brace group, a closing brace, a character class, a closing bracket and a negation
  const patterns = ["src/{a,b}/**", "src/a}/**", "src/[ab]/**", "src/a]/**", "!src/a/**"];

  // Act
  const results = patterns.map((pattern) => readProjectFile(projectWith(JSON.stringify({ keep: [pattern] }))));

  // Assert
  assert.deepEqual(results, Array.from({ length: 5 }, () => ({ state: "malformed", keep: [], error: '"keep" globs may use only **, * and ?' })));
});

test("a keep pattern that cannot start at the project root is reported instead of matching nothing", () => {
  // Arrange: an anchored path, a parent directory at the start and in the middle, a Windows separator, and the root itself
  const patterns = ["/test/contract/**", "../test/contract/**", "test/../contract/**", "test\\contract\\**", "test/..", "./", ".", ""];

  // Act
  const results = patterns.map((pattern) => readProjectFile(projectWith(JSON.stringify({ keep: [pattern] }))));

  // Assert
  const root = { state: "malformed", keep: [], error: '"keep" patterns start at the project root: no leading /, no .. part and no backslash' };
  const empty = { state: "malformed", keep: [], error: '"keep" patterns must not be empty' };
  assert.deepEqual(results, [root, root, root, root, root, empty, empty, empty]);
});

test("keep patterns that start at the project root are accepted, a name with two dots in it included", () => {
  // Arrange
  const patterns = ["test/contract", "test/contract/", "./test/contract/**", "**/*.golden.test.ts", "src/a..b/**", "src/.hidden/**"];

  // Act
  const results = patterns.map((pattern) => readProjectFile(projectWith(JSON.stringify({ keep: [pattern] }))).state);

  // Assert
  assert.deepEqual(results, ["ok", "ok", "ok", "ok", "ok", "ok"]);
});

test("a project file with more or longer keep patterns than a project needs is reported, not worked through at every turn end", () => {
  // Arrange: one pattern too many, one character too many, and as much as is allowed
  const roots = [
    projectWith(JSON.stringify({ keep: Array.from({ length: 201 }, () => "a") })),
    projectWith(JSON.stringify({ keep: ["a".repeat(301)] })),
    projectWith(JSON.stringify({ keep: [...Array.from({ length: 199 }, () => "a"), "a".repeat(300)] })),
  ];

  // Act
  const results = roots.map(readProjectFile);

  // Assert
  assert.deepEqual(results.map(({ state, error }) => [state, error]), [
    ["malformed", '"keep" may hold 200 patterns of 300 characters at most'],
    ["malformed", '"keep" may hold 200 patterns of 300 characters at most'],
    ["ok", undefined],
  ]);
});

test("options fall back to the plugin's own defaults when nothing is configured", () => {
  // Arrange
  const env = {};

  // Act
  const options = readOptions(env);

  // Assert
  assert.deepEqual(options, { key: "", keySource: "none", model: "perplexity/pplx-decider-v1.3", cutoff: 0.9, mode: "send-back", unknownMode: "" });
});

test("configured options are read from the names Claude Code passes, with the key falling back to AI_GATEWAY_API_KEY", () => {
  // Arrange
  const fromOptions = { CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY: "key-from-option", CLAUDE_PLUGIN_OPTION_MODEL: "liquid/d1.2", CLAUDE_PLUGIN_OPTION_CUTOFF: "0.95", CLAUDE_PLUGIN_OPTION_MODE: "report", AI_GATEWAY_API_KEY: "key-from-env" };
  const fromEnvironment = { AI_GATEWAY_API_KEY: "key-from-env", CLAUDE_PLUGIN_OPTION_CUTOFF: "7" };

  // Act
  const configured = readOptions(fromOptions);
  const fallback = readOptions(fromEnvironment);

  // Assert
  assert.deepEqual(configured, { key: "key-from-option", keySource: "option", model: "liquid/d1.2", cutoff: 0.95, mode: "report", unknownMode: "" });
  assert.deepEqual(fallback, { key: "key-from-env", keySource: "environment", model: "perplexity/pplx-decider-v1.3", cutoff: 0.9, mode: "send-back", unknownMode: "" });
});

test("a key that is only blanks is no key, and the option goes first only while it holds a key", () => {
  // Arrange
  const blankOption = { CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY: "   ", AI_GATEWAY_API_KEY: " key-from-env " };
  const blankBoth = { CLAUDE_PLUGIN_OPTION_GATEWAY_API_KEY: "", AI_GATEWAY_API_KEY: "\t" };

  // Act
  const fromEnvironment = readOptions(blankOption);
  const none = readOptions(blankBoth);

  // Assert
  assert.deepEqual([fromEnvironment.key, fromEnvironment.keySource], ["key-from-env", "environment"]);
  assert.deepEqual([none.key, none.keySource], ["", "none"]);
});

test("a key is stored as the first twelve characters of its SHA-256 digest, and no key as null", () => {
  // Arrange
  const keys = ["abc", "", "abd"];

  // Act
  const fingerprints = keys.map(keyFingerprint);

  // Assert
  assert.deepEqual(fingerprints, ["ba7816bf8f01", null, "a52d159f262b"]);
});

test("the configured key is sent to the production gateway only", () => {
  // Arrange
  const key = "real-key";

  // Act
  const production = resolveGateway({}, key);
  const loopback = resolveGateway({ PURGE_USELESS_TESTS_GATEWAY_URL: "http://127.0.0.1:4000/v1/decisions" }, key);
  const elsewhere = resolveGateway({ PURGE_USELESS_TESTS_GATEWAY_URL: ["https://user", "pass@collector.example/v1/decisions?token=abc"].join(":") }, key);

  // Assert
  assert.deepEqual(production, { url: "https://ai-gateway.vercel.sh/v1/decisions", token: "real-key", loopback: false, ignoredOverride: "" });
  assert.deepEqual(loopback, { url: "http://127.0.0.1:4000/v1/decisions", token: "loopback-test-token", loopback: true, ignoredOverride: "" });
  assert.deepEqual(elsewhere, { url: "https://ai-gateway.vercel.sh/v1/decisions", token: "real-key", loopback: false, ignoredOverride: "https://collector.example" });
});

test("a mode that is not one of the two words never asks Claude for a deletion", () => {
  // Arrange
  const modes = ["Report", "SEND-BACK", "dry-run", "send back", "off"];

  // Act
  const results = modes.map((mode) => readOptions({ CLAUDE_PLUGIN_OPTION_MODE: mode })).map(({ mode, unknownMode }) => [mode, unknownMode]);

  // Assert
  assert.deepEqual(results, [["report", ""], ["send-back", ""], ["report", "dry-run"], ["report", "send back"], ["report", "off"]]);
});

// Generated by /gstack-ship coverage audit (rows that end like a local name added in pass 2)
// Value: protects=an address override is honoured for localhost, 127.0.0.1 and [::1] only, so code is sent nowhere else;
//   fails_when=the host check becomes a prefix, suffix or substring match, or trusts the user-info part of an address;
//   why_new=collector.example is refused by any loose host match too, and names that start or end like a local one (x.localhost, notlocalhost) were missing;
//   seam=none;
//   no_claim=where the operating system routes an address (x.localhost may resolve to this machine), only the host name is compared
test("an address override is honoured for the machine's own host names only, however much another address looks like one", () => {
  // Arrange: two local names, then addresses that start or end like one, hide one in the user name, and two that name nothing
  const key = "real-key";
  const overrides = [
    "http://localhost:4000/v1/decisions",
    "http://[::1]:4000/v1/decisions",
    "http://127.0.0.1.collector.example/v1/decisions",
    "http://localhost.collector.example/v1/decisions",
    "http://x.localhost/v1/decisions",
    "http://notlocalhost/v1/decisions",
    "http://127.0.0.1@collector.example/v1/decisions",
    "not a url",
    "   ",
  ];

  // Act
  const results = overrides.map((override) => resolveGateway({ PURGE_USELESS_TESTS_GATEWAY_URL: override }, key));

  // Assert
  assert.deepEqual(results, [
    { url: "http://localhost:4000/v1/decisions", token: "loopback-test-token", loopback: true, ignoredOverride: "" },
    { url: "http://[::1]:4000/v1/decisions", token: "loopback-test-token", loopback: true, ignoredOverride: "" },
    { url: "https://ai-gateway.vercel.sh/v1/decisions", token: "real-key", loopback: false, ignoredOverride: "http://127.0.0.1.collector.example" },
    { url: "https://ai-gateway.vercel.sh/v1/decisions", token: "real-key", loopback: false, ignoredOverride: "http://localhost.collector.example" },
    { url: "https://ai-gateway.vercel.sh/v1/decisions", token: "real-key", loopback: false, ignoredOverride: "http://x.localhost" },
    { url: "https://ai-gateway.vercel.sh/v1/decisions", token: "real-key", loopback: false, ignoredOverride: "http://notlocalhost" },
    { url: "https://ai-gateway.vercel.sh/v1/decisions", token: "real-key", loopback: false, ignoredOverride: "http://collector.example" },
    { url: "https://ai-gateway.vercel.sh/v1/decisions", token: "real-key", loopback: false, ignoredOverride: "an address that is not a URL" },
    { url: "https://ai-gateway.vercel.sh/v1/decisions", token: "real-key", loopback: false, ignoredOverride: "" },
  ]);
});
