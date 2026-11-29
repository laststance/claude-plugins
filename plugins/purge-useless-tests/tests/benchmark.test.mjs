import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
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
