import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChunks, parsePatch, unapplyChunks } from "../codex/patch.mjs";

/** A patch from its lines, as Codex sends it in `tool_input.command`. */
const patch = (...lines) => ["*** Begin Patch", ...lines, "*** End Patch"].join("\n");

test("a new file's content is every added line followed by a newline, and an added empty line stays empty", () => {
  // Arrange
  const text = patch("*** Add File: src/a.test.ts", "+first", "+", "+  third");

  // Act
  const parsed = parsePatch(text);

  // Assert
  assert.deepEqual(parsed, { operations: [{ kind: "add", path: "src/a.test.ts", content: "first\n\n  third\n" }] });
});

test("a patch with an add, an update and a delete is read into three operations in patch order", () => {
  // Arrange
  const text = patch(
    "*** Add File: new.txt",
    "+hello",
    "*** Update File: old.txt",
    "@@ function run() {",
    " keep",
    "-before",
    "+after",
    "*** Delete File: gone.txt",
  );

  // Act
  const parsed = parsePatch(text);

  // Assert
  assert.deepEqual(parsed, {
    operations: [
      { kind: "add", path: "new.txt", content: "hello\n" },
      {
        kind: "update",
        path: "old.txt",
        moveTo: null,
        chunks: [{ context: "function run() {", old: ["keep", "before"], new: ["keep", "after"], eof: false }],
      },
      { kind: "delete", path: "gone.txt" },
    ],
  });
});

test("an update reads a bare empty line as an empty context line, several chunks, a move and the end-of-file mark", () => {
  // Arrange
  const text = patch(
    "*** Update File: a.txt",
    "*** Move to: b.txt",
    "@@",
    " one",
    "",
    "-two",
    "+2",
    "@@",
    "+tail",
    "*** End of File",
  );

  // Act
  const parsed = parsePatch(text);

  // Assert
  assert.deepEqual(parsed.operations[0], {
    kind: "update",
    path: "a.txt",
    moveTo: "b.txt",
    chunks: [
      { context: null, old: ["one", "", "two"], new: ["one", "", "2"], eof: false },
      { context: null, old: [], new: ["tail"], eof: true },
    ],
  });
});

// Value: protects=after "*** End of File" a blank line is skipped and the next @@ starts another chunk, so the end-of-file chunk keeps only its own lines;
//   fails_when=the blank line becomes an empty context line of the end-of-file chunk (it would then have to match an empty last line), or the next @@ is refused;
//   why_new=no test puts anything after the end-of-file mark, so patch.mjs 119-122 never ran; seam=none;
//   no_claim=Codex's own parser (the rule is restated from its documented grammar and not run against it)
test("after the end-of-file mark a blank line is skipped and the next @@ starts another chunk", () => {
  // Arrange
  const text = patch("*** Update File: a.txt", "@@", "-one", "+uno", "*** End of File", "", "@@", "-two", "+dos");

  // Act
  const parsed = parsePatch(text);

  // Assert
  assert.deepEqual(parsed.operations[0].chunks, [
    { context: null, old: ["one"], new: ["uno"], eof: true },
    { context: null, old: ["two"], new: ["dos"], eof: false },
  ]);
});

test("an update without an @@ line starts an implicit first chunk, and the environment line after the first line is accepted", () => {
  // Arrange
  const text = patch("*** Environment ID: local", "*** Update File: a.txt", "-old", "+new");

  // Act
  const parsed = parsePatch(text);

  // Assert
  assert.deepEqual(parsed.operations[0].chunks, [{ context: null, old: ["old"], new: ["new"], eof: false }]);
});

// Value: protects=a patch with a line after "*** End of File", or with an update that holds no change before another hunk, is not read, so nothing is recorded from a patch Codex refuses;
//   fails_when=the after-end-of-file rule (patch.mjs 119-122) or the empty-update check between two hunks (line 68) is dropped, and such a patch is read as valid;
//   why_new=no row put a line after the end-of-file mark or an empty update mid-patch; the existing rows reach only the last operation's check; seam=none;
//   no_claim=Codex's own parser (the rules are restated from its documented grammar and not run against it)
test("a patch that Codex would read differently or reject is not read at all", () => {
  // Arrange: each text breaks one rule of the grammar this reader insists on
  const unreadable = {
    "text that is not a string": undefined,
    "a carriage return": patch("*** Add File: a.txt", "+one\r"),
    "no begin line": "*** Add File: a.txt\n+one\n*** End Patch",
    "no end line": "*** Begin Patch\n*** Add File: a.txt\n+one",
    "a shell heredoc around the patch": `<<'EOF'\n${patch("*** Add File: a.txt", "+one")}\nEOF`,
    "a line in a new file that does not start with a plus": patch("*** Add File: a.txt", "+one", "two"),
    "a blank line in a new file": patch("*** Add File: a.txt", "+one", ""),
    "a header with leading blanks inside a new file": patch("*** Add File: a.txt", "+one", "  *** Add File: b.txt", "+two"),
    "a line under a delete": patch("*** Delete File: a.txt", "+one"),
    "an update without lines": patch("*** Update File: a.txt"),
    "an update with only a move": patch("*** Update File: a.txt", "*** Move to: b.txt"),
    "a stray line in an update": patch("*** Update File: a.txt", "@@", "-one", "+two", "stray"),
    "two @@ lines in a row": patch("*** Update File: a.txt", "@@", "@@", "-one", "+two"),
    "a move after the first chunk": patch("*** Update File: a.txt", "@@", "-one", "+two", "*** Move to: b.txt"),
    "a line after the end-of-file mark": patch("*** Update File: a.txt", "@@", "+one", "*** End of File", "+two"),
    "an update without lines, followed by another hunk": patch("*** Update File: a.txt", "*** Delete File: b.txt"),
    "a header without a path": patch("*** Add File: ", "+one"),
    "a patch without operations": "*** Begin Patch\n*** End Patch",
  };

  // Act
  const results = Object.fromEntries(Object.entries(unreadable).map(([name, text]) => [name, parsePatch(text)]));

  // Assert
  assert.deepEqual(Object.values(results).filter((result) => result !== null), []);
});

test("applying chunks replaces the removed lines with the added ones and keeps every other line", () => {
  // Arrange
  const chunks = [{ context: null, old: ["keep", "before"], new: ["keep", "after"], eof: false }];

  // Act
  const result = applyChunks("top\nkeep\nbefore\nbottom\n", chunks);

  // Assert
  assert.equal(result, "top\nkeep\nafter\nbottom\n");
});

test("several chunks are found in order, so a line that repeats is changed where the patch puts it", () => {
  // Arrange: "x" occurs three times; the second chunk must match the occurrence after the first one's
  const chunks = [
    { context: null, old: ["a", "x"], new: ["a", "1"], eof: false },
    { context: null, old: ["x", "d"], new: ["2", "d"], eof: false },
  ];

  // Act
  const result = applyChunks("a\nx\nx\nd\nx\n", chunks);

  // Assert
  assert.equal(result, "a\n1\n2\nd\nx\n");
});

test("a chunk that removes nothing is added at the end, an @@ line moves the search forward, and a file without a final newline gets one", () => {
  // Arrange
  const chunks = [
    { context: "function second() {", old: ["return 1;"], new: ["return 2;"], eof: false },
    { context: null, old: [], new: ["// end"], eof: true },
  ];

  // Act
  const result = applyChunks("function first() {\nreturn 1;\n}\nfunction second() {\nreturn 1;\n}", chunks);

  // Assert
  assert.equal(result, "function first() {\nreturn 1;\n}\nfunction second() {\nreturn 2;\n}\n// end\n");
});

test("a chunk marked as the end of the file matches only the last lines of the file", () => {
  // Arrange: the same two lines occur at the top and at the bottom
  const chunks = [{ context: null, old: ["a", "b"], new: ["a", "B"], eof: true }];

  // Act
  const result = applyChunks("a\nb\nc\na\nb\n", chunks);

  // Assert
  assert.equal(result, "a\nb\nc\na\nB\n");
});

test("chunks that do not match exactly give nothing, where Codex itself would ignore trailing blanks or look-alike punctuation", () => {
  // Arrange
  const chunks = [{ context: null, old: ["return 1;"], new: ["return 2;"], eof: false }];

  // Act
  const trailingBlank = applyChunks("return 1; \n", chunks);
  const otherCase = applyChunks("RETURN 1;\n", chunks);
  const withCarriageReturn = applyChunks("return 1;\r\n", chunks);
  const missingContext = applyChunks("return 1;\n", [{ context: "function missing() {", old: ["return 1;"], new: ["x"], eof: false }]);

  // Assert
  assert.deepEqual([trailingBlank, otherCase, withCarriageReturn, missingContext], [null, null, null, null]);
});

test("removing every line leaves an empty file", () => {
  // Arrange
  const chunks = [{ context: null, old: ["only"], new: [], eof: false }];

  // Act
  const result = applyChunks("only\n", chunks);

  // Assert
  assert.equal(result, "");
});

test("undoing the chunks on their result gives back the file as it was, and nothing for a file they did not make", () => {
  // Arrange
  const chunks = [
    { context: null, old: ["keep", "before"], new: ["keep", "after"], eof: false },
    { context: null, old: ["tail"], new: ["tail", "more"], eof: false },
  ];
  const original = "top\nkeep\nbefore\nmiddle\ntail\n";

  // Act
  const changed = applyChunks(original, chunks);
  const restored = unapplyChunks(changed, chunks);
  const foreign = unapplyChunks("something else entirely\n", chunks);

  // Assert
  assert.equal(changed, "top\nkeep\nafter\nmiddle\ntail\nmore\n");
  assert.equal(restored, original);
  assert.equal(foreign, null);
});
