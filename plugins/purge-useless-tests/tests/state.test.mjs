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
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: true, kind: "create", prompt: "p1" },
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
    { t: "post", id: "t1", path: "src/a.test.ts", sha: B, ok: true, kind: "create", prompt: "p1" },
    { t: "pre", id: "t2", path: "src/a.test.ts", existed: false, sha: null, prompt: "p2" },
    { t: "post", id: "t2", path: "src/a.test.ts", sha: A, ok: true, kind: "create", prompt: "p2" },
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
    { t: "post", id: "t2", path: "src/a.test.ts", sha: B, ok: true, kind: "create", prompt: "p1" },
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
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: true, kind: "create", prompt: "p1" },
    { t: "pre", id: "t2", path: "src/a.test.ts", existed: true, sha: "c".repeat(64), prompt: "p1" },
    { t: "post", id: "t2", path: "src/a.test.ts", sha: B, ok: true, kind: "create", prompt: "p1" },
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
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: false, kind: "create", prompt: "p1" },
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
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: true, kind: "create", prompt: "p1" },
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
  assert.deepEqual(events.map(({ t, path }) => ({ t, path })), [{ t: "tried", path: "src/b.test.ts" }]);
  assert.equal(complete, false);
});

test("a record written by another version marks the session unreadable", () => {
  // Arrange
  const file = join(mkdtempSync(join(tmpdir(), "put-state-")), "log.jsonl");
  appendFileSync(file, '\n{"v":2,"at":1,"t":"foreign","path":"src/a.test.ts"}\n');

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
  appendEvent(file, { t: "post", id: "t1", path: "src/a.test.ts", sha: sha256("secret body"), ok: true, kind: "create", prompt: "p1" });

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

test("a record that lacks a field it needs marks the session unreadable instead of being read as a fact", () => {
  // Arrange: a start-of-write record without "existed", which must not read as "the file did not exist"
  const file = join(mkdtempSync(join(tmpdir(), "put-state-")), "log.jsonl");
  appendFileSync(file, '\n{"v":1,"at":1,"t":"pre","id":"t1","path":"src/a.test.ts","sha":null,"prompt":"p1"}\n');

  // Act
  const { events, complete } = readEvents(file);

  // Assert
  assert.deepEqual(events, []);
  assert.equal(complete, false);
});

test("a file with a later write whose result is still unknown is not a candidate", () => {
  // Arrange: created and verified, then an edit that started and never reported back
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: true, kind: "create", prompt: "p1" },
    { t: "pre", id: "t2", path: "src/a.test.ts", existed: true, sha: A, prompt: "p1" },
  ];

  // Act
  const view = replay(events);

  // Assert
  assert.equal(view.files.get("src/a.test.ts").created, false);
});

test("a first write the tool reports as an update of an existing file is not a creation by the agent", () => {
  // Arrange: a person created the file between the hook's look and the tool's write
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: true, kind: "update", prompt: "p1" },
  ];

  // Act
  const view = replay(events);

  // Assert
  assert.equal(view.files.get("src/a.test.ts").created, false);
});

test("an edit that started from content other than what was on disk makes the file someone else's", () => {
  // Arrange: the tool's own record of the original content differs from the hash seen before the write
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: true, kind: "create", prompt: "p1" },
    { t: "pre", id: "t2", path: "src/a.test.ts", existed: true, sha: A, prompt: "p1" },
    { t: "post", id: "t2", path: "src/a.test.ts", sha: B, ok: true, kind: "update", orig: "c".repeat(64), prompt: "p1" },
  ];

  // Act
  const view = replay(events);

  // Assert
  assert.equal(view.files.get("src/a.test.ts").created, false);
});

test("a file seen changed by someone else at turn end stays theirs even if the old content returns", () => {
  // Arrange
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: true, kind: "create", prompt: "p1" },
    { t: "foreign", path: "src/a.test.ts" },
  ];

  // Act
  const view = replay(events);

  // Assert
  assert.equal(view.files.get("src/a.test.ts").created, false);
});

test("a session's start is known only when its record opens with it", () => {
  // Arrange: the plugin saw the session begin, or joined after the first write, or saw nothing
  const write = { t: "pre", at: 2000, id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" };
  const seenFromTheStart = [{ t: "start", at: 1000, source: "startup" }, write];
  const joinedLater = [write, { t: "start", at: 3000, source: "startup" }];

  // Act
  const starts = [replay(seenFromTheStart).start, replay(joinedLater).start, replay([]).start];

  // Assert
  assert.deepEqual(starts, [1000, null, null]);
});

test("a start record for anything but a fresh beginning marks the session unreadable", () => {
  // Arrange: a resume is never written as a start, so such a line was not written by this code
  const file = join(mkdtempSync(join(tmpdir(), "put-state-")), "log.jsonl");
  appendFileSync(file, '\n{"v":1,"at":1,"t":"start","source":"resume"}\n');

  // Act
  const { events, complete } = readEvents(file);

  // Assert
  assert.deepEqual(events, []);
  assert.equal(complete, false);
});

test("a later write that began without a tool-use id and never reported back leaves the file out", () => {
  // Arrange: created and verified, then an edit whose start carries no id and whose result never came
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "post", id: "t1", path: "src/a.test.ts", sha: A, ok: true, kind: "create", prompt: "p1" },
    { t: "pre", id: null, path: "src/a.test.ts", existed: true, sha: A, prompt: "p1" },
  ];

  // Act
  const view = replay(events);

  // Assert
  assert.equal(view.files.get("src/a.test.ts").created, false);
});
