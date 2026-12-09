import assert from "node:assert/strict";
import { test } from "node:test";
import { holdsCredential } from "../lib/secrets.mjs";

/**
 * Builds a made-up sample from two parts.
 *
 * Written in parts so that this file holds nothing a credential scanner would stop a push for.
 */
const joined = (head, tail) => head + tail;

test("recognises the shapes services give their keys and tokens", () => {
  // Arrange
  const samples = [
    joined("-----BEGIN RSA ", "PRIVATE KEY-----"),
    joined("AK", "IAIOSFODNN7EXAMPLE"),
    joined("gh", `p_${"a1B2".repeat(9)}`),
    joined("github_", `pat_${"a1B2c3".repeat(5)}`),
    joined("gl", `pat-${"a1B2c3".repeat(4)}`),
    joined("np", `m_${"a1B2".repeat(9)}`),
    joined("xo", "xb-123456789012-abcdefghij"),
    joined("sk_", `live_${"a1B2".repeat(6)}`),
    joined("AI", `za${"a1B2c".repeat(7)}`),
    joined("vc", `k_${"a1B2".repeat(6)}`),
    joined("sk", `-ant-${"a1B2".repeat(8)}`),
    joined("ey", "JhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJl"),
    joined("postgres://app", ":hunter2hunter2@db.example/app"),
  ];

  // Act
  const results = samples.map((sample) => holdsCredential(`export const value = "${sample}";\n`, ""));

  // Assert
  assert.deepEqual(results, [true, true, true, true, true, true, true, true, true, true, true, true, true]);
});

test("recognises the key shapes of Hugging Face, Groq, xAI, Sentry and other providers, a webhook address, a Bearer token and a token in a link", () => {
  // Arrange
  const body = "a1B2".repeat(8);
  const samples = [
    joined("hf", `_${body}`),
    joined("gs", `k_${body}`),
    joined("xa", `i-${body}`),
    joined("tv", `ly-${body}`),
    joined("tv", `ly-dev-${body}`),
    joined("pp", `lx-${body}`),
    joined("r", `8_${body}`),
    joined("dop", `_v1_${body}`),
    joined("whs", `ec_${body}`),
    joined("sntr", `ys_${body}`),
    joined("lin", `_api_${body}`),
    joined("ntn", `_${body}`),
    joined("sb", `p_${body}`),
    joined("ph", `x_${body}`),
    joined("shp", `at_${body}`),
    joined("fig", `d_${body}`),
    joined("S", `G.${"a1B2".repeat(6)}.${"c3D4".repeat(6)}`),
    joined("re", `_${"a1B2".repeat(2)}_${"c3D4".repeat(5)}`),
    joined("ya", `29.${"a1B2".repeat(10)}`),
    joined("https://hooks.sl", `ack.com/services/T0AAAAAAA/B0BBBBBBB/${"a1B2".repeat(6)}`),
    joined("https://discord", `.com/api/webhooks/123456789/${"a1B2".repeat(6)}`),
    joined("Bear", `er ${"a1B2".repeat(6)}`),
    joined("bear", `er ${"a1B2".repeat(6)}`),
    joined("Bear", `er ${"AbCd".repeat(6)}`),
    joined("https://example.com/callback?acc", `ess_token=${"a1B2".repeat(6)}`),
    joined("https://example.com/callback?x=1&api", `_key=${"a1B2".repeat(6)}`),
    joined("-----BEGIN PGP ", "PRIVATE KEY BLOCK-----"),
  ];

  // Act
  const results = samples.map((sample) => holdsCredential(`const value = "${sample}";\n`, ""));

  // Assert
  assert.deepEqual(results, Array.from({ length: 27 }, () => true));
});

test("recognises a value assigned to a variable named like a secret in a shell command or an env file, quoted or not", () => {
  // Arrange
  const value = "a1B2".repeat(5);
  const lines = [`API_TOKEN=${value}`, `export GITHUB_TOKEN='${value}'`, `DB_PASSWORD="${value}"`, `APP_SECRET=${value} node app.js`, `curl -H "x" && CLIENT_SECRET=${value};`, `STRIPE_API_KEY=${value}\nOTHER=1`];

  // Act
  const results = lines.map((line) => holdsCredential(line, ""));

  // Assert
  assert.deepEqual(results, [true, true, true, true, true, true]);
});

test("recognises a Basic credential by decoding it, even when it is letters alone", () => {
  // Arrange: base64 of user:hunter2, of b:abga (letters alone), of a word with no colon, and a word of prose
  const credentials = ["dXNlcjpodW50ZXIy", "YjphYmdh", "YWJjZGVm", "auth"];

  // Act
  const results = credentials.map((credential) => holdsCredential(`curl -H "Authorization: Basic ${credential}" https://api.example.com`, ""));

  // Assert
  assert.deepEqual(results, [true, true, false, false]);
});

test("recognises a PGP private key block and a named secret whose quoted value has spaces", () => {
  // Arrange
  const lines = [joined("-----BEGIN PGP ", "PRIVATE KEY BLOCK-----\n"), 'const password = "correct horse battery staple";', "passphrase: 'my long pass phrase here'", `"client_secret": "two words and more"`];

  // Act
  const results = lines.map((line) => holdsCredential(line, ""));

  // Assert
  assert.deepEqual(results, [true, true, true, true]);
});

test("values that are placeholders, references, page tokens, plain words or prose are not taken for a credential", () => {
  // Arrange
  const value = "a1B2".repeat(5);
  const lines = [
    `NEXT_PAGE_TOKEN=${value}`,
    "POSTGRES_PASSWORD=postgres",
    "API_KEY=$API_KEY",
    "API_KEY=${API_KEY}",
    "Authorization: Bearer ${token}",
    "Authorization: Bearer your-token-here-please",
    "// send Authorization: Bearer <token> with every request",
    `https://example.com/list?page_token=${value}`,
    'const label = "Enter your password here";',
    'const message = "The token expires after an hour";',
    "const xaiModel = 'grok-2'; const hfRepo = 'org/model';",
  ];

  // Act
  const results = lines.map((line) => holdsCredential(line, ""));

  // Assert
  assert.deepEqual(results, Array.from({ length: 11 }, () => false));
});

test("recognises a secret by the name it is given", () => {
  // Arrange
  const value = joined("correct-horse", "-battery");
  const lines = [`const API_KEY = "${value}";`, `password: '${value}',`, `const token: string = \`${value}\`;`, `"client_secret": "${value}"`, `DB_PASSWD = "${value}"`, `private_key="${value}"`];

  // Act
  const results = lines.map((line) => holdsCredential(line, ""));

  // Assert
  assert.deepEqual(results, [true, true, true, true, true, true]);
});

test("recognises the configured gateway key wherever it stands", () => {
  // Arrange
  const key = "my-own-gateway-key";

  // Act
  const result = holdsCredential("const value = read('my-own-gateway-key');\n", key);

  // Assert
  assert.equal(result, true);
});

test("ordinary code that only talks about tokens and passwords is not taken for a credential", () => {
  // Arrange
  const lines = [
    "const token = readToken();",
    "export function isPasswordValid(password: string): boolean { return password.length >= 12; }",
    "expect(tokenize('a b')).toEqual(['a', 'b']);",
    'if (token === "") return null;',
    "const secretSanta = people[0];",
  ];

  // Act
  const results = lines.map((line) => holdsCredential(line, ""));

  // Assert
  assert.deepEqual(results, [false, false, false, false, false]);
});

test("an empty gateway key matches nothing", () => {
  // Arrange
  const text = "export const a = 1;\n";

  // Act
  const result = holdsCredential(text, "");

  // Assert
  assert.equal(result, false);
});

test("text built to make a pattern backtrack is answered at once", () => {
  // Arrange
  const texts = [
    "token".repeat(4800),
    `token${" ".repeat(24000)}`,
    "a://".repeat(6000),
    `password${":".repeat(24000)}`,
    "eyJ".repeat(8000),
    "Bearer ".repeat(3400),
    `Bearer ${"a".repeat(24000)}`,
    joined("?token", "=").repeat(3400),
    joined("?token", `=${"a".repeat(24000)}`),
    joined("API_TOKEN", "=").repeat(2400),
    joined("API_TOKEN", `=${"a".repeat(24000)}`),
    `Authorization: Basic ${"A".repeat(24000)}`,
    "Authorization: Basic ".repeat(1100),
    "hf_".repeat(8000),
    "sntrys_".repeat(3400),
    `password = "${"a ".repeat(12000)}`,
  ];
  const started = Date.now();

  // Act
  texts.forEach((text) => holdsCredential(text, ""));

  // Assert
  assert.equal(Date.now() - started < 2000, true);
});

// Value: protects=a Basic credential in a JavaScript header object or in JSON is found, as the raw header line is;
//   fails_when=the pattern needs the colon to follow the word Authorization directly, and the opening quote of the value or the closing quote of the name hides it;
//   why_new=the only test writes the header as a raw line;
//   seam=none;
//   no_claim=a credential built at run time (btoa of two variables), which has no literal to find
test("recognises a Basic credential in a header object, in JSON and in a template, and not one that decodes to a word", () => {
  // Arrange: user:hunter2 in an object, in JSON with a quoted name, in a template literal and in a call with a quoted name and a colon; and a word with no colon
  const texts = [
    "const headers = { Authorization: 'Basic dXNlcjpodW50ZXIy' };",
    '{"Authorization": "Basic dXNlcjpodW50ZXIy"}',
    "fetch(url, { headers: { 'Authorization': `Basic dXNlcjpodW50ZXIy` } });",
    'headers = {"authorization" : "Basic dXNlcjpodW50ZXIy"}',
    '{"Authorization": "Basic YWJjZGVm"}',
  ];

  // Act
  const results = texts.map((text) => holdsCredential(text, ""));

  // Assert
  assert.deepEqual(results, [true, true, true, true, false]);
});

// Value: protects=a Basic credential given to headers.set with a comma, and one whose password is not ASCII, are found;
//   fails_when=the header name must be followed by a colon or an equals sign, or the decoded value must be printable ASCII;
//   why_new=the earlier rows are raw lines, objects and JSON, with ASCII passwords;
//   seam=none;
//   no_claim=a credential built at run time
test("recognises a Basic credential given with a comma, as in headers.set, and one with a password that is not ASCII", () => {
  // Arrange: user:hunter2 with a comma, and "user:pässwörd" (UTF-8), in two header forms
  const texts = [
    "headers.set('Authorization', 'Basic dXNlcjpodW50ZXIy');",
    'const headers = { Authorization: "Basic dXNlcjpww6Rzc3fDtnJk" };',
    "curl -H 'Authorization: Basic dXNlcjpww6Rzc3fDtnJk' https://api.example.com",
  ];

  // Act
  const results = texts.map((text) => holdsCredential(text, ""));

  // Assert
  assert.deepEqual(results, [true, true, true]);
});
