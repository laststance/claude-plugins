import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, chmodSync, lutimesSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { appendEvent, claimOnce, dataDir, lockTurnEnd, projectHash, pruneOld, readEvents, readLatestStatus, replay } from "../lib/state.mjs";

const A = "a".repeat(64);
const B = "b".repeat(64);

test("the data directory is the one Claude Code names, and none is guessed when it names none", () => {
  // Arrange
  const named = { CLAUDE_PLUGIN_DATA: "/home/me/.claude/plugins/data/purge-useless-tests-inline" };
  const missing = [{}, { CLAUDE_PLUGIN_DATA: "" }, { CLAUDE_PLUGIN_DATA: "   " }];

  // Act
  const found = dataDir(named);
  const codes = missing.map((env) => {
    try {
      return dataDir(env);
    } catch (error) {
      return error.code;
    }
  });

  // Assert
  assert.equal(found, "/home/me/.claude/plugins/data/purge-useless-tests-inline");
  assert.deepEqual(codes, ["NO_DATA_DIRECTORY", "NO_DATA_DIRECTORY", "NO_DATA_DIRECTORY"]);
});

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

test("a start that never got its result is closed by a later start that finds the file as it was, and the file stays a candidate", () => {
  // Arrange: the user refused the first write at the permission prompt, then Claude wrote the same path again
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "pre", id: "t2", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "post", id: "t2", path: "src/a.test.ts", sha: A, ok: true, kind: "create", prompt: "p1" },
  ];

  // Act
  const file = replay(events).files.get("src/a.test.ts");

  // Assert
  assert.equal(file.created, true);
  assert.equal(file.unfinished, false);
});

test("a start that never got its result and a later start that finds the file changed leave it out, marked as an unfinished write", () => {
  // Arrange: the first write never reported back, and by the second one a person had made the file
  const events = [
    { t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" },
    { t: "pre", id: "t2", path: "src/a.test.ts", existed: true, sha: A, prompt: "p1" },
    { t: "post", id: "t2", path: "src/a.test.ts", sha: B, ok: true, kind: "create", prompt: "p1" },
  ];

  // Act
  const file = replay(events).files.get("src/a.test.ts");

  // Assert
  assert.equal(file.created, false);
  assert.equal(file.unfinished, true);
});

test("a write that is still open at the end of the record is an unfinished one, and a write the tool reported as failed is closed", () => {
  // Arrange: one write with no result at all, one that failed under its own id, one whose id the failure does not name
  const open = [{ t: "pre", id: "t1", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" }];
  const failed = [...open, { t: "failed", id: "t1", path: "src/a.test.ts" }];
  const other = [...open, { t: "failed", id: "t9", path: "src/a.test.ts" }];

  // Act
  const files = [open, failed, other].map((events) => replay(events).files.get("src/a.test.ts"));

  // Assert
  assert.deepEqual(files.map(({ pending, unfinished }) => [pending, unfinished]), [[true, true], [false, false], [true, true]]);
});

test("a skip is remembered with its reason and the content it was about, and only those", () => {
  // Arrange
  const events = [
    { t: "tried", path: "src/a.test.ts", reason: "no test case found in it", sha: A },
    { t: "tried", path: "src/a.test.ts" },
    { t: "tried", path: "src/a.test.ts", reason: "unusual file name", sha: null },
  ];

  // Act
  const file = replay(events).files.get("src/a.test.ts");

  // Assert
  assert.deepEqual([...file.skips], [`no test case found in it\u0000${A}`, "unusual file name\u0000"]);
  assert.equal(file.tries, 3);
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

test("a record of a kind this version does not write marks the session unreadable", () => {
  // Arrange: a kind of record an earlier version wrote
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

// Generated by /gstack-ship coverage audit
// Value: protects=the clean-up deletes session logs, status snapshots and markers older than 14 days, at most 20 per call, and keeps newer ones;
//   fails_when=the age limit or the cap of 20 moves, a folder is left out of the clean-up, or a record younger than 14 days is deleted;
//   why_new=every other test writes fresh files only, so the deletion lines of pruneOld run in none (it is exported and called by onStop);
//   seam=none;
//   no_claim=that onStop calls pruneOld at turn end (nothing checks the call) and file systems with coarse modification times (files are back-dated by whole days)
test("the clean-up deletes records older than 14 days, at most 20 per call, and keeps newer ones", () => {
  // Arrange: 25 session logs, a status snapshot and a marker 15 days old, and one file 13 days old in each of the three folders
  const dir = mkdtempSync(join(tmpdir(), "put-state-"));
  const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const put = (folder, name, days) => {
    mkdirSync(join(dir, folder), { recursive: true });
    writeFileSync(join(dir, folder, name), "");
    utimesSync(join(dir, folder, name), daysAgo(days), daysAgo(days));
  };
  for (let index = 1; index <= 25; index += 1) put("sessions", `abcdef012345-old${index}.jsonl`, 15);
  put("sessions", "abcdef012345-fresh.jsonl", 13);
  put("status", "abcdef012345-old.json", 15);
  put("status", "abcdef012345-fresh.json", 13);
  put("markers", "abcdef012345-old", 15);
  put("markers", "abcdef012345-fresh", 13);

  // Act: one call stops at the cap inside the session logs; the next one finishes the rest
  const first = pruneOld(dir);
  const leftAfterFirst = ["sessions", "status", "markers"].map((folder) => readdirSync(join(dir, folder)).length);
  const second = pruneOld(dir);
  const leftAfterSecond = ["sessions", "status", "markers"].map((folder) => readdirSync(join(dir, folder)));

  // Assert
  assert.equal(first, 20);
  assert.deepEqual(leftAfterFirst, [6, 2, 2]);
  assert.equal(second, 7);
  assert.deepEqual(leftAfterSecond, [["abcdef012345-fresh.jsonl"], ["abcdef012345-fresh.json"], ["abcdef012345-fresh"]]);
});

test("a session's turn-end lock is given to one caller at a time, and to the next one once it is released", () => {
  // Arrange
  const dir = mkdtempSync(join(tmpdir(), "put-state-"));
  const root = "/work/app";

  // Act
  const first = lockTurnEnd(dir, root, "session-1");
  const second = lockTurnEnd(dir, root, "session-1");
  const otherSession = lockTurnEnd(dir, root, "session-2");
  const otherProject = lockTurnEnd(dir, "/work/other", "session-1");
  first();
  const afterRelease = lockTurnEnd(dir, root, "session-1");

  // Assert
  assert.equal(typeof first, "function");
  assert.equal(second, null);
  assert.equal(typeof otherSession, "function");
  assert.equal(typeof otherProject, "function");
  assert.equal(typeof afterRelease, "function");
});

test("the clean-up deletes the half-written snapshot and the lock of a stopped run, and only files named as the plugin names its own", () => {
  // Arrange: old files in each folder, some named by the plugin and some not
  const dir = mkdtempSync(join(tmpdir(), "put-state-"));
  const old = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
  const put = (folder, name) => {
    mkdirSync(join(dir, folder), { recursive: true });
    writeFileSync(join(dir, folder, name), "");
    utimesSync(join(dir, folder, name), old, old);
  };
  put("status", "abcdef012345-s1.json.4242.tmp");
  put("locks", "abcdef012345-s1.lock");
  put("locks", "abcdef012345-s1.lock.bak");
  put("sessions", "notes.txt");
  put("sessions", "old.jsonl");
  put("sessions", "abcdef012345-s1.jsonl.bak");
  put("status", "abcdef012345-s1.txt");
  put("markers", "ABCDEF012345-not-enabled");
  put("markers", "not-enabled");

  // Act
  const deleted = pruneOld(dir);
  const left = ["sessions", "status", "markers", "locks"].map((folder) => readdirSync(join(dir, folder)).sort());

  // Assert
  assert.equal(deleted, 2);
  assert.deepEqual(left, [["abcdef012345-s1.jsonl.bak", "notes.txt", "old.jsonl"], ["abcdef012345-s1.txt"], ["ABCDEF012345-not-enabled", "not-enabled"], ["abcdef012345-s1.lock.bak"]]);
});

test("the clean-up never deletes through a link: not a linked file, not a linked folder", () => {
  // Arrange: a file outside the data directory that an old link in sessions names, a linked markers folder, and a directory named like a log
  const dir = mkdtempSync(join(tmpdir(), "put-state-"));
  const outside = mkdtempSync(join(tmpdir(), "put-outside-"));
  const old = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
  writeFileSync(join(outside, "precious.txt"), "keep me");
  utimesSync(join(outside, "precious.txt"), old, old);
  writeFileSync(join(outside, "abcdef012345-not-enabled"), "");
  utimesSync(join(outside, "abcdef012345-not-enabled"), old, old);
  mkdirSync(join(dir, "sessions"));
  symlinkSync(join(outside, "precious.txt"), join(dir, "sessions", "abcdef012345-s1.jsonl"));
  lutimesSync(join(dir, "sessions", "abcdef012345-s1.jsonl"), old, old);
  mkdirSync(join(dir, "sessions", "abcdef012345-s2.jsonl"));
  utimesSync(join(dir, "sessions", "abcdef012345-s2.jsonl"), old, old);
  symlinkSync(outside, join(dir, "markers"));

  // Act
  const deleted = pruneOld(dir);

  // Assert
  assert.equal(deleted, 0);
  assert.deepEqual(readdirSync(outside).sort(), ["abcdef012345-not-enabled", "precious.txt"]);
  assert.deepEqual(readdirSync(join(dir, "sessions")).sort(), ["abcdef012345-s1.jsonl", "abcdef012345-s2.jsonl"]);
});

// Value: protects=a path that held a file when the retry of a failed write began is not called the agent's own, even when the retry then says it created it;
//   fails_when=replay keeps the ownership answer of the failed first start, and a file that git or a person brought in between is judged and deleted as Claude's;
//   why_new=the review of the branch found that a failed start fixed the answer for the whole session;
//   seam=none;
//   no_claim=how the hook learns that git knows the path (the e2e tests for staged deletions cover that)
test("a file that was there when the retry of a failed write began is not the agent's, though the retry creates it", () => {
  // Arrange
  const first = { t: "pre", id: "a", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" };
  const failed = { t: "failed", id: "a", path: "src/a.test.ts" };
  const retry = (existed) => ({ t: "pre", id: "b", path: "src/a.test.ts", existed, sha: null, prompt: "p1" });
  const created = { t: "post", id: "b", path: "src/a.test.ts", sha: "s1", ok: true, kind: "create", orig: null, prompt: "p1" };

  // Act
  const meanwhileTheirs = replay([first, failed, retry(true), created]).files.get("src/a.test.ts");
  const stillAbsent = replay([first, failed, retry(false), created]).files.get("src/a.test.ts");

  // Assert
  assert.equal(meanwhileTheirs.created, false);
  assert.equal(stillAbsent.created, true);
});

// Value: protects=a lock left by a hook that was killed never holds up a later turn end for longer than its time slot, a young lock of the slot before still holds, and a hook cannot release a lock that is not its own;
//   fails_when=an old lock is taken over by deleting it (two hooks can then both take it), the slot before is not looked at (a check that began just before a slot ended is run twice), or release deletes whatever stands at the path;
//   why_new=the one lock test has a lock that is released by its own holder only;
//   seam=none;
//   no_claim=two processes racing for the same instant at the end of a slot
test("a lock of an older time slot is not held up by, a young one of the slot before still holds, and release removes only its own lock", () => {
  // Arrange: the time is given, so the slots are known: one slot lasts 90 seconds
  const dir = mkdtempSync(join(tmpdir(), "put-state-"));
  const root = "/work/app";
  const start = 90000 * 20000;
  const first = lockTurnEnd(dir, root, "session-1", start + 10000);
  const lockFile = join(dir, "locks", readdirSync(join(dir, "locks"))[0]);
  utimesSync(lockFile, new Date(start + 10000), new Date(start + 10000));

  // Act
  const sameSlot = lockTurnEnd(dir, root, "session-1", start + 80000);
  const nextSlotWhileYoung = lockTurnEnd(dir, root, "session-1", start + 95000);
  const nextSlotAfterLimit = lockTurnEnd(dir, root, "session-1", start + 101000);
  first();
  const afterTheOneThatTookOver = lockTurnEnd(dir, root, "session-1", start + 102000);

  // Assert
  assert.equal(sameSlot, null);
  assert.equal(nextSlotWhileYoung, null);
  assert.equal(typeof nextSlotAfterLimit, "function");
  assert.equal(afterTheOneThatTookOver, null);
  assert.equal(readdirSync(join(dir, "locks")).length, 1);
});

// Value: protects=a hook that releases its lock removes that lock only, and a lock that another hook now holds at the same path stays;
//   fails_when=release deletes the file whatever it holds;
//   why_new=the lock test releases the lock of the one holder that made it;
//   seam=none;
//   no_claim=a holder that is killed before it releases
test("a hook that releases its lock leaves alone a lock that another hook made at the same path", () => {
  // Arrange
  const dir = mkdtempSync(join(tmpdir(), "put-state-"));
  const root = "/work/app";
  const release = lockTurnEnd(dir, root, "session-1");
  const lockFile = join(dir, "locks", readdirSync(join(dir, "locks"))[0]);
  writeFileSync(lockFile, "another-holder-token");

  // Act
  release();

  // Assert
  assert.equal(readdirSync(join(dir, "locks")).length, 1);
});

// Value: protects=a lock folder that cannot be written is reported to the caller, so the user sees PUT-INTERNAL, and not read as a lock held by someone else;
//   fails_when=any error but EEXIST is swallowed, and every turn end of the session is skipped without a word;
//   why_new=no test reaches the rethrow of an error that is not EEXIST;
//   seam=none;
//   no_claim=a full disk (the same branch, other code)
test("a lock folder that cannot be written is an error and not a lock held by someone else", { skip: process.getuid?.() === 0 ? "root can write anywhere" : false }, () => {
  // Arrange
  const dir = mkdtempSync(join(tmpdir(), "put-state-"));
  mkdirSync(join(dir, "locks"));
  chmodSync(join(dir, "locks"), 0o555);

  // Act
  const attempt = () => lockTurnEnd(dir, "/work/app", "session-1");

  // Assert
  try {
    assert.throws(attempt, { code: "EACCES" });
  } finally {
    chmodSync(join(dir, "locks"), 0o755);
  }
});

// Value: protects=a prompt that began a write whose result never came is known as one that began a write, so the turn end looks at the file;
//   fails_when=only the prompts of finished writes are kept, and a turn whose only write lost its result is taken for a turn with no write;
//   why_new=replay kept the prompts of finished writes only;
//   seam=none;
//   no_claim=what the turn end then does with the file (the e2e test)
test("a prompt whose only write began and never reported back is among the prompts that began a write, and not among those that wrote", () => {
  // Arrange
  const events = [{ t: "pre", id: "a", path: "src/a.test.ts", existed: false, sha: null, prompt: "p1" }];

  // Act
  const view = replay(events);

  // Assert
  assert.equal(view.startPrompts.has("p1"), true);
  assert.equal(view.writePrompts.has("p1"), false);
});

// Value: protects=a dangling snapshot link in the status folder is no snapshot, and does not make the status command fail;
//   fails_when=the stat of a listed name is outside the try, and one broken link throws out of the status command;
//   why_new=the status tests plant files that are not JSON, not links that lead nowhere;
//   seam=none;
//   no_claim=a snapshot that is half written
test("a snapshot link that leads nowhere is skipped when the newest snapshot is looked for", () => {
  // Arrange
  const dir = mkdtempSync(join(tmpdir(), "put-state-"));
  mkdirSync(join(dir, "status"));
  const hash = projectHash("/work/app");
  symlinkSync(join(dir, "gone.json"), join(dir, "status", `${hash}-s1.json`));
  writeFileSync(join(dir, "status", `${hash}-s2.json`), JSON.stringify({ model: "m" }));

  // Act
  const snapshot = readLatestStatus(dir, "/work/app");

  // Assert
  assert.equal(snapshot.model, "m");
});
