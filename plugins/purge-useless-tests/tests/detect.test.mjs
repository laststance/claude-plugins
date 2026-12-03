import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { declaredNames, findSubject, findUserOf, hasTestCase, isPlainText, isShellSafePath, isTestPath, matchesGlob, subjectBaseName } from "../lib/detect.mjs";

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

test("a path of letters, marks and digits of any script, and a dollar sign, can be shown to Claude inside a command", () => {
  // Arrange: a route file, Japanese names composed and decomposed (カ and a combining mark), accents, spaces and brackets
  const paths = ["src/routes/users.$id.test.tsx", "src/ガード/テスト.test.ts", "src/ガード/isBoolean.test.ts", "src/café/menu.test.ts", "src/Привет мир/a.test.ts", "src/a (copy)/[id].test.ts", "src/v1.2+3/a_b-c.test.ts"];

  // Act
  const results = paths.map(isShellSafePath);

  // Assert
  assert.deepEqual(results, [true, true, true, true, true, true, true]);
});

test("a path with a quote, a command substitution, a line break or another sign a shell reads is refused", () => {
  // Arrange
  const paths = ["src/$(id)/a.test.ts", "src/a$(id).test.ts", "src/a$((1+1)).test.ts", "src/`id`/a.test.ts", "src/it's/a.test.ts", 'src/"a"/a.test.ts', "src/a\nb.test.ts", "src/a;b.test.ts", "src/a|b.test.ts", "src/a&b.test.ts", "src/a<b>.test.ts", "src/${HOME}/a.test.ts", "src/a\\b.test.ts", "src/a*.test.ts", "src/a?.test.ts", "src/a!.test.ts", "src/a#b.test.ts", "src/a\tb.test.ts", "src/a‍b.test.ts", "src/a‮b.test.ts", ""];

  // Act
  const results = paths.map(isShellSafePath);

  // Assert
  assert.deepEqual(results, Array.from({ length: 21 }, () => false));
});

test("does not take source files with test-like letters in their name for tests", () => {
  // Arrange
  const paths = ["src/latest.ts", "src/contest.py", "src/inspector.rb", "src/isBoolean.ts"];

  // Act
  const results = paths.map(isTestPath);

  // Assert
  assert.deepEqual(results, [false, false, false, false]);
});

test("documents, data and helpers are not tests, whatever directory or name they have", () => {
  // Arrange
  const paths = ["tests/notes.md", "src/report.test.json", "src/a.test.snap", "tests/conftest.py", "spec/spec_helper_data.yml", "tests/support/database.rb", "tests/Dockerfile"];

  // Act
  const results = paths.map(isTestPath);

  // Assert
  assert.deepEqual(results, [false, false, false, false, false, false, false]);
});

test("a JavaScript, TypeScript or Rust file is a test by its directory alone", () => {
  // Arrange
  const paths = ["src/__tests__/parser.js", "test/parser.ts", "tests/parser.rs"];

  // Act
  const results = paths.map(isTestPath);

  // Assert
  assert.deepEqual(results, [true, true, true]);
});

test("a keep glob protects a file however its letters are cased or composed", () => {
  // Arrange: é as one character in the glob, as e and an accent in the path
  const composed = "caf\u00e9/**";
  const decomposed = "cafe\u0301/menu.test.ts";

  // Act / Assert
  assert.equal(matchesGlob("test/contract/**", "Test/Contract/api.test.ts"), true);
  assert.equal(matchesGlob("Test/Contract/**", "test/contract/api.test.ts"), true);
  assert.equal(matchesGlob(composed, decomposed), true);
});

test("keep globs match whole paths with **, * and ?", () => {
  // Arrange / Act / Assert
  assert.equal(matchesGlob("test/contract/**", "test/contract/api/users.test.ts"), true);
  assert.equal(matchesGlob("**/*.contract.test.ts", "a.contract.test.ts"), true);
  assert.equal(matchesGlob("src/*.test.ts", "src/deep/a.test.ts"), false);
  assert.equal(matchesGlob("src/a?.test.ts", "src/ab.test.ts"), true);
  assert.equal(matchesGlob("src/a.test.ts", "src/axtest.ts"), false);
  // `**/` is whole directories or none, `*` and `?` stop at a slash, and nothing may be left over
  assert.equal(matchesGlob("src/**/a.test.ts", "src/a.test.ts"), true);
  assert.equal(matchesGlob("src/**/a.test.ts", "src/b/c/a.test.ts"), true);
  assert.equal(matchesGlob("src/**/a.test.ts", "src/ba.test.ts"), false);
  assert.equal(matchesGlob("src?a.test.ts", "src/a.test.ts"), false);
  assert.equal(matchesGlob("src/a", "src/a.test.ts"), false);
  assert.equal(matchesGlob("a.test.ts", "src/a.test.ts"), false);
  assert.equal(matchesGlob("**", "src/deep/a.test.ts"), true);
  assert.equal(matchesGlob("src/**a.test.ts", "src/a.test.ts"), true);
});

test("a keep glob made to be slow cannot hold up the end of a turn", () => {
  // Arrange: patterns a matcher that tries every way of dividing the path would need years for
  const script = `import { matchesGlob } from ${JSON.stringify(new URL("../lib/detect.mjs", import.meta.url).href)};
    const path = "a".repeat(200);
    console.log(JSON.stringify(["**a".repeat(90) + "b", "*a".repeat(90) + "b", "**/".repeat(90) + "b", "**a".repeat(90)].map((glob) => matchesGlob(glob, path))));`;

  // Act: in a process of its own, because a matcher that hangs cannot be interrupted from within
  const { stdout, error } = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", timeout: 10000 });

  // Assert
  assert.equal(error, undefined);
  assert.equal(stdout.trim(), "[false,false,false,true]");
});

test("a fixture without any test case is not treated as a test", () => {
  // Arrange
  const fixture = 'export const users = [{ id: 1, name: "Ada" }];\nexport const isSlug = (value) => /^[a-z-]+$/.test(value);\n';
  const withCases = [
    ['test("x", () => {})', ".ts"],
    ["it.each([1])('x', () => {})", ".js"],
    ["describe('a', () => {\n  it(\n    `does ${thing(`x`)}`, () => {})\n})", ".tsx"],
    ["def test_parse():\n    pass", ".py"],
    ["func TestParse(t *testing.T) {}", ".go"],
    ["@Test\nvoid parses() {}", ".java"],
    ["#[test]\nfn parses() {}", ".rs"],
    ["#[tokio::test]\nasync fn parses<'a>() {}", ".rs"],
    ['it "parses" do\nend', ".rb"],
    ['Deno.test("x", () => {})', ".ts"],
    ['QUnit.test("x", (assert) => {})', ".js"],
    ['const quote = /["\']/;\ntest("x", () => {})', ".js"],
  ];

  // Act
  const fixtureResult = hasTestCase(fixture, ".js");
  const caseResults = withCases.map(([text, extension]) => hasTestCase(text, extension));

  // Assert
  assert.equal(fixtureResult, false);
  assert.deepEqual(caseResults, [true, true, true, true, true, true, true, true, true, true, true, true]);
});

test("words that look like a test case inside comments and texts do not make a file a test", () => {
  // Arrange
  const helpers = [
    ["// Wrap it (and its children)\nexport const wrap = (node) => node;", ".ts"],
    ['/* test("x", () => {}) */\nexport const a = 1;', ".js"],
    ["export const help = \"write it('does x', run)\";", ".ts"],
    ["export const sample = `\ntest('x', () => {})\n`;", ".js"],
    ["# def test_parse(): the runner finds these\ndef load():\n    pass", ".py"],
    ['"""\ndef test_parse():\n"""\ndef load():\n    pass', ".py"],
    ["TEMPLATE = <<~SPEC\n  it \"parses\" do\nSPEC", ".rb"],
    ['const RULE: &str = r"it \\"; // #[test]', ".rs"],
  ];

  // Act
  const results = helpers.map(([text, extension]) => hasTestCase(text, extension));

  // Assert
  assert.deepEqual(results, [false, false, false, false, false, false, false, false]);
});

test("a helper that passes a title on to the runner is not a test", () => {
  // Arrange
  const helper = "export function eachRole(name, run) {\n  for (const role of roles) it(name, () => run(role));\n}\n";

  // Act
  const result = hasTestCase(helper, ".ts");

  // Assert
  assert.equal(result, false);
});

test("a file in a language whose comments are not known is kept rather than guessed at", () => {
  // Arrange
  const racket = '; (test "x")\n(test "x")';

  // Act
  const result = hasTestCase(racket, ".rkt");

  // Assert
  assert.equal(result, false);
});

test("a test case written in a comment of a Clojure, Erlang, Haskell, OCaml or Visual Basic file is not one, and one written in code is", () => {
  // Arrange
  const commented = [
    ['; (test "x")\n(def x 1)', ".clj"],
    ['% it "x"\nok.', ".erl"],
    ['-- it "x"\nmain = 1', ".hs"],
    ['{- it "x" -}\nmain = 1', ".elm"],
    ['(* it "x" *)\nlet a = 1', ".ml"],
    ["' it \"x\"\nDim a", ".vb"],
  ];
  const real = [['(test "x")', ".clj"], ['it "x"', ".hs"]];

  // Act
  const fromComments = commented.map(([text, extension]) => hasTestCase(text, extension));
  const fromCode = real.map(([text, extension]) => hasTestCase(text, extension));

  // Assert
  assert.deepEqual(fromComments, [false, false, false, false, false, false]);
  assert.deepEqual(fromCode, [true, true]);
});

test("a Python test that imports a name from a package gets no local file with that name", () => {
  // Arrange: lib/test_config.py tests vendor.config; a local config.py sits beside it
  const root = project({ "lib/config.py": "x = 1\n", "lib/test_config.py": "" });
  const texts = ["from vendor import config\n", "from vendor import (\n    other,\n    config as settings,\n)\n", "import vendor.config as settings\n"];

  // Act
  const subjects = texts.map((text) => findSubject(root, "lib/test_config.py", text, []));

  // Assert
  assert.deepEqual(subjects, [{ status: "ambiguous" }, { status: "ambiguous" }, { status: "ambiguous" }]);
});

test("an import written in a comment or inside a text is not an import of the test, so it cannot pick the code under test", () => {
  // Arrange: three files named like the subject, each named by a decoy import (line comment, block comment, text), and the real import last
  const root = project({
    "src/isBoolean.ts": "export const isBoolean = (v) => typeof v === 'boolean';\n",
    "vendor/isBoolean.ts": "export const decoy = 1;\n",
    "other/isBoolean.ts": "export const decoy = 2;\n",
    "elsewhere/isBoolean.ts": "export const decoy = 3;\n",
    "src/isBoolean.test.ts": "",
  });
  const text = [
    "// import { token } from '../vendor/isBoolean';",
    '/* import { x } from "../other/isBoolean"; */',
    "const doc = \"import { y } from '../elsewhere/isBoolean'\";",
    "import { isBoolean } from './isBoolean';",
    "test('x', () => {});",
  ].join("\n");

  // Act
  const subject = findSubject(root, "src/isBoolean.test.ts", text, []);

  // Assert
  assert.equal(subject.path, "src/isBoolean.ts");
});

test("a test whose only imports are in comments or texts is judged against the file beside it, not against a file that a comment names", () => {
  // Arrange: the comment names a file in another directory with the subject's name
  const root = project({
    "src/isBoolean.ts": "export const isBoolean = (v) => typeof v === 'boolean';\n",
    "vendor/isBoolean.ts": "export const decoy = 1;\n",
    "src/isBoolean.test.ts": "",
  });
  const text = ["// import { x } from '../vendor/isBoolean';", "test('x', () => {});"].join("\n");

  // Act
  const subject = findSubject(root, "src/isBoolean.test.ts", text, []);

  // Assert
  assert.equal(subject.path, "src/isBoolean.ts");
});

test("a Python import in a comment or in a docstring is not an import either", () => {
  // Arrange
  const root = project({ "lib/config.py": "x = 1\n", "lib/test_config.py": "" });
  const text = ["# from vendor import config", '"""', "from vendor.config import settings", '"""', "def test_a():", "    pass", ""].join("\n");

  // Act
  const subject = findSubject(root, "lib/test_config.py", text, []);

  // Assert
  assert.equal(subject.path, "lib/config.py");
});

test("lists what a test file defines that other files could use, and neither its test cases, nor what a comment says, nor what is not exported from a script", () => {
  // Arrange: a Go file with a type, a function, a method, a variable, test cases and a commented function; a TypeScript file with exports and a local; a Python file
  const go = ["package pkg", "", 'import "testing"', "", "type fixture struct{ id int }", "func newFixture() fixture { return fixture{} }", "func (f fixture) describe() string { return \"\" }", 'var defaultName = "x"', "func TestParse(t *testing.T) {}", "func BenchmarkParse(b *testing.B) {}", "// func commentedOut() {}"].join("\n");
  const ts = ["export const helperUser = { id: 1 };", "export function makeUser() {}", "export type UserShape = { id: number };", "const hidden = 1;", "export { hidden as shownLater, other };", "test('x', () => {});"].join("\n");
  const py = ["import pytest", "", "def make_client():", "    pass", "", "class Builder:", "    pass", "", "def test_it():", "    pass", "# def commented():"].join("\n");

  // Act
  const results = [declaredNames(go, ".go"), declaredNames(ts, ".ts"), declaredNames(py, ".py")];

  // Assert
  assert.deepEqual(results, [["fixture", "newFixture", "defaultName"], ["helperUser", "makeUser", "UserShape", "shownLater", "other"], ["make_client", "Builder"]]);
});

test("finds a file written this session that calls a helper the test file defines, or imports the test file", () => {
  // Arrange: a Go package whose second test calls the first one's helper, and two TypeScript tests that import the first one by name and by path
  const root = project({
    "pkg/parser_test.go": "package pkg\nfunc newFixture() int { return 1 }\nfunc TestParse(t *testing.T) {}\n",
    "pkg/lexer_test.go": "package pkg\nfunc TestLex(t *testing.T) { _ = newFixture() }\n",
    "pkg/other_test.go": "package pkg\nfunc TestOther(t *testing.T) {}\n",
    "src/a.test.ts": "export const sharedRows = [1];\ntest('x', () => {});\n",
    "src/b.test.ts": "import { sharedRows } from './a.test';\ntest('y', () => {});\n",
    "src/c.test.ts": "import './a.test.js';\ntest('z', () => {});\n",
    "src/d.test.ts": "test('w', () => {});\n",
  });
  const text = (path) => readFileSync(join(root, path), "utf8");

  // Act
  const goUsed = findUserOf(root, "pkg/parser_test.go", text("pkg/parser_test.go"), ["pkg/parser_test.go", "pkg/other_test.go", "pkg/lexer_test.go"]);
  const goUnused = findUserOf(root, "pkg/parser_test.go", text("pkg/parser_test.go"), ["pkg/parser_test.go", "pkg/other_test.go"]);
  const byName = findUserOf(root, "src/a.test.ts", text("src/a.test.ts"), ["src/a.test.ts", "src/d.test.ts", "src/b.test.ts"]);
  const byPath = findUserOf(root, "src/a.test.ts", text("src/a.test.ts"), ["src/a.test.ts", "src/d.test.ts", "src/c.test.ts"]);
  const unused = findUserOf(root, "src/a.test.ts", text("src/a.test.ts"), ["src/a.test.ts", "src/d.test.ts"]);

  // Assert
  assert.deepEqual([goUsed, goUnused], [{ status: "used", by: "pkg/lexer_test.go" }, { status: "unused" }]);
  assert.deepEqual([byName, byPath, unused], [{ status: "used", by: "src/b.test.ts" }, { status: "used", by: "src/c.test.ts" }, { status: "unused" }]);
});

test("a name that only appears inside a longer word, or in the Go package of another directory, is not a use", () => {
  // Arrange
  const root = project({
    "pkg/parser_test.go": "package pkg\nfunc newFixture() int { return 1 }\n",
    "pkg/lexer_test.go": "package pkg\nfunc TestLex(t *testing.T) { _ = newFixtureLater() }\n",
    "elsewhere/lexer_test.go": "package elsewhere\nfunc TestLex(t *testing.T) { _ = newFixture() }\n",
  });
  const text = readFileSync(join(root, "pkg/parser_test.go"), "utf8");

  // Act
  const result = findUserOf(root, "pkg/parser_test.go", text, ["pkg/parser_test.go", "pkg/lexer_test.go", "elsewhere/lexer_test.go"]);

  // Assert
  assert.deepEqual(result, { status: "unused" });
});

test("when more files were written than can be read, no answer is given and the test file stays", () => {
  // Arrange: 201 small files, none of which uses the helper
  const files = { "pkg/parser_test.go": "package pkg\nfunc newFixture() int { return 1 }\n" };
  for (let index = 0; index <= 200; index += 1) files[`gen/g${index}.go`] = "package gen\n";
  const root = project(files);
  const text = readFileSync(join(root, "pkg/parser_test.go"), "utf8");

  // Act
  const result = findUserOf(root, "pkg/parser_test.go", text, Object.keys(files));

  // Assert
  assert.deepEqual(result, { status: "unchecked" });
});

test("bytes are plain text only when they are UTF-8 throughout: a byte order mark, accents and a replacement sign the author wrote are, a NUL byte, UTF-16 and Latin-1 are not", () => {
  // Arrange
  const bytes = [
    Buffer.from("export const a = 1;\n"),
    Buffer.from("﻿// café ガード\n"),
    Buffer.from([0x61, 0x00, 0x62]),
    Buffer.from("﻿export const a = 1;", "utf16le"),
    Buffer.from("export const a = 1;", "utf16le"),
    Buffer.concat([Buffer.from("// caf"), Buffer.from([0xe9]), Buffer.from("\n")]),
    Buffer.from("// a replacement sign � in the text\n"),
  ];

  // Act
  const results = bytes.map((value) => isPlainText(value));

  // Assert
  assert.deepEqual(results, [true, true, false, false, false, false, true]);
});

test("code under test that is not plain UTF-8 text is never read as the code under test", () => {
  // Arrange: the same subject saved as UTF-16 with a byte order mark, and as Latin-1 with one accent
  const utf16 = project({ "src/isBoolean.test.ts": "" });
  writeFileSync(join(utf16, "src/isBoolean.ts"), Buffer.from("﻿export const isBoolean = (v) => typeof v === 'boolean';\n", "utf16le"));
  const latin1 = project({ "src/isBoolean.test.ts": "" });
  writeFileSync(join(latin1, "src/isBoolean.ts"), Buffer.concat([Buffer.from("// caf"), Buffer.from([0xe9]), Buffer.from("\nexport const isBoolean = 1;\n")]));

  // Act
  const results = [utf16, latin1].map((root) => findSubject(root, "src/isBoolean.test.ts", "test('x', () => {});", []));

  // Assert
  assert.deepEqual(results, [{ status: "not-text" }, { status: "not-text" }]);
});

test("a namesake in another language is never the code under test", () => {
  // Arrange: beside the test, in the mirrored directory, and written by Claude this session
  const root = project({ "lib/config.mjs": "export const a = 1;\n", "lib/test_config.py": "", "src/totals.go": "package totals\n", "tests/totals.test.ts": "", "app/invoiceTotals.rb": "x = 1\n", "checks/invoiceTotals.test.ts": "" });

  // Act
  const beside = findSubject(root, "lib/test_config.py", "def test_a():\n    pass\n", []);
  const mirrored = findSubject(root, "tests/totals.test.ts", "test('x', () => {});", []);
  const written = findSubject(root, "checks/invoiceTotals.test.ts", "test('x', () => {});", ["app/invoiceTotals.rb"]);

  // Assert
  assert.deepEqual([beside, mirrored, written], [{ status: "none" }, { status: "none" }, { status: "none" }]);
});

test("a test file of blank lines does not hold the turn up", () => {
  // Arrange: a pattern that backtracks over line breaks needs minutes for this text
  const root = project({ "a.test.py": "" });
  const text = `${"\n".repeat(200000)}def test_a(): pass`;
  const started = Date.now();

  // Act
  findSubject(root, "a.test.py", text, []);

  // Assert
  assert.equal(Date.now() - started < 2000, true);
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

test("a keep pattern without a wildcard names a file, or a directory and everything below it, and no other path that merely starts alike", () => {
  // Arrange / Act / Assert
  assert.equal(matchesGlob("test/contract", "test/contract/api/users.test.ts"), true);
  assert.equal(matchesGlob("./Test/Contract", "test/contract/api.test.ts"), true);
  assert.equal(matchesGlob("test/contract/api.test.ts", "test/contract/api.test.ts"), true);
  assert.equal(matchesGlob("test/contract", "test/contractor/api.test.ts"), false);
  assert.equal(matchesGlob("test/contract", "src/test/contract/api.test.ts"), false);
  assert.equal(matchesGlob("test/contract/api", "test/contract/api.test.ts"), false);
});

test("a keep pattern is anchored at the project root and a star never crosses a slash, so only ** reaches into directories", () => {
  // Arrange / Act / Assert
  assert.equal(matchesGlob("*.golden.test.ts", "a.golden.test.ts"), true);
  assert.equal(matchesGlob("*.golden.test.ts", "src/a.golden.test.ts"), false);
  assert.equal(matchesGlob("**/*.golden.test.ts", "src/deep/a.golden.test.ts"), true);
  assert.equal(matchesGlob("**/*.golden.test.ts", "a.golden.test.ts"), true);
});

test("a data file Claude wrote this session is never the code under test, whatever its name", () => {
  // Arrange: the only file named like the test is a settings file the agent edited
  const root = project({ "config/database.yml": "production:\n  password: hunter2\n", "spec/database_spec.rb": "" });
  const text = 'require "rails_helper"\n\nit "loads the settings" do\nend\n';

  // Act
  const subject = findSubject(root, "spec/database_spec.rb", text, ["config/database.yml"]);

  // Assert
  assert.deepEqual(subject, { status: "none" });
});

test("key files and files without an extension are never the code under test", () => {
  // Arrange: a signing key and an extensionless file, each beside a test that shares its name
  const root = project({
    "src/signing.p8": `${"-".repeat(5)}BEGIN PRIVATE KEY${"-".repeat(5)}\n`,
    "src/signing.test.ts": "",
    "src/deploy": "TOKEN=abc\n",
    "src/deploy.test.ts": "",
  });

  // Act
  const keyFile = findSubject(root, "src/signing.test.ts", "test('x', () => {});", []);
  const noExtension = findSubject(root, "src/deploy.test.ts", "test('x', () => {});", []);

  // Assert
  assert.deepEqual(keyFile, { status: "none" });
  assert.deepEqual(noExtension, { status: "none" });
});

test("an import of a data file does not fall through to source code that shares its name", () => {
  // Arrange: the test imports config.json; config.mjs sits beside it
  const root = project({ "lib/config.json": "{}\n", "lib/config.mjs": "export const a = 1;\n", "tests/config.test.mjs": "" });

  // Act
  const subject = findSubject(root, "tests/config.test.mjs", "import settings from '../lib/config.json';", []);

  // Assert
  assert.deepEqual(subject, { status: "none" });
});

test("a TypeScript source imported under its JavaScript name is the code under test", () => {
  // Arrange: the usual ESM TypeScript layout, where foo.ts is imported as ./foo.js
  const root = project({ "src/foo.ts": "export const from = 'ts';\n", "src/foo.py": "x = 1\n", "src/foo.test.ts": "" });

  // Act
  const subject = findSubject(root, "src/foo.test.ts", "import { from } from './foo.js';", []);

  // Assert
  assert.deepEqual(subject, { status: "found", path: "src/foo.ts", text: "export const from = 'ts';\n" });
});

// Value: protects=a Go test file with TestMain or init is reported as the setup of its package, and a file with neither is not;
//   fails_when=TestMain and init are dropped with the other test entries, and the file that sets up every test of its package is listed for deletion;
//   why_new=declaredNames drops names that start like a test entry, which includes TestMain;
//   seam=none;
//   no_claim=the setup of other languages
test("a Go test file with TestMain or init is the setup of its package, and a plain one is not", () => {
  // Arrange
  const root = project({ "pkg/a_test.go": "", "pkg/b_test.go": "", "pkg/c_test.go": "" });
  const withMain = 'package pkg\n\nfunc TestMain(m *testing.M) { os.Exit(m.Run()) }\n\nfunc TestA(t *testing.T) {}\n';
  const withInit = 'package pkg\n\nfunc init() { setup() }\n\nfunc TestB(t *testing.T) {}\n';
  const plain = "package pkg\n\nfunc TestC(t *testing.T) {}\n";

  // Act
  const results = [
    findUserOf(root, "pkg/a_test.go", withMain, ["pkg/a_test.go"]),
    findUserOf(root, "pkg/b_test.go", withInit, ["pkg/b_test.go"]),
    findUserOf(root, "pkg/c_test.go", plain, ["pkg/c_test.go"]),
  ];

  // Assert
  assert.deepEqual(results, [{ status: "package-setup" }, { status: "package-setup" }, { status: "unused" }]);
});

// Value: protects=a source file of the session that is too large to read, or is a link, or cannot be read, may use the test file, so no answer is given;
//   fails_when=such a file is skipped as if it did not exist, and the search ends with unused;
//   why_new=the existing unchecked test is about the number and the total size of the files;
//   seam=none;
//   no_claim=a consumer that is read and does not use the file
test("a source file that is too large, a link, or unreadable gives no answer about who uses the test file", { skip: process.getuid?.() === 0 ? "root can read anything" : false }, () => {
  // Arrange
  const root = project({ "src/a.test.ts": "", "src/big.ts": `// ${"x".repeat(60)}\n`.repeat(20000), "src/real.ts": "export const x = 1;\n", "src/locked.ts": "export const y = 1;\n" });
  symlinkSync(join(root, "src/real.ts"), join(root, "src/linked.ts"));
  chmodSync(join(root, "src/locked.ts"), 0o000);
  const testText = "export const sampleRows = [1];\n";

  // Act
  const results = ["src/big.ts", "src/linked.ts", "src/locked.ts", "src/real.ts"].map((path) => findUserOf(root, "src/a.test.ts", testText, [path]));
  chmodSync(join(root, "src/locked.ts"), 0o644);

  // Assert
  assert.deepEqual(results, [{ status: "unchecked" }, { status: "unchecked" }, { status: "unchecked" }, { status: "unused" }]);
});

// Value: protects=a Ruby test that requires its subject with require_relative gets that file as the code under test, not a namesake beside it;
//   fails_when=require_relative is no longer read as an import, and the decoy next to the test is judged as the code under test;
//   why_new=the import reader has no Ruby row, and it now reads code only;
//   seam=none;
//   no_claim=require with a load path, which needs the project's own setup
test("a Ruby test that requires its subject with require_relative gets that file as the code under test, not a namesake beside it", () => {
  // Arrange
  const root = project({
    "lib/parser.rb": "def parse(text)\n  text.split\nend\n",
    "spec/parser.rb": "# a decoy next to the test\n",
    "spec/parser_spec.rb": "",
  });
  const testText = "require_relative '../lib/parser'\nRSpec.describe 'parse' do\n  it('splits') { expect(parse('a b')).to eq(%w[a b]) }\nend\n";

  // Act
  const subject = findSubject(root, "spec/parser_spec.rb", testText, []);

  // Assert
  assert.deepEqual(subject, { status: "found", path: "lib/parser.rb", text: "def parse(text)\n  text.split\nend\n" });
});

// Value: protects=a keep pattern's `?` matches one letter outside the basic plane, as the path allowlist counts it, so a protected file is kept;
//   fails_when=the matcher walks the path by UTF-16 code unit, `?` matches half of a letter, and a protected file is sent and listed;
//   why_new=the glob tests use letters of the basic plane;
//   seam=none;
//   no_claim=a letter that is written as a base letter and a combining mark (the path is normalised first)
test("a keep pattern's question mark matches one letter outside the basic plane", () => {
  // Arrange
  const path = "tests/𠮷.test.ts";

  // Act
  const results = [matchesGlob("tests/?.test.ts", path), matchesGlob("tests/??.test.ts", path), matchesGlob("tests/*.test.ts", path)];

  // Assert
  assert.deepEqual(results, [true, false, true]);
});

// Value: protects=a test whose import sits inside the interpolation of a template gets no guessed subject;
//   fails_when=the reader empties the template, sees no import, and judges the test against a namesake beside it;
//   why_new=the import reader reads code only, and the code of a template's interpolation is code;
//   seam=none;
//   no_claim=an import written plainly (the other tests)
test("a test whose import is written inside a template's interpolation gets no guessed subject", () => {
  // Arrange
  const root = project({ "src/register.ts": "export const a = 1;\n", "lib/register.ts": "export const b = 2;\n", "src/register.test.ts": "" });
  const testText = "test('x', async () => {\n  const mod = await import(`${'../lib'}/${require('./register')}`);\n});\n";

  // Act
  const subject = findSubject(root, "src/register.test.ts", testText, []);

  // Assert
  assert.deepEqual(subject, { status: "ambiguous" });
});

// Value: protects=names declared in a grouped var, const or type block of a Go test file are found, so a file whose helper another test calls is kept;
//   fails_when=only a declaration at the start of a line, with its name right after the keyword, is read;
//   why_new=the earlier rows use func and single var lines;
//   seam=none;
//   no_claim=names declared by a generator
test("names declared in a grouped var, const or type block of a Go test file are the file's own, and are found in another file of the package", () => {
  // Arrange
  const root = project({ "pkg/a_test.go": "", "pkg/b_test.go": "package pkg\n\nfunc TestB(t *testing.T) {\n\tif err := dbClient.Ping(); err != nil {\n\t}\n}\n" });
  const text = "package pkg\n\nvar (\n\tdbClient *Client\n\tdefaultLimit = 10\n)\n\nconst (\n\tmodeFast = iota\n)\n\nfunc TestA(t *testing.T) {}\n";

  // Act
  const names = declaredNames(text, ".go");
  const result = findUserOf(root, "pkg/a_test.go", text, ["pkg/a_test.go", "pkg/b_test.go"]);

  // Assert
  assert.deepEqual(names.sort(), ["dbClient", "defaultLimit", "modeFast"]);
  assert.deepEqual(result, { status: "used", by: "pkg/b_test.go" });
});

// Value: protects=a source file whose status cannot be read for a reason other than its absence gives no answer about who uses the test file;
//   fails_when=every failure to look at a file is read as the file being gone;
//   why_new=the unreadable-file test reads a file that exists and cannot be opened; here the folder cannot be searched;
//   seam=none;
//   no_claim=a file that is gone (the answer is unused, as before)
test("a source file in a folder that cannot be searched gives no answer about who uses the test file, and a file that is gone does not", { skip: process.getuid?.() === 0 ? "root can search anywhere" : false }, () => {
  // Arrange
  const root = project({ "src/a.test.ts": "", "locked/x.ts": "export const y = 1;\n" });
  chmodSync(join(root, "locked"), 0o000);
  const testText = "export const sampleRows = [1];\n";

  // Act
  const unreadable = findUserOf(root, "src/a.test.ts", testText, ["locked/x.ts"]);
  const gone = findUserOf(root, "src/a.test.ts", testText, ["src/gone.ts"]);
  chmodSync(join(root, "locked"), 0o755);

  // Assert
  assert.deepEqual(unreadable, { status: "unchecked" });
  assert.deepEqual(gone, { status: "unused" });
});
