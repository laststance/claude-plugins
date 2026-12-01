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
  const texts = ["token".repeat(4800), `token${" ".repeat(24000)}`, "a://".repeat(6000), `password${":".repeat(24000)}`, "eyJ".repeat(8000)];
  const started = Date.now();

  // Act
  texts.forEach((text) => holdsCredential(text, ""));

  // Assert
  assert.equal(Date.now() - started < 2000, true);
});
