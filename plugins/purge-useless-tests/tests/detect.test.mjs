import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findSubject, hasTestCase, isTestPath, matchesGlob, subjectBaseName } from "../lib/detect.mjs";

/** Creates a throwaway project with the given files (path to contents). */
function project(files) {
  const root = mkdtempSync(join(tmpdir(), "put-detect-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

test("recognises test files of TypeScript, Python, Go, Java and Ruby by their path", () => {
  // Arrange
  const paths = ["src/isBoolean.test.ts", "pkg/test_parser.py", "pkg/parser_test.go", "src/test/java/ParserTest.java", "spec/parser_spec.rb", "src/__tests__/a.ts"];

  // Act
  const results = paths.map(isTestPath);

  // Assert
  assert.deepEqual(results, [true, true, true, true, true, true]);
});

test("does not take source files with test-like letters in their name for tests", () => {
  // Arrange
  const paths = ["src/latest.ts", "src/contest.py", "src/inspector.rb", "src/isBoolean.ts"];

  // Act
  const results = paths.map(isTestPath);

  // Assert
  assert.deepEqual(results, [false, false, false, false]);
});

test("keep globs match whole paths with **, * and ?", () => {
  // Arrange / Act / Assert
  assert.equal(matchesGlob("test/contract/**", "test/contract/api/users.test.ts"), true);
  assert.equal(matchesGlob("**/*.contract.test.ts", "a.contract.test.ts"), true);
  assert.equal(matchesGlob("src/*.test.ts", "src/deep/a.test.ts"), false);
  assert.equal(matchesGlob("src/a?.test.ts", "src/ab.test.ts"), true);
  assert.equal(matchesGlob("src/a.test.ts", "src/axtest.ts"), false);
});

test("a fixture without any test case is not treated as a test", () => {
  // Arrange
  const fixture = 'export const users = [{ id: 1, name: "Ada" }];\nexport const isSlug = (value) => /^[a-z-]+$/.test(value);\n';
  const withCases = ['test("x", () => {})', "it.each([1])('x', () => {})", "def test_parse():\n    pass", "func TestParse(t *testing.T) {}", "@Test\nvoid parses() {}", "#[test]\nfn parses() {}", 'it "parses" do\nend'];

  // Act
  const fixtureResult = hasTestCase(fixture);
  const caseResults = withCases.map(hasTestCase);

  // Assert
  assert.equal(fixtureResult, false);
  assert.deepEqual(caseResults, [true, true, true, true, true, true, true]);
});

test("derives the subject's name from each language's test file name", () => {
  // Arrange
  const names = ["isBoolean.test.ts", "test_parser.py", "parser_test.go", "ParserTest.java", "parser_spec.rb", "non-nullable.spec.tsx"];

  // Act
  const bases = names.map(subjectBaseName);

  // Assert
  assert.deepEqual(bases, ["isBoolean", "parser", "parser", "Parser", "parser", "non-nullable"]);
});

test("uses the file named by the test's relative import as the subject", () => {
  // Arrange
  const root = project({
    "src/isBoolean.ts": "export const isBoolean = (v) => typeof v === 'boolean';\n",
    "test/isBoolean.test.ts": "import { isBoolean } from '../src/isBoolean';\ntest('x', () => {});\n",
    "test/isBoolean.ts": "// a decoy next to the test\n",
  });

  // Act
  const subject = findSubject(root, "test/isBoolean.test.ts", "import { isBoolean } from '../src/isBoolean';", []);

  // Assert
  assert.deepEqual(subject, { status: "found", path: "src/isBoolean.ts", text: "export const isBoolean = (v) => typeof v === 'boolean';\n" });
});

test("keeps the test when it imports its subject from another package, even if a same-named file sits nearby", () => {
  // Arrange
  const root = project({
    "packages/a/src/flags.ts": "export const flags = {};\n",
    "packages/a/src/flags.test.ts": "import { flags } from '@acme/b/flags';\n",
    "packages/b/src/flags.ts": "export const flags = computeFlags();\n",
  });

  // Act
  const subject = findSubject(root, "packages/a/src/flags.test.ts", "import { flags } from '@acme/b/flags';", []);

  // Assert
  assert.deepEqual(subject, { status: "ambiguous" });
});

test("finds the subject in the same directory, then in the mirrored source directory", () => {
  // Arrange
  const root = project({
    "pkg/parser.go": "package pkg\n",
    "pkg/parser_test.go": "package pkg\n",
    "src/retry.js": "export function retry() {}\n",
    "tests/retry.test.js": "test('x', () => {});\n",
  });

  // Act
  const sameDirectory = findSubject(root, "pkg/parser_test.go", "package pkg\nfunc TestParse(t *testing.T) {}", []);
  const mirrored = findSubject(root, "tests/retry.test.js", "test('x', () => {});", []);

  // Assert
  assert.equal(sameDirectory.path, "pkg/parser.go");
  assert.equal(mirrored.path, "src/retry.js");
});

test("keeps the test when two files could be its subject or none can be found", () => {
  // Arrange
  const root = project({
    "src/format.ts": "export const a = 1;\n",
    "lib/format.ts": "export const b = 2;\n",
    "tests/format.test.ts": "test('x', () => {});\n",
    "tests/orphan.test.ts": "test('x', () => {});\n",
  });

  // Act
  const twoMatches = findSubject(root, "tests/format.test.ts", "test('x', () => {});", []);
  const noMatch = findSubject(root, "tests/orphan.test.ts", "test('x', () => {});", []);

  // Assert
  assert.deepEqual(twoMatches, { status: "ambiguous" });
  assert.deepEqual(noMatch, { status: "none" });
});

test("falls back to a file the agent wrote this session only for a distinctive name", () => {
  // Arrange
  const root = project({
    "app/services/invoiceTotals.ts": "export const total = 1;\n",
    "app/services/utils.ts": "export const u = 1;\n",
    "checks/invoiceTotals.test.ts": "",
    "checks/utils.test.ts": "",
  });
  const sessionPaths = ["app/services/invoiceTotals.ts", "app/services/utils.ts"];

  // Act
  const distinctive = findSubject(root, "checks/invoiceTotals.test.ts", "test('x', () => {});", sessionPaths);
  const generic = findSubject(root, "checks/utils.test.ts", "test('x', () => {});", sessionPaths);

  // Assert
  assert.equal(distinctive.path, "app/services/invoiceTotals.ts");
  assert.deepEqual(generic, { status: "none" });
});

test("a directory with the subject's name is not read as a file", () => {
  // Arrange: the common foo/index.ts layout beside foo.test.ts
  const root = project({ "src/foo/index.ts": "export const x = 1;\n", "src/foo.test.ts": "" });

  // Act
  const subject = findSubject(root, "src/foo.test.ts", 'import { x } from "./foo";', []);

  // Assert
  assert.deepEqual(subject, { status: "none" });
});

test("data, secret and hidden files are never sent as the code under test", () => {
  // Arrange
  const root = project({
    "src/secrets.json": '{"token":"abc"}\n',
    "src/secrets.test.ts": "",
    ".env": "API_KEY=secret\n",
    ".env.test.js": "",
  });

  // Act
  const dataFile = findSubject(root, "src/secrets.test.ts", "test('x', () => {});", []);
  const hiddenFile = findSubject(root, ".env.test.js", "test('x', () => {});", []);

  // Assert
  assert.deepEqual(dataFile, { status: "none" });
  assert.deepEqual(hiddenFile, { status: "none" });
});

test("a link that leads outside the project is never followed for the code under test", () => {
  // Arrange: a linked file and a linked directory, both pointing outside the project
  const outside = project({ "config.ts": "export const awsSecret = 'XYZ';\n" });
  const root = project({ "src/config.test.ts": "", "pkg/config.test.ts": "" });
  symlinkSync(join(outside, "config.ts"), join(root, "src/config.ts"));
  symlinkSync(outside, join(root, "lib"));

  // Act
  const linkedFile = findSubject(root, "src/config.test.ts", "import { awsSecret } from './config';", []);
  const linkedDirectory = findSubject(root, "pkg/config.test.ts", "import { awsSecret } from '../lib/config';", []);

  // Assert
  assert.deepEqual(linkedFile, { status: "none" });
  assert.deepEqual(linkedDirectory, { status: "none" });
});

test("a helper under tests/ is never judged against itself", () => {
  // Arrange
  const root = project({ "tests/helpers.ts": "export function setup() { it('x', () => {}); }\n" });

  // Act
  const subject = findSubject(root, "tests/helpers.ts", "export function setup() { it('x', () => {}); }", []);

  // Assert
  assert.deepEqual(subject, { status: "none" });
});

test("an import that names the file with its extension gets exactly that file", () => {
  // Arrange: a source file and its compiled copy side by side
  const root = project({ "src/foo.ts": "export const from = 'ts';\n", "src/foo.js": "export const from = 'js';\n", "src/foo.test.ts": "" });

  // Act
  const subject = findSubject(root, "src/foo.test.ts", "import { from } from './foo.js';", []);

  // Assert
  assert.equal(subject.path, "src/foo.js");
});

test("a test that imports other files by path, none of them its namesake, gets no guessed subject", () => {
  // Arrange: tests/foo.test.ts only imports ../src/bar, while src/foo.ts exists
  const root = project({ "src/foo.ts": "export const a = 1;\n", "src/bar.ts": "export const b = 2;\n", "tests/foo.test.ts": "" });

  // Act
  const subject = findSubject(root, "tests/foo.test.ts", "import { b } from '../src/bar';", []);

  // Assert
  assert.deepEqual(subject, { status: "none" });
});

test("keep globs written as ./dir/** or dir/ protect the directory", () => {
  // Arrange / Act / Assert
  assert.equal(matchesGlob("./tests/**", "tests/helpers.ts"), true);
  assert.equal(matchesGlob("tests/", "tests/deep/helpers.ts"), true);
});
