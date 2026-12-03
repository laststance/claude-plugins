import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { consentDir, readConsent, turnOff, turnOn } from "../lib/consent.mjs";

/** Creates an empty data directory and an empty project. */
function world() {
  const data = mkdtempSync(join(tmpdir(), "put-data-"));
  const root = realpathSync(mkdtempSync(join(tmpdir(), "put-project-")));
  return { data, root };
}

/** Path of the one record in a data directory. */
const recordOf = (data) => join(consentDir(data), readdirSync(consentDir(data))[0]);

test("a project is off until it is turned on, and off again after it is turned off", () => {
  // Arrange
  const { data, root } = world();

  // Act
  const before = readConsent(data, root);
  turnOn(data, root);
  const turnedOn = readConsent(data, root);
  turnOff(data, root);
  const after = readConsent(data, root);

  // Assert
  assert.deepEqual([before, turnedOn, after], ["none", "on", "none"]);
});

test("turning one project on leaves every other one off, a folder inside it included", () => {
  // Arrange
  const { data, root } = world();
  const inside = join(root, "packages");
  mkdirSync(inside);
  const other = realpathSync(mkdtempSync(join(tmpdir(), "put-project-")));

  // Act
  turnOn(data, root);

  // Assert
  assert.deepEqual([readConsent(data, inside), readConsent(data, other)], ["none", "none"]);
});

test("another directory put at the same path is not the project that was turned on", () => {
  // Arrange: the project is removed and a second one is cloned in its place
  const { data, root } = world();
  turnOn(data, root);
  renameSync(root, `${root}-old`);
  mkdirSync(root);

  // Act
  const replaced = readConsent(data, root);
  rmSync(root, { recursive: true });
  const removed = readConsent(data, root);

  // Assert
  assert.deepEqual([replaced, removed], ["moved", "unusable"]);
});

test("work inside the project, such as new files and folders, leaves it on", () => {
  // Arrange
  const { data, root } = world();
  turnOn(data, root);

  // Act
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/a.ts"), "export const a = 1;\n");

  // Assert
  assert.equal(readConsent(data, root), "on");
});

test("a record that others could have written grants nothing", () => {
  // Arrange
  const { data, root } = world();
  turnOn(data, root);
  chmodSync(recordOf(data), 0o666);

  // Act
  const result = readConsent(data, root);

  // Assert
  assert.equal(result, "unusable");
});

test("a link, a huge file, broken JSON, another project's record and an unknown version grant nothing", () => {
  // Arrange: each case starts from a valid record and spoils it in one way
  const spoil = (change) => {
    const { data, root } = world();
    turnOn(data, root);
    change(recordOf(data), JSON.parse(readFileSync(recordOf(data), "utf8")));
    return readConsent(data, root);
  };

  // Act
  const results = [
    spoil((file, record) => {
      writeFileSync(`${file}.elsewhere`, JSON.stringify(record));
      rmSync(file);
      symlinkSync(`${file}.elsewhere`, file);
    }),
    spoil((file, record) => writeFileSync(file, JSON.stringify({ ...record, note: "x".repeat(5000) }))),
    spoil((file) => writeFileSync(file, "{")),
    spoil((file, record) => writeFileSync(file, JSON.stringify({ ...record, root: "/somewhere/else" }))),
    spoil((file, record) => writeFileSync(file, JSON.stringify({ ...record, v: 2 }))),
    spoil((file) => writeFileSync(file, "null")),
  ];

  // Assert
  assert.deepEqual(results, ["unusable", "unusable", "unusable", "unusable", "unusable", "unusable"]);
});

test("the record can be read and changed by its owner only", () => {
  // Arrange
  const { data, root } = world();

  // Act
  turnOn(data, root);

  // Assert
  assert.deepEqual([statSync(recordOf(data)).mode & 0o777, statSync(consentDir(data)).mode & 0o777], [0o600, 0o700]);
});

test("turning on a project that cannot be read turns nothing on", () => {
  // Arrange
  const { data, root } = world();
  rmSync(root, { recursive: true });

  // Act
  const act = () => turnOn(data, root);

  // Assert
  assert.throws(act, { code: "ENOENT" });
  assert.equal(readConsent(data, root), "none");
});
