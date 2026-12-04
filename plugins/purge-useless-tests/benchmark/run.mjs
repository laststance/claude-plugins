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
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DEFAULTS, GATEWAY_URL } from "../lib/config.mjs";
import { buildInput, judge as judgeOnce } from "../lib/judge.mjs";

/**
 * Calls the gateway once more after a wait when it answers HTTP 429 (rate limited).
 *
 * The live gateway limits requests per minute, so the 6th and 7th item of a model failed in every run.
 * Waits 15, 30 and 60 seconds; any other answer, or a fourth 429, is returned as it is.
 */
async function judge(...args) {
  for (const wait of [15_000, 30_000, 60_000]) {
    let result;
    try {
      result = await judgeOnce(...args);
    } catch (error) {
      // A thrown rate-limit answer is retried like a returned one
      if (!String(error?.message ?? error).includes("429")) throw error;
      await new Promise((done) => setTimeout(done, wait));
      continue;
    }
    if (!JSON.stringify(result ?? null).includes("HTTP 429")) return result;
    await new Promise((done) => setTimeout(done, wait));
  }
  return judgeOnce(...args);
}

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

/**
 * Reads the cutoff from the command line.
 *
 * Exists because a cutoff that is not a number compares as false with every score, which
 * would count every item as kept and make any model look safe. Called by {@link main}.
 *
 * @param value - The text given after `--cutoff`, or undefined when it was not given.
 * @returns The cutoff, the plugin's default when none was given, or null when it is unusable.
 */
export function readCutoff(value) {
  if (value === undefined) return DEFAULTS.cutoff;
  const cutoff = value.trim() === "" ? Number.NaN : Number(value);
  return cutoff > 0 && cutoff <= 1 ? cutoff : null;
}

/** Says whether `--name value` or `--name=value` is on the command line. */
function hasFlag(args, name) {
  return args.includes(name) || args.some((arg) => arg.startsWith(`${name}=`));
}

/** Reads `--name value` or `--name=value` from the command line. */
function flag(args, name) {
  const joined = args.find((arg) => arg.startsWith(`${name}=`));
  if (joined !== undefined) return joined.slice(name.length + 1);
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

/**
 * Reads the list of models from the command line.
 *
 * Exists because a bare `--models` would quietly score the nine default models, and a list with an
 * empty entry would send a request for a model called "", so both cost requests nobody asked for.
 * Called by {@link main}.
 *
 * @param args - The command line arguments.
 * @returns The model ids after `--models` (or in `--models=a,b`), the nine candidates when the flag is absent, or null when
 *   the flag has no usable list (no value, another flag in its place, or an empty entry).
 *
 * @example
 * ```js
 * readModels(["--models", "a/x,b/y"]); // ["a/x", "b/y"]
 * readModels(["--models"]); // null
 * ```
 */
export function readModels(args) {
  if (!hasFlag(args, "--models")) return CANDIDATE_MODELS;
  const value = flag(args, "--models");
  // No value, or the next flag where the list belongs
  if (value === undefined || value.startsWith("--")) return null;
  const models = value.split(",").map((model) => model.trim());
  return models.every((model) => model !== "") ? models : null;
}

/** Runs the benchmark from the command line. */
async function main(args) {
  const { labelled_by: labelledBy, items: allItems } = JSON.parse(readFileSync(new URL("./items.json", import.meta.url), "utf8"));
  const smoke = args.includes("--smoke");
  const items = smoke ? allItems.slice(0, 2) : allItems;
  const listed = readModels(args);
  const models = smoke ? [DEFAULTS.model] : listed;
  const cutoff = readCutoff(hasFlag(args, "--cutoff") ? (flag(args, "--cutoff") ?? "") : undefined);
  if (cutoff === null) {
    console.error("--cutoff must be a number above 0 and at most 1.");
    process.exitCode = 2;
    return;
  }
  // Checked even for --smoke, which does not use the list: a flag that is wrong is a mistake to name
  if (listed === null) {
    console.error("--models must name at least one model id, separated by commas, for example --models typesafe-ai/jev-1.14.0,liquid/d1.2.");
    process.exitCode = 2;
    return;
  }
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

/**
 * Says whether this file is the program being run, whatever path or link led to it.
 *
 * @returns False when another module imported it.
 */
function isProgram() {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

// Run only as a script, so the test can import tally without starting a run
if (isProgram()) await main(process.argv.slice(2));
