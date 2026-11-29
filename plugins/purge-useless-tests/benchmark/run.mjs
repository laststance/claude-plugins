#!/usr/bin/env node
/**
 * Scores decision models on the labelled items.
 *
 *   node benchmark/run.mjs --dry-run            list items and models, send nothing
 *   node benchmark/run.mjs --smoke              first two items, default model
 *   node benchmark/run.mjs --models a,b --cutoff 0.9
 *
 * Needs AI_GATEWAY_API_KEY unless --dry-run. Sends each item's test file and subject to
 * the Vercel AI Gateway.
 */
import { readFileSync } from "node:fs";
import { DEFAULTS, GATEWAY_URL } from "../lib/config.mjs";
import { buildInput, judge } from "../lib/judge.mjs";

/** Decision models on the gateway worth comparing (ids as listed on 2026-11-30). */
const CANDIDATE_MODELS = [
  "typesafe-ai/jev-1.14.0",
  "liquid/d1.2-ultra",
  "liquid/d1.2",
  "perplexity/pplx-decider-v1.3",
  "perplexity/pplx-decider-flash-v1.3",
  "microsoft/decision-1.1",
  "nace-ai/drex-max-v1.2",
  "openai/gpt-6-luna-decisions",
  "google/gemini-decision-1",
];

/**
 * Counts how a model's answers compare with the labels at one cutoff.
 *
 * @param results - One entry per item: `label` and `score` (highest probability, or null on error).
 * @param cutoff - A file counts as listed when its score is at least this.
 * @returns Counts: `correctPurge`, `wrongPurge` (a `keep` item listed — the costly error),
 *   `missedPurge`, `correctKeep`, `errors`.
 */
export function tally(results, cutoff) {
  const counts = { correctPurge: 0, wrongPurge: 0, missedPurge: 0, correctKeep: 0, errors: 0 };
  for (const { label, score } of results) {
    // An item with no usable answer is kept by the plugin, and counted apart here
    if (score === null) counts.errors += 1;
    else if (score >= cutoff) counts[label === "purge" ? "correctPurge" : "wrongPurge"] += 1;
    else counts[label === "purge" ? "missedPurge" : "correctKeep"] += 1;
  }
  return counts;
}

/** Reads `--name value` from the command line. */
function flag(args, name) {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

/** Runs the benchmark from the command line. */
async function main(args) {
  const { labelled_by: labelledBy, items: allItems } = JSON.parse(readFileSync(new URL("./items.json", import.meta.url), "utf8"));
  const smoke = args.includes("--smoke");
  const items = smoke ? allItems.slice(0, 2) : allItems;
  const models = smoke ? [DEFAULTS.model] : (flag(args, "--models")?.split(",") ?? CANDIDATE_MODELS);
  const cutoff = Number(flag(args, "--cutoff") ?? DEFAULTS.cutoff);
  console.log(`labels: ${labelledBy}`);
  console.log(`items: ${items.length} (${items.map((item) => `${item.id}=${item.label}`).join(", ")})`);
  console.log(`models: ${models.join(", ")}`);
  console.log(`cutoff: ${cutoff}`);
  if (args.includes("--dry-run")) {
    console.log("dry run: no request was sent");
    return;
  }
  const token = process.env.AI_GATEWAY_API_KEY;
  if (!token) {
    console.error("AI_GATEWAY_API_KEY is not set. Use --dry-run to list items and models without sending anything.");
    process.exitCode = 1;
    return;
  }
  for (const model of models) {
    const results = [];
    for (const item of items) {
      const input = buildInput(item.test.path, item.test.text, item.subject.path, item.subject.text);
      const result = await judge({ url: GATEWAY_URL, token, model, input, timeoutMs: 30000 });
      const score = result.scores ? Math.max(...Object.values(result.scores)) : null;
      results.push({ label: item.label, score });
      console.log(`  ${model}  ${item.id}  label=${item.label}  ${result.scores ? JSON.stringify(result.scores) : `error: ${result.error.detail}`}`);
    }
    console.log(`${model}: ${JSON.stringify(tally(results, cutoff))}`);
  }
}

// Run only as a script, so the test can import tally without starting a run
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main(process.argv.slice(2));
