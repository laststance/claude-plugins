import { sha256 } from "./state.mjs";

/**
 * The questions put to the decision model about a whole test file.
 *
 * A file is listed for removal when any answer reaches the cutoff. The wording excludes
 * boundaries, arithmetic and pattern matching on purpose: a single comparison can encode a
 * public contract (`now >= expiresAt`), and a test of it is worth keeping.
 */
export const QUESTIONS = Object.freeze([
  Object.freeze({
    type: "predicate",
    name: "trivial_subject",
    instructions:
      "Answer yes only if every test in the test file exercises only code that is a single trivial expression (a type check, a null or undefined check, a getter, a constant) which calls no other function of the project and whose correctness is evident from reading it. Answer no if any test checks an ordering or boundary comparison, arithmetic, pattern matching, parsing, error handling, timing, state or a call to other project code.",
  }),
  Object.freeze({
    type: "predicate",
    name: "restates_or_echoes",
    instructions:
      "Answer yes only if every expected value in the test file is produced by repeating the implementation's own expression, or is a value that the test's own mock or stub supplied and that comes back unchanged. Answer no if any expected value is written out independently of the implementation.",
  }),
]);

/** Identifies the question wording a stored verdict was given for. */
export const QUESTION_SET_HASH = sha256(JSON.stringify(QUESTIONS)).slice(0, 16);

/** Largest gateway answer, in bytes, that is read. */
const MAX_RESPONSE_BYTES = 100000;

/** Characters the question text adds to every request, counted against the input budget. */
export const QUESTION_CHARS = QUESTIONS.reduce((sum, question) => sum + question.instructions.length, 0);

/**
 * Builds the text the decision model reads.
 *
 * @param testPath - Project-relative path of the test file.
 * @param testText - Its contents.
 * @param subjectPath - Project-relative path of the code under test.
 * @param subjectText - Its contents.
 * @returns One string naming and delimiting both files.
 */
export function buildInput(testPath, testText, subjectPath, subjectText) {
  return `TEST FILE: ${testPath}\n<test_file>\n${testText}\n</test_file>\n\nCODE UNDER TEST: ${subjectPath}\n<code_under_test>\n${subjectText}\n</code_under_test>\n`;
}

/**
 * Says whether scores answer every question with a probability.
 *
 * Exists so scores read back from the session log are held to the same bar as a live
 * answer: a record with one score missing must not stand in for a full one. Called by `onStop`.
 *
 * @param scores - The `scores` of a stored verdict.
 * @returns True when each question has a number from 0 to 1.
 */
export function validScores(scores) {
  return (
    scores !== null &&
    typeof scores === "object" &&
    QUESTIONS.every(({ name }) => typeof scores[name] === "number" && scores[name] >= 0 && scores[name] <= 1)
  );
}

/**
 * Reads a response body, giving up as soon as it is larger than an answer can be.
 *
 * Exists because the size of a body is known only while reading it: a declared length may
 * be absent or wrong, and a compressed body grows. Called by {@link judge}.
 *
 * @param response - The fetch response.
 * @param limit - Most bytes to accept.
 * @returns The text, or null when the body is larger than the limit.
 */
async function readCapped(response, limit) {
  // No body at all reads as an empty one
  if (!response.body) return "";
  const decoder = new TextDecoder();
  let text = "";
  let received = 0;
  for await (const chunk of response.body) {
    received += chunk.byteLength;
    // Leaving the loop cancels the rest of the body
    if (received > limit) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/**
 * Names why a request failed, without repeating anything the request was built from.
 *
 * Exists because the runtime's own error text can quote the request: for a key or an
 * address it cannot use, that text holds the key or the address in full. Only a short
 * error code is ever taken from the error. Called by {@link judge}.
 *
 * @param error - What `fetch` threw.
 * @returns A code such as `ECONNREFUSED`, or null when the error carries none.
 */
function failureCode(error) {
  const candidates = [error?.cause?.code, error?.cause?.errors?.[0]?.code, error?.code];
  return candidates.find((value) => typeof value === "string" && /^[A-Z][A-Z0-9_]{1,40}$/.test(value)) ?? null;
}

/**
 * Asks the decision model the purge questions about one test file.
 *
 * Exists as the plugin's only network call. Every failure is returned, never thrown, so the
 * caller keeps the file: a missing, refused or out-of-range answer counts as a failure.
 * Runs at turn end per candidate (and from the benchmark); called by `onStop`.
 *
 * @param request - `url`, `token`, `model`, `input` (from {@link buildInput}), `timeoutMs`
 *   for this request and an optional `signal` carrying the turn's overall deadline.
 * @returns `{scores}` (probability of yes per question name) or `{error: {code, detail}}`
 *   with code `PUT-GATEWAY` or `PUT-TIMEOUT`.
 *
 * @example
 * ```js
 * const result = await judge({ url, token, model, input, timeoutMs: 5000 });
 * if (result.scores) console.log(result.scores.trivial_subject); // 0.97
 * ```
 */
export async function judge({ url, token, model, input, timeoutMs, signal }) {
  // A key with a line break cannot be sent as a header; say so here, in words that do not repeat it
  if (/[\u0000-\u001f\u007f]/.test(token)) {
    return { error: { code: "PUT-GATEWAY", detail: "the gateway key holds a line break or another control character; set it again" } };
  }
  let address;
  try {
    address = new URL(url);
  } catch {
    return { error: { code: "PUT-GATEWAY", detail: "the gateway address is not a URL" } };
  }
  // The same for an address with a user name or password, which the runtime refuses by quoting it
  if (address.username !== "" || address.password !== "") {
    return { error: { code: "PUT-GATEWAY", detail: "the gateway address must not carry a user name or password" } };
  }
  const signals = [AbortSignal.timeout(timeoutMs)];
  if (signal) signals.push(signal);
  let response;
  let body;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ model, input, questions: QUESTIONS }),
      // A redirect would forward the source files to an address nobody approved
      redirect: "error",
      signal: AbortSignal.any(signals),
    });
    // An answer is a few hundred bytes; anything huge is not an answer, and is not read
    if (Number(response.headers.get("content-length") ?? 0) > MAX_RESPONSE_BYTES) {
      await response.body?.cancel();
      return { error: { code: "PUT-GATEWAY", detail: "the answer was too large" } };
    }
    body = await readCapped(response, MAX_RESPONSE_BYTES);
    if (body === null) return { error: { code: "PUT-GATEWAY", detail: "the answer was too large" } };
  } catch (error) {
    // Aborted by this request's timer or by the turn's deadline
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return { error: { code: "PUT-TIMEOUT", detail: `no answer within ${timeoutMs} ms` } };
    }
    // Never the error's own message: it can quote the key or the address
    const code = failureCode(error);
    return { error: { code: "PUT-GATEWAY", detail: code ? `request failed (${code})` : "request failed before an answer arrived" } };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    // Never the gateway's own sentence: what it quotes back is not this code's to show. An error code
    // is plain words joined by signs (`authentication_error`); a key never is, and never shows
    const code = [parsed?.error?.code, parsed?.error?.type].find(
      (value) => typeof value === "string" && value.length <= 60 && /^[a-z]+(?:[_.-][a-z]+)*$/.test(value) && !value.includes(token),
    );
    return { error: { code: "PUT-GATEWAY", detail: `HTTP ${response.status}${code === undefined ? "" : `, ${code}`}` } };
  }
  const scores = {};
  for (const question of QUESTIONS) {
    // Answers are matched by name, not by position
    const named = Array.isArray(parsed?.answers) ? parsed.answers.filter((item) => item?.name === question.name) : [];
    // Two answers to one question contradict each other or hide a refusal
    const answer = named.length === 1 ? named[0] : null;
    const probability = answer?.probability;
    // A refusal, a missing answer or a value outside [0, 1] decides nothing
    if (answer?.type !== "predicate" || typeof probability !== "number" || !(probability >= 0 && probability <= 1)) {
      return { error: { code: "PUT-GATEWAY", detail: `no usable answer for "${question.name}"` } };
    }
    scores[question.name] = probability;
  }
  return { scores };
}
