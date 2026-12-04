/**
 * Reads the patch text of Codex's `apply_patch` tool and replays it on file contents.
 *
 * Exists because Codex reports a file edit to its hooks as one patch text (`tool_input.command`)
 * that may change several files, where Claude Code reports one file per call with the whole new
 * content. The plugin records only what it can verify byte for byte, so this module is strict on
 * purpose: a patch, a hunk or a file it does not fully understand gives `null`, and the caller
 * then treats the file as not the agent's own. It never guesses where Codex's own, more lenient
 * matching might have placed a change.
 *
 * Called by `adapter.mjs` before and after every `apply_patch` call.
 */

const BEGIN = "*** Begin Patch";
const END = "*** End Patch";
const ADD = "*** Add File: ";
const DELETE = "*** Delete File: ";
const UPDATE = "*** Update File: ";
const MOVE = "*** Move to: ";
const ENVIRONMENT = "*** Environment ID: ";
const END_OF_FILE = "*** End of File";

/**
 * One change inside an `Update File` hunk, as Codex's parser reads it.
 *
 * @typedef {object} Chunk
 * @property {string | null} context - The text after `@@ `: a line to find before the change, or null.
 * @property {string[]} old - Context lines and removed lines, in order: what the file holds now.
 * @property {string[]} new - Context lines and added lines, in order: what the file holds after.
 * @property {boolean} eof - True after `*** End of File`: the change sits at the end of the file.
 */

/**
 * One file operation of a patch.
 *
 * @typedef {{ kind: "add", path: string, content: string }
 *   | { kind: "delete", path: string }
 *   | { kind: "update", path: string, moveTo: string | null, chunks: Chunk[] }} Operation
 */

/**
 * Reads a patch into its file operations.
 *
 * Follows the grammar Codex documents for `apply_patch`: `*** Begin Patch`, then `Add File`
 * (every line starts with `+`), `Delete File` or `Update File` (optionally `Move to`, then chunks
 * of ` `, `-`, `+` lines under an optional `@@` line), then `*** End Patch`.
 *
 * @param {unknown} text - `tool_input.command` of an `apply_patch` hook event.
 * @returns {{ operations: Operation[] } | null} The operations in patch order, or null when
 *   anything in the text is not understood exactly (leniencies of Codex's parser included).
 *
 * @example
 * ```js
 * parsePatch("*** Begin Patch\n*** Add File: a.txt\n+hi\n*** End Patch").operations[0].content; // "hi\n"
 * ```
 */
export function parsePatch(text) {
  // Carriage returns are read differently by different Codex versions: not a patch to rely on
  if (typeof text !== "string" || text.includes("\r")) return null;
  const lines = text.trim().split("\n");
  if (lines.length < 2 || lines[0].trim() !== BEGIN || lines[lines.length - 1].trim() !== END) return null;
  const operations = [];
  let current = null;
  for (const line of lines.slice(1, -1)) {
    const header = line.trimEnd();
    // The hunk headers; one with leading blanks is read differently inside a hunk, so it is not trusted
    if (header.startsWith(ADD) || header.startsWith(DELETE) || header.startsWith(UPDATE)) {
      if (current?.kind === "update" && !isCompleteUpdate(current)) return null;
      const kind = header.startsWith(ADD) ? "add" : header.startsWith(DELETE) ? "delete" : "update";
      const path = header.slice((kind === "add" ? ADD : kind === "delete" ? DELETE : UPDATE).length);
      if (path.trim() === "") return null;
      current = kind === "add" ? { kind, path, content: "" } : kind === "delete" ? { kind, path } : { kind, path, moveTo: null, chunks: [] };
      operations.push(current);
      continue;
    }
    if (current === null) {
      // Only the environment line may stand between the first line and the first hunk
      if (header.startsWith(ENVIRONMENT) && header.slice(ENVIRONMENT.length).trim() !== "") continue;
      return null;
    }
    if (current.kind === "add") {
      // Every line of a new file is `+` and the text; anything else is a patch Codex rejects
      if (!line.startsWith("+")) return null;
      current.content += `${line.slice(1)}\n`;
    } else if (current.kind === "delete") {
      return null;
    } else if (!readUpdateLine(current, line)) {
      return null;
    }
  }
  if (operations.length === 0 || (current.kind === "update" && !isCompleteUpdate(current))) return null;
  return { operations };
}

/**
 * Says whether an `Update File` hunk holds at least one change and ends on a complete chunk.
 *
 * @param {{ chunks: Chunk[] }} update - The hunk being read.
 * @returns {boolean} False for a hunk without lines, which Codex rejects.
 */
function isCompleteUpdate(update) {
  const last = update.chunks[update.chunks.length - 1];
  return last !== undefined && (last.old.length > 0 || last.new.length > 0);
}

/**
 * Reads one line inside an `Update File` hunk into the hunk.
 *
 * @param {{ moveTo: string | null, chunks: Chunk[] }} update - The hunk being read.
 * @param {string} line - The raw line.
 * @returns {boolean} False when the line is not part of the grammar.
 */
function readUpdateLine(update, line) {
  const { chunks } = update;
  const last = chunks[chunks.length - 1];
  const trimmed = line.trimEnd();
  const startsChunk = trimmed === "@@" || trimmed.startsWith("@@ ");
  // After "End of File" only blank lines and the next `@@` may follow
  if (last?.eof) {
    if (trimmed === "") return true;
    if (!startsChunk) return false;
  }
  if (chunks.length === 0 && update.moveTo === null && trimmed.startsWith(MOVE)) {
    update.moveTo = trimmed.slice(MOVE.length);
    return update.moveTo.trim() !== "";
  }
  if (startsChunk) {
    // A chunk header straight after another one holds nothing
    if (last !== undefined && last.old.length === 0 && last.new.length === 0) return false;
    chunks.push({ context: trimmed === "@@" ? null : trimmed.slice(3), old: [], new: [], eof: false });
    return true;
  }
  if (trimmed === END_OF_FILE) {
    if (last === undefined || (last.old.length === 0 && last.new.length === 0)) return false;
    last.eof = true;
    return true;
  }
  // Lines before the first `@@` belong to an implicit first chunk
  if (last === undefined && (line === "" || line[0] === " " || line[0] === "+" || line[0] === "-")) {
    chunks.push({ context: null, old: [], new: [], eof: false });
  }
  const chunk = chunks[chunks.length - 1];
  if (chunk === undefined) return false;
  // A bare empty line is an empty context line
  if (line === "") {
    chunk.old.push("");
    chunk.new.push("");
  } else if (line[0] === " ") {
    chunk.old.push(line.slice(1));
    chunk.new.push(line.slice(1));
  } else if (line[0] === "+") {
    chunk.new.push(line.slice(1));
  } else if (line[0] === "-") {
    chunk.old.push(line.slice(1));
  } else {
    return false;
  }
  return true;
}

/**
 * Finds where a run of lines first occurs, exact comparison only.
 *
 * @param {string[]} lines - The file's lines.
 * @param {string[]} pattern - The run to find.
 * @param {number} start - First line index to try.
 * @param {boolean} atEnd - True to accept only the run that ends the file.
 * @returns {number} The index of the run's first line, or -1.
 */
function seek(lines, pattern, start, atEnd) {
  const last = lines.length - pattern.length;
  // A run longer than the file cannot occur in it
  if (last < 0) return -1;
  const from = atEnd ? Math.max(last, start) : start;
  for (let at = from; at <= last; at += 1) {
    if (pattern.every((line, offset) => lines[at + offset] === line)) return at;
  }
  return -1;
}

/**
 * Applies the chunks of an `Update File` hunk to a file's text, the way Codex does for a plain file.
 *
 * Exists so the plugin can state what a patch should have made of a file and compare that with
 * the bytes on disk. Matching is exact: where Codex would fall back to ignoring trailing blanks or
 * look-alike punctuation, this gives null.
 *
 * @param {string} text - The file before the change.
 * @param {Chunk[]} chunks - The chunks of one hunk, in patch order.
 * @returns {string | null} The file after the change (every line ends in a newline, as Codex
 *   writes it), or null when a chunk does not match exactly or the file has carriage returns.
 *
 * @example
 * ```js
 * applyChunks("a\nb\n", [{ context: null, old: ["b"], new: ["c"], eof: false }]); // "a\nc\n"
 * ```
 */
export function applyChunks(text, chunks) {
  // Codex keeps each line's own ending; only plain `\n` files are replayed here
  if (text.includes("\r")) return null;
  const lines = text === "" ? [] : text.split("\n");
  // A final newline leaves an empty last piece that is not a line
  if (lines[lines.length - 1] === "") lines.pop();
  const replacements = [];
  let cursor = 0;
  for (const chunk of chunks) {
    if (chunk.context !== null) {
      const found = seek(lines, [chunk.context], cursor, false);
      if (found === -1) return null;
      cursor = found + 1;
    }
    if (chunk.old.length === 0) {
      // A chunk that removes nothing is added at the end of the file
      replacements.push([lines.length, 0, chunk.new]);
      continue;
    }
    const found = seek(lines, chunk.old, cursor, chunk.eof);
    if (found === -1) return null;
    replacements.push([found, chunk.old.length, chunk.new]);
    cursor = found + chunk.old.length;
  }
  const result = [];
  let from = 0;
  for (const [start, length, added] of [...replacements].sort((a, b) => a[0] - b[0])) {
    result.push(...lines.slice(from, start), ...added);
    from = start + length;
  }
  result.push(...lines.slice(from));
  return result.length === 0 ? "" : `${result.join("\n")}\n`;
}

/**
 * Undoes the chunks of an `Update File` hunk on the text they produced.
 *
 * Exists so that, after a patch ran, the plugin can rebuild the file as it was before and compare
 * its hash with the one recorded before the patch ran. A patch that was not applied to exactly that
 * file, or a file changed since, does not come back as the recorded one.
 *
 * @param {string} text - The file after the change.
 * @param {Chunk[]} chunks - The chunks of one hunk, in patch order.
 * @returns {string | null} The file before the change, or null when the chunks do not match.
 */
export function unapplyChunks(text, chunks) {
  return applyChunks(
    text,
    chunks.map((chunk) => ({ context: chunk.context, old: chunk.new, new: chunk.old, eof: chunk.eof })),
  );
}
