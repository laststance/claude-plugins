import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { appendEvent, claimOnce, readEvents, replay, sha256 } from "../lib/state.mjs";

const A = "a".repeat(64);
const B = "b".repeat(64);

test("a file the agent alone created and wrote is a candidate", () => {
  // Arrange
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: true, prompt: "p1" },
  ];

  // Act
  const view = replay(events);

  // Assert
  assert.equal(view.files.get("src/a.test.ts").created, true);
  assert.equal(view.files.get("src/a.test.ts").lastSha, A);
  assert.deepEqual([...view.writePrompts], ["p1"]);
});

test("a file that existed before the agent's first write is never a candidate, even after it is removed and recreated", () => {
  // Arrange
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: true, sha: A, prompt: "p1" },
    { t: "post", id: "t1", path: "src/a.test.ts", sha: B, ok: true, prompt: "p1" },
    { t: "pre", id: "t2", path: "src/a.test.ts", existed: false, sha: null, prompt: "p2" },
    { t: "post", id: "t2", path: "src/a.test.ts", sha: A, ok: true, prompt: "p2" },
  ];

  // Act
  const view = replay(events);

  // Assert
  assert.equal(view.files.get("src/a.test.ts").created, false);
});

test("a failed agent write followed by a file a person created does not count as created by the agent", () => {
  // Arrange: the first write never finished; a person made the file; the agent then edited it
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "pre", id: "t2", path: "src/a.test.ts", existed: true, sha: A, prompt: "p1" },
    { t: "post", id: "t2", path: "src/a.test.ts", sha: B, ok: true, prompt: "p1" },
  ];

  // Act
  const view = replay(events);

  // Assert
  assert.equal(view.files.get("src/a.test.ts").created, false);
});

test("a file someone else changed between two agent writes is never a candidate", () => {
  // Arrange: the second write starts from content the agent did not write
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: true, prompt: "p1" },
    { t: "pre", id: "t2", path: "src/a.test.ts", existed: true, sha: "c".repeat(64), prompt: "p1" },
    { t: "post", id: "t2", path: "src/a.test.ts", sha: B, ok: true, prompt: "p1" },
  ];

  // Act
  const view = replay(events);

  // Assert
  assert.equal(view.files.get("src/a.test.ts").foreign, true);
  assert.equal(view.files.get("src/a.test.ts").created, false);
});

test("a write whose bytes on disk are not what the tool wrote is never a candidate", () => {
  // Arrange
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: false, prompt: "p1" },
  ];

  // Act
  const view = replay(events);

  // Assert
  assert.equal(view.files.get("src/a.test.ts").created, false);
});

test("a file that was sent back once is marked so it is never sent back again", () => {
  // Arrange
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: true, prompt: "p1" },
    { t: "sentback", prompt: "p1", items: [{ path: "src/a.test.ts", sha: A }] },
  ];

  // Act
  const view = replay(events);

  // Assert
  assert.equal(view.files.get("src/a.test.ts").sentBack, true);
  assert.deepEqual(view.sentBackPrompts.get("p1"), [{ path: "src/a.test.ts", sha: A }]);
});

test("twenty hooks appending at the same time lose no record", async () => {
  // Arrange
  const file = join(mkdtempSync(join(tmpdir(), "put-state-")), "sessions", "log.jsonl");
  const script = `import { appendEvent } from ${JSON.stringify(new URL("../lib/state.mjs", import.meta.url).href)}; appendEvent(process.argv[1], { t: "tried", path: process.argv[2] });`;

  // Act
  await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      new Promise((resolve) => spawn(process.execPath, ["--input-type=module", "-e", script, file, `f${index}.test.ts`]).on("exit", resolve)),
    ),
  );
  const { events, complete } = readEvents(file);

  // Assert
  assert.equal(events.length, 20);
  assert.equal(complete, true);
  assert.equal(new Set(events.map((event) => event.path)).size, 20);
});

test("a truncated line does not swallow the next record, and marks the session unreadable", () => {
  // Arrange: a record cut off mid-line, then a normal append
  const file = join(mkdtempSync(join(tmpdir(), "put-state-")), "log.jsonl");
  appendFileSync(file, '\n{"v":1,"t":"pre","id":"t1","pa');
  appendEvent(file, { t: "tried", path: "src/b.test.ts" });

  // Act
  const { events, complete } = readEvents(file);

  // Assert
  assert.deepEqual(events, [{ v: 1, t: "tried", path: "src/b.test.ts" }]);
  assert.equal(complete, false);
});

test("a record written by another version marks the session unreadable", () => {
  // Arrange
  const file = join(mkdtempSync(join(tmpdir(), "put-state-")), "log.jsonl");
  appendFileSync(file, '\n{"v":2,"t":"foreign","path":"src/a.test.ts"}\n');

  // Act
  const { events, complete } = readEvents(file);

  // Assert
  assert.deepEqual(events, []);
  assert.equal(complete, false);
});

test("the event log never holds file contents", () => {
  // Arrange
  const file = join(mkdtempSync(join(tmpdir(), "put-state-")), "log.jsonl");

  // Act
  appendEvent(file, { t: "post", id: "t1", path: "src/a.test.ts", sha: sha256("secret body"), ok: true, prompt: "p1" });

  // Assert
  assert.equal(readFileSync(file, "utf8").includes("secret body"), false);
});

test("a once-only notice is granted to the first caller only", () => {
  // Arrange
  const dir = mkdtempSync(join(tmpdir(), "put-state-"));

  // Act
  const first = claimOnce(dir, "abc-not-enabled");
  const second = claimOnce(dir, "abc-not-enabled");

  // Assert
  assert.equal(first, true);
  assert.equal(second, false);
});
