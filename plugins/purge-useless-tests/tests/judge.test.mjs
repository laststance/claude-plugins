import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { judge, validScores } from "../lib/judge.mjs";

/** Starts a local gateway that answers every request with `respond(request body, response)`. */
async function gateway(respond) {
  const requests = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      requests.push({ authorization: request.headers.authorization, body: JSON.parse(body) });
      respond(response);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}/v1/decisions`, requests, close: () => server.close() };
}

const json = (status, value) => (response) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
};

test("sends the model, the input and both named questions with the bearer token", async (t) => {
  // Arrange
  const fake = await gateway(json(200, { answers: [{ type: "predicate", name: "trivial_subject", probability: 0.97 }, { type: "predicate", name: "restates_or_echoes", probability: 0.2 }] }));
  t.after(fake.close);

  // Act
  await judge({ url: fake.url, token: "tok", model: "perplexity/pplx-decider-v1.3", input: "TEST FILE: a.test.ts", timeoutMs: 2000 });

  // Assert
  assert.equal(fake.requests[0].authorization, "Bearer tok");
  assert.equal(fake.requests[0].body.model, "perplexity/pplx-decider-v1.3");
  assert.equal(fake.requests[0].body.input, "TEST FILE: a.test.ts");
  assert.deepEqual(fake.requests[0].body.questions.map((question) => [question.type, question.name]), [["predicate", "trivial_subject"], ["predicate", "restates_or_echoes"]]);
});

test("reads each score by the answer's name, whatever order the gateway returns them in", async (t) => {
  // Arrange
  const fake = await gateway(json(200, { answers: [{ type: "predicate", name: "restates_or_echoes", probability: 0.12 }, { type: "predicate", name: "trivial_subject", probability: 0.97 }] }));
  t.after(fake.close);

  // Act
  const result = await judge({ url: fake.url, token: "tok", model: "m", input: "x", timeoutMs: 2000 });

  // Assert
  assert.deepEqual(result, { scores: { trivial_subject: 0.97, restates_or_echoes: 0.12 } });
});

test("a refused or missing answer decides nothing", async (t) => {
  // Arrange
  const refused = await gateway(json(200, { answers: [{ type: "refusal", name: "trivial_subject" }, { type: "predicate", name: "restates_or_echoes", probability: 0.99 }] }));
  const missing = await gateway(json(200, { answers: [{ type: "predicate", name: "trivial_subject", probability: 0.99 }] }));
  t.after(refused.close);
  t.after(missing.close);

  // Act
  const refusedResult = await judge({ url: refused.url, token: "tok", model: "m", input: "x", timeoutMs: 2000 });
  const missingResult = await judge({ url: missing.url, token: "tok", model: "m", input: "x", timeoutMs: 2000 });

  // Assert
  assert.deepEqual(refusedResult, { error: { code: "PUT-GATEWAY", detail: 'no usable answer for "trivial_subject"' } });
  assert.deepEqual(missingResult, { error: { code: "PUT-GATEWAY", detail: 'no usable answer for "restates_or_echoes"' } });
});

test("a probability outside 0 to 1 decides nothing", async (t) => {
  // Arrange
  const fake = await gateway(json(200, { answers: [{ type: "predicate", name: "trivial_subject", probability: 97 }, { type: "predicate", name: "restates_or_echoes", probability: 0.1 }] }));
  t.after(fake.close);

  // Act
  const result = await judge({ url: fake.url, token: "tok", model: "m", input: "x", timeoutMs: 2000 });

  // Assert
  assert.deepEqual(result, { error: { code: "PUT-GATEWAY", detail: 'no usable answer for "trivial_subject"' } });
});

test("a refusal is reported by its status and error code, never in the gateway's own words", async (t) => {
  // Arrange: one gateway quotes the key in its message, the others put a sentence or a key where the code belongs
  const quoting = await gateway(json(401, { error: { message: "Invalid API key: key-that-must-not-show", type: "authentication_error" } }));
  const sentence = await gateway(json(403, { error: { code: "the key key-that-must-not-show is not allowed", type: 7 } }));
  const echoing = await gateway(json(403, { error: { code: "Ab12Cd34Ef56", type: "keywordsonly" } }));
  t.after(quoting.close);
  t.after(sentence.close);
  t.after(echoing.close);

  // Act
  const quoted = await judge({ url: quoting.url, token: "key-that-must-not-show", model: "m", input: "x", timeoutMs: 2000 });
  const written = await judge({ url: sentence.url, token: "key-that-must-not-show", model: "m", input: "x", timeoutMs: 2000 });
  const echoed = await judge({ url: echoing.url, token: "keywordsonly", model: "m", input: "x", timeoutMs: 2000 });

  // Assert
  assert.deepEqual(echoed, { error: { code: "PUT-GATEWAY", detail: "HTTP 403" } });
  assert.deepEqual(quoted, { error: { code: "PUT-GATEWAY", detail: "HTTP 401, authentication_error" } });
  assert.deepEqual(written, { error: { code: "PUT-GATEWAY", detail: "HTTP 403" } });
});

test("a server error with a body that is not JSON is reported by its status", async (t) => {
  // Arrange
  const fake = await gateway((response) => {
    response.writeHead(500);
    response.end("upstream exploded");
  });
  t.after(fake.close);

  // Act
  const result = await judge({ url: fake.url, token: "tok", model: "m", input: "x", timeoutMs: 2000 });

  // Assert
  assert.deepEqual(result, { error: { code: "PUT-GATEWAY", detail: "HTTP 500" } });
});

test("a gateway that does not answer in time is reported as a timeout", async (t) => {
  // Arrange: the gateway accepts the request and never responds
  const fake = await gateway(() => {});
  t.after(() => fake.close());

  // Act
  const result = await judge({ url: fake.url, token: "tok", model: "m", input: "x", timeoutMs: 100 });

  // Assert
  assert.deepEqual(result, { error: { code: "PUT-TIMEOUT", detail: "no answer within 100 ms" } });
});

test("an unreachable gateway is reported by its error code, not thrown", async () => {
  // Arrange: a local port that has just stopped listening
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/v1/decisions`;
  await new Promise((resolve) => server.close(resolve));

  // Act
  const result = await judge({ url, token: "tok", model: "m", input: "x", timeoutMs: 2000 });

  // Assert: the error code alone, never the runtime's own wording
  assert.deepEqual(result, { error: { code: "PUT-GATEWAY", detail: "request failed (ECONNREFUSED)" } });
});

test("a redirect is refused, so the files are not forwarded to another address", async (t) => {
  // Arrange: a gateway that redirects the request to a second server
  const second = await gateway(json(200, { answers: [{ type: "predicate", name: "trivial_subject", probability: 0.99 }, { type: "predicate", name: "restates_or_echoes", probability: 0.99 }] }));
  const first = await gateway((response) => {
    response.writeHead(307, { location: second.url });
    response.end();
  });
  t.after(first.close);
  t.after(second.close);

  // Act
  const result = await judge({ url: first.url, token: "tok", model: "m", input: "x", timeoutMs: 2000 });

  // Assert
  assert.equal(result.error.code, "PUT-GATEWAY");
  assert.equal(second.requests.length, 0);
});

test("two answers to the same question decide nothing", async (t) => {
  // Arrange: a high score followed by a refusal for the same question
  const fake = await gateway(json(200, { answers: [{ type: "predicate", name: "trivial_subject", probability: 0.99 }, { type: "refusal", name: "trivial_subject" }, { type: "predicate", name: "restates_or_echoes", probability: 0.1 }] }));
  t.after(fake.close);

  // Act
  const result = await judge({ url: fake.url, token: "tok", model: "m", input: "x", timeoutMs: 2000 });

  // Assert
  assert.deepEqual(result, { error: { code: "PUT-GATEWAY", detail: 'no usable answer for "trivial_subject"' } });
});

test("an answer larger than any real one is refused, whether or not the gateway declares its length", async (t) => {
  // Arrange: 120,000 bytes sent with a declared length, and the same sent in pieces with none
  const declared = await gateway((response) => {
    response.writeHead(200, { "content-type": "application/json", "content-length": "120000" });
    response.end("x".repeat(120000));
  });
  const undeclared = await gateway((response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.write("x".repeat(60000));
    response.end("x".repeat(60000));
  });
  t.after(declared.close);
  t.after(undeclared.close);

  // Act
  const declaredResult = await judge({ url: declared.url, token: "tok", model: "m", input: "x", timeoutMs: 2000 });
  const undeclaredResult = await judge({ url: undeclared.url, token: "tok", model: "m", input: "x", timeoutMs: 2000 });

  // Assert
  assert.deepEqual(declaredResult, { error: { code: "PUT-GATEWAY", detail: "the answer was too large" } });
  assert.deepEqual(undeclaredResult, { error: { code: "PUT-GATEWAY", detail: "the answer was too large" } });
});

test("stored scores count only when both questions have a probability", () => {
  // Arrange
  const complete = { trivial_subject: 0.97, restates_or_echoes: 0.1 };
  const oneMissing = { trivial_subject: 0.97 };
  const outOfRange = { trivial_subject: 97, restates_or_echoes: 0.1 };

  // Act
  const results = [complete, oneMissing, outOfRange, null].map(validScores);

  // Assert
  assert.deepEqual(results, [true, false, false, false]);
});

test("a gateway error never repeats the key or a password in the gateway address", async () => {
  // Arrange: a key pasted with a line break inside, and a local address that carries a password
  const brokenKey = ["keyhead", "keytail"].join("\n");
  const addressWithPassword = ["http://user", "hidden-word@127.0.0.1:9/v1/decisions"].join(":");

  // Act
  const badKey = await judge({ url: "http://127.0.0.1:9/v1/decisions", token: brokenKey, model: "m", input: "x", timeoutMs: 2000 });
  const badAddress = await judge({ url: addressWithPassword, token: "plain", model: "m", input: "x", timeoutMs: 2000 });
  const notAnAddress = await judge({ url: "not a url", token: "plain", model: "m", input: "x", timeoutMs: 2000 });

  // Assert
  assert.deepEqual(badKey, { error: { code: "PUT-GATEWAY", detail: "the gateway key holds a line break or another control character; set it again" } });
  assert.deepEqual(badAddress, { error: { code: "PUT-GATEWAY", detail: "the gateway address must not carry a user name or password" } });
  assert.deepEqual(notAnAddress, { error: { code: "PUT-GATEWAY", detail: "the gateway address is not a URL" } });
});

test("a key the runtime cannot put in a header is reported without its text", async () => {
  // Arrange: a character outside the range a header may hold, which fetch refuses with its own message
  const token = "key-with-\u{1F511}-inside";

  // Act
  const result = await judge({ url: "http://127.0.0.1:9/v1/decisions", token, model: "m", input: "x", timeoutMs: 2000 });

  // Assert
  assert.deepEqual(result, { error: { code: "PUT-GATEWAY", detail: "request failed before an answer arrived" } });
});
