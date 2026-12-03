import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tally } from "../benchmark/run.mjs";

test("the benchmark counts a kept-labelled file listed for removal as the costly error", () => {
  // Arrange
  const results = [
    { label: "purge", score: 0.97 },
    { label: "purge", score: 0.4 },
    { label: "keep", score: 0.95 },
    { label: "keep", score: 0.1 },
    { label: "keep", score: null },
  ];

  // Act
  const counts = tally(results, 0.9);

  // Assert
  assert.deepEqual(counts, { correctPurge: 1, wrongPurge: 1, missedPurge: 1, correctKeep: 1, errors: 1 });
});

test("a dry run lists the seed items with their provisional labels and sends nothing", () => {
  // Arrange: a key is present, so only --dry-run stands between the run and the network
  const script = fileURLToPath(new URL("../benchmark/run.mjs", import.meta.url));

  // Act
  const run = spawnSync(process.execPath, [script, "--dry-run", "--models", "typesafe-ai/jev-1.14.0"], { encoding: "utf8", env: { PATH: process.env.PATH, AI_GATEWAY_API_KEY: "unused" } });

  // Assert
  assert.deepEqual(run.stdout.trim().split("\n"), [
    "labels: provisional (plan rubric); owner to confirm",
    "items: 7 (is-boolean=purge, is-nullish=purge, non-nullable=purge, debounce=keep, retry=keep, token-expiry-boundary=keep, mock-echo=purge)",
    "models: typesafe-ai/jev-1.14.0",
    "cutoff: 0.9",
    "dry run: no request was sent",
  ]);
});

test("a dry run makes no request with a key set, and the same run without --dry-run does, through a transport that rejects every request", () => {
  // Arrange: a module that replaces fetch before the script starts, notes each request in a file and rejects it
  const folder = mkdtempSync(join(tmpdir(), "put-bench-"));
  const requests = join(folder, "requests.txt");
  const preload = join(folder, "reject-fetch.mjs");
  writeFileSync(preload, `import { appendFileSync } from "node:fs";\nglobalThis.fetch = async (url) => {\n  appendFileSync(${JSON.stringify(requests)}, \`\${url}\\n\`);\n  throw new Error("rejected");\n};\n`);
  const script = fileURLToPath(new URL("../benchmark/run.mjs", import.meta.url));
  const run = (...args) => spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, script, ...args], { encoding: "utf8", env: { PATH: process.env.PATH, AI_GATEWAY_API_KEY: "unused" } });

  // Act
  const dry = run("--dry-run");
  const requestsAfterDryRun = existsSync(requests) ? readFileSync(requests, "utf8") : "";
  const smoke = run("--smoke");
  const requestsAfterSmoke = existsSync(requests) ? readFileSync(requests, "utf8") : "";

  // Assert: the control proves that the transport would have been called
  assert.deepEqual([dry.status, dry.stdout.trim().split("\n").at(-1)], [0, "dry run: no request was sent"]);
  assert.equal(requestsAfterDryRun, "");
  assert.equal(smoke.status, 0);
  assert.equal(requestsAfterSmoke, "https://ai-gateway.vercel.sh/v1/decisions\nhttps://ai-gateway.vercel.sh/v1/decisions\n");
});

test("a cutoff that is not a number from 0 to 1 stops the benchmark instead of counting every item as kept", () => {
  // Arrange
  const script = fileURLToPath(new URL("../benchmark/run.mjs", import.meta.url));
  const cutoffs = [["--cutoff", "high"], ["--cutoff", "0"], ["--cutoff", "1.5"], ["--cutoff", ""], ["--cutoff"]];

  // Act
  const runs = cutoffs.map((args) => spawnSync(process.execPath, [script, "--dry-run", ...args], { encoding: "utf8", env: { PATH: process.env.PATH } }));

  // Assert
  assert.deepEqual(runs.map((run) => [run.status, run.stdout, run.stderr]), Array.from({ length: 5 }, () => [2, "", "--cutoff must be a number above 0 and at most 1.\n"]));
});

test("a --models with no usable list stops the benchmark instead of scoring the nine default models or a model called nothing", () => {
  // Arrange: no value, an empty value, another flag in its place, an empty entry, and only a comma
  const script = fileURLToPath(new URL("../benchmark/run.mjs", import.meta.url));
  const lists = [["--models"], ["--models", ""], ["--models", "--dry-run"], ["--models", "a/x,,b/y"], ["--models", ","]];

  // Act
  const runs = lists.map((args) => spawnSync(process.execPath, [script, "--dry-run", ...args], { encoding: "utf8", env: { PATH: process.env.PATH } }));

  // Assert
  assert.deepEqual(
    runs.map((run) => [run.status, run.stdout, run.stderr]),
    Array.from({ length: 5 }, () => [2, "", "--models must name at least one model id, separated by commas, for example --models typesafe-ai/jev-1.14.0,liquid/d1.2.\n"]),
  );
});

test("--models lists exactly the models given, and a run without it lists the nine candidates", () => {
  // Arrange
  const script = fileURLToPath(new URL("../benchmark/run.mjs", import.meta.url));

  // Act
  const given = spawnSync(process.execPath, [script, "--dry-run", "--models", "a/x, b/y"], { encoding: "utf8", env: { PATH: process.env.PATH } });
  const defaults = spawnSync(process.execPath, [script, "--dry-run"], { encoding: "utf8", env: { PATH: process.env.PATH } });

  // Assert
  assert.equal(given.stdout.split("\n")[2], "models: a/x, b/y");
  assert.equal(defaults.stdout.split("\n")[2].split(", ").length, 9);
});

test("the benchmark runs when it is started through a link or a path with spaces", () => {
  // Arrange
  const script = fileURLToPath(new URL("../benchmark/run.mjs", import.meta.url));
  const link = join(mkdtempSync(join(tmpdir(), "put bench ")), "run it.mjs");
  symlinkSync(script, link);

  // Act
  const run = spawnSync(process.execPath, [link, "--dry-run", "--models", "typesafe-ai/jev-1.14.0"], { encoding: "utf8", env: { PATH: process.env.PATH } });

  // Assert
  assert.equal(run.stdout.trim().split("\n").at(-1), "dry run: no request was sent");
});
