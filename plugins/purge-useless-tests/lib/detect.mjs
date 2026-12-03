import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** Largest file, in bytes, that is hashed, read or sent. */
export const MAX_FILE_BYTES = 1024 * 1024;

/** Largest judge input in characters: test file plus subject plus question text. */
export const INPUT_BUDGET_CHARS = 24000;

const TEST_DIRECTORIES = new Set(["test", "tests", "__tests__", "spec", "specs"]);
const TEST_WORDS = new Set(["test", "tests", "spec", "specs"]);
const MIRROR_DIRECTORIES = ["src", "lib", "app", "main"];
/**
 * Extensions of program code, the only kind of file ever sent as "the code a test is about".
 *
 * A list of what is allowed, not of what is refused: a key, a certificate, a database, a
 * data file or a file without an extension is left out without anyone having to think of it.
 */
const SOURCE_EXTENSIONS = new Set([
  ...[".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".vue", ".svelte", ".astro"],
  ...[".py", ".rb", ".go", ".rs", ".java", ".kt", ".kts", ".scala", ".groovy", ".swift", ".m", ".mm"],
  ...[".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".hh", ".cs", ".fs", ".vb", ".php", ".pl", ".pm"],
  ...[".lua", ".dart", ".ex", ".exs", ".erl", ".clj", ".cljs", ".cljc", ".hs", ".ml", ".elm", ".r"],
  ...[".jl", ".sh", ".bash", ".zsh", ".ps1", ".zig", ".nim", ".cr", ".sol"],
]);
/** A TypeScript source is imported under the JavaScript name it compiles to. */
const TYPESCRIPT_FOR = { ".js": [".ts", ".tsx"], ".jsx": [".tsx"], ".mjs": [".mts"], ".cjs": [".cts"] };
/** Extensions of languages that import one another: a test and the code it tests share a line. */
const LANGUAGES = [
  [".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".vue", ".svelte", ".astro"],
  [".java", ".kt", ".kts", ".scala", ".groovy"],
  [".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".hh", ".m", ".mm"],
  [".cs", ".fs", ".vb"],
  [".ex", ".exs", ".erl"],
  [".clj", ".cljs", ".cljc"],
  [".sh", ".bash", ".zsh"],
];
/** Languages whose comments start with `//` or `/*`. */
const SLASH_COMMENTS = new Set([
  ...LANGUAGES[0],
  ...LANGUAGES[1],
  ...LANGUAGES[2],
  ...[".go", ".rs", ".swift", ".cs", ".fs", ".php", ".dart", ".zig", ".sol"],
]);
/** Languages whose comments start with `--`: Lua, Haskell, Elm. */
const DASH_COMMENTS = new Set([".lua", ".hs", ".elm"]);
/** Languages whose comments start with `;`: Clojure. */
const SEMICOLON_COMMENTS = new Set([".clj", ".cljs", ".cljc"]);
/** Languages whose comments start with `#`. */
const HASH_COMMENTS = new Set([".py", ".rb", ".pl", ".pm", ".ex", ".exs", ".cr", ".nim", ".jl", ".r", ".sh", ".bash", ".zsh", ".ps1"]);
/** Languages in which `'` opens a text of any length; elsewhere it holds one character. */
const SINGLE_QUOTED_TEXT = new Set([...LANGUAGES[0], ...HASH_COMMENTS, ".groovy", ".php", ".dart", ".lua", ".sol"]);
/** Languages in which a quoted text may run over several lines. */
const LONG_TEXT = new Set([...HASH_COMMENTS, ".php"]);
const GENERIC_NAMES = new Set(["index", "main", "utils", "util", "helpers", "common", "types", "mod", "lib", "init"]);
/**
 * What a path may be made of to be shown to Claude inside a command: letters, combining marks and
 * digits of any script (macOS stores `ガ` as `カ` and a mark), and the signs `_@%+=:,./ ()[]~$-`.
 */
const SHELL_SAFE_PATH = /^[\p{L}\p{M}\p{N}_@%+=:,.\/ ()\[\]~$-]+$/u;

/**
 * Says whether a path can be shown to Claude inside a command without a shell or a reader misreading it.
 *
 * Exists because the send-back puts the path in a command (`shasum -a 256 '<path>'`) and in a list,
 * so a quote, a line break, a control character or a command substitution in it could change what
 * runs or what is read. A `$` is let through (`users.$id.test.tsx`) because inside the single quotes
 * of the command it is literal; `$(` is not, whatever the quotes. Called by `onStop` for every test
 * file, and by the message that names the project directory.
 *
 * @param path - A project-relative path with forward slashes, or an absolute directory.
 * @returns True when every character is on the list above and no `$(` starts a substitution.
 *
 * @example
 * ```js
 * isShellSafePath("src/users.$id.test.tsx"); // true
 * isShellSafePath("src/$(id)/a.test.ts"); // false
 * ```
 */
export function isShellSafePath(path) {
  return SHELL_SAFE_PATH.test(path) && !path.includes("$(");
}

/**
 * Splits a file name into lowercase words at punctuation and camel-case boundaries.
 *
 * @param name - File name, with or without extensions.
 * @returns The words, for example `FooTest.java` gives `foo`, `test`, `java`.
 */
function words(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

/**
 * Says whether a file name marks itself as a test (`foo.test.ts`, `test_foo.py`, `FooTest.java`).
 *
 * @param name - File name without directories.
 * @returns True when `test` or `spec` is a separate word of the name.
 */
function hasTestWord(name) {
  return words(name).some((word) => TEST_WORDS.has(word));
}

/**
 * Says whether a file name is that of program code which may be sent.
 *
 * @param name - File name without directories.
 * @returns True for a name that is not hidden and ends in a source extension.
 */
function isSourceName(name) {
  return !name.startsWith(".") && SOURCE_EXTENSIONS.has(extname(name).toLowerCase());
}

/**
 * Lists the extensions a subject may have for a test file of one language.
 *
 * @param extension - The test file's extension, in lowercase.
 * @returns That language's extensions; the extension alone when no other language shares files with it.
 */
function languageOf(extension) {
  return LANGUAGES.find((extensions) => extensions.includes(extension)) ?? [extension];
}

/**
 * Says whether a path follows a test-file convention of any language.
 *
 * Exists because the plugin judges test files only, without a per-language parser.
 * Runs before a write and at turn end for every created file; called by `onPreToolUse` and `onStop`.
 *
 * @param path - Project-relative path with forward slashes.
 * @returns True for program code with a test word in its name, or in a
 *   `test`/`tests`/`__tests__`/`spec` directory where the directory alone makes a test
 *   (JavaScript and TypeScript, Rust). Elsewhere a file without the word is a helper
 *   (`tests/conftest.py`).
 *
 * @example
 * ```js
 * isTestPath("src/isBoolean.test.ts"); // true
 * isTestPath("src/latest.ts"); // false
 * isTestPath("tests/notes.test.md"); // false
 * ```
 */
export function isTestPath(path) {
  const segments = path.split("/");
  const name = segments.pop();
  // A document, data or configuration file is no test, whatever it is called
  if (!isSourceName(name)) return false;
  if (hasTestWord(name)) return true;
  const extension = extname(name).toLowerCase();
  const isNamedByDirectory = LANGUAGES[0].includes(extension) || extension === ".rs";
  return isNamedByDirectory && segments.some((segment) => TEST_DIRECTORIES.has(segment));
}

/**
 * Matches a project-relative path against a glob from the project's `keep` list.
 *
 * Letter case and the way accents are composed make no difference: on a disk that ignores
 * them, a tool may spell a protected path in another way, and protecting one file too many
 * costs nothing. Runs at turn end; called by `onStop`.
 *
 * @param rawGlob - Pattern using `**`, `*` and `?`, from the project root; a leading `./` is ignored, a
 *   trailing `/` means everything below, and a pattern with no `*` or `?` names a file or a directory
 *   and everything below it.
 * @param path - Project-relative path with forward slashes.
 * @returns True when the whole path matches.
 *
 * @example
 * ```js
 * matchesGlob("test/contract/**", "test/contract/api.test.ts"); // true
 * matchesGlob("test/contract", "test/contract/api.test.ts"); // true
 * matchesGlob("*.golden.test.ts", "src/a.golden.test.ts"); // false: `*` stops at a `/`
 * ```
 */
export function matchesGlob(rawGlob, path) {
  // `./tests/**` and `tests/` mean what they look like
  let glob = rawGlob.normalize("NFC").replace(/^\.\//, "").toLowerCase();
  if (glob.endsWith("/")) glob += "**";
  const text = path.normalize("NFC").toLowerCase();
  // With no wildcard the pattern names a file, or a directory and everything below it
  if (!/[*?]/.test(glob)) return text === glob || text.startsWith(`${glob}/`);
  // By code point, as the path allowlist is: `?` matches one letter, not half of a letter outside the basic plane
  const patternChars = Array.from(glob);
  const pathChars = Array.from(text);
  // reached[n]: the pattern read so far can match exactly the first n characters. Every part of the pattern
  // moves over the path once, so no pattern a project brings can make the turn end wait
  let reached = Array.from({ length: pathChars.length + 1 }, (_, count) => count === 0);
  for (let index = 0; index < patternChars.length; index += 1) {
    // `**/` also matches no directory at all
    const isDirectories = patternChars[index] === "*" && patternChars[index + 1] === "*" && patternChars[index + 2] === "/";
    const isAnything = !isDirectories && patternChars[index] === "*" && patternChars[index + 1] === "*";
    const character = patternChars[index];
    const next = new Array(pathChars.length + 1).fill(false);
    // Whether the pattern so far can end anywhere before the character at hand
    let isOpen = false;
    for (let count = 0; count <= pathChars.length; count += 1) {
      const last = pathChars[count - 1];
      if (isDirectories) next[count] = reached[count] || (last === "/" && isOpen);
      else if (isAnything) next[count] = reached[count] || isOpen;
      else if (character === "*") next[count] = reached[count] || (count > 0 && next[count - 1] && last !== "/");
      else next[count] = count > 0 && reached[count - 1] && (character === "?" ? last !== "/" : last === character);
      isOpen ||= reached[count];
    }
    reached = next;
    // The signs already read as one part of the pattern
    if (isDirectories) index += 2;
    else if (isAnything) index += 1;
  }
  return reached[pathChars.length];
}

/**
 * Finds where a quoted text ends.
 *
 * @param text - File contents.
 * @param from - Index just after the opening quote.
 * @param quote - The closing quote, one or three characters.
 * @param isLong - Whether the text may run over several lines.
 * @param hasEscapes - Whether a backslash protects the character after it.
 * @returns Index just after the closing quote; the end of the line or of the file when it never closes.
 */
function endOfQuoted(text, from, quote, isLong, hasEscapes) {
  let index = from;
  while (index < text.length) {
    if (hasEscapes && text[index] === "\\") index += 2;
    else if (text.startsWith(quote, index)) return index + quote.length;
    // An apostrophe in plain words closes at the end of its line instead of swallowing the file
    else if (!isLong && text[index] === "\n") return index;
    else index += 1;
  }
  return text.length;
}

/**
 * Finds where a JavaScript template literal ends, code inside `${}` included.
 *
 * @param text - File contents.
 * @param from - Index just after the opening backtick.
 * @returns Index just after the closing backtick, or the end of the file.
 */
function endOfTemplate(text, from) {
  let index = from;
  // Braces open inside each `${}` that is still open, innermost last
  const open = [];
  while (index < text.length) {
    const character = text[index];
    if (open.length === 0 || open.at(-1) === "`") {
      // Inside the template's own text
      if (character === "\\") index += 2;
      else if (character === "`") {
        index += 1;
        if (open.length === 0) return index;
        open.pop();
      } else if (text.startsWith("${", index)) {
        open.push("{");
        index += 2;
      } else index += 1;
    } else {
      // Inside the code of a `${}`
      if (character === "}") open.pop();
      else if (character === "{" || character === "`") open.push(character);
      const isQuote = character === '"' || character === "'";
      index = isQuote ? endOfQuoted(text, index + 1, character, false, true) : index + 1;
    }
  }
  return text.length;
}

/**
 * Finds where a JavaScript regular expression literal ends.
 *
 * @param text - File contents.
 * @param from - Index just after the opening slash.
 * @returns Index just after the closing slash, or -1 when the line ends first (then the slash is a division).
 */
function endOfRegex(text, from) {
  let isInClass = false;
  for (let index = from; index < text.length && text[index] !== "\n"; index += 1) {
    if (text[index] === "\\") index += 1;
    else if (text[index] === "[") isInClass = true;
    else if (text[index] === "]") isInClass = false;
    else if (text[index] === "/" && !isInClass) return index + 1;
  }
  return -1;
}

/**
 * Removes what is written about the code from a file: comments, and the contents of quoted texts.
 *
 * Exists because words such as `it (` in a comment or a text are not a test case, and a helper
 * that merely mentions one must not be judged as a test. It is no parser: where it misreads a
 * file it loses code, and a file in which no test case is left is kept. Called by
 * {@link hasTestCase}.
 *
 * @param text - File contents.
 * @param extension - The file's extension, in lowercase.
 * @param texts - Optional map that receives, for each quoted text, what stood between its quotes,
 *   by the index in the returned code of its opening quote.
 * @returns The code, with the quotes left in place and nothing between them; an empty string
 *   for a language whose comments are not known here.
 */
function codeOnly(text, extension, texts = null) {
  const hasSlash = SLASH_COMMENTS.has(extension);
  const hasHash = HASH_COMMENTS.has(extension);
  const hasDash = DASH_COMMENTS.has(extension);
  const hasSemicolon = SEMICOLON_COMMENTS.has(extension);
  // Erlang `%`, Visual Basic `'`, and the block comments of Haskell and Elm `{- -}` and of OCaml and F# `(* *)`
  const hasPercent = extension === ".erl";
  const hasApostrophe = extension === ".vb";
  const hasBraceBlock = extension === ".hs" || extension === ".elm";
  const hasParenBlock = extension === ".ml" || extension === ".fs";
  if (!hasSlash && !hasHash && !hasDash && !hasSemicolon && !hasPercent && !hasApostrophe && !hasParenBlock) return "";
  const isScript = LANGUAGES[0].includes(extension);
  const isLong = LONG_TEXT.has(extension);
  const endOfLine = (from) => (text.indexOf("\n", from) === -1 ? text.length : text.indexOf("\n", from));
  const after = (found, length) => (found === -1 ? text.length : found + length);
  let out = "";
  let index = 0;
  while (index < text.length) {
    const character = text[index];
    if (hasSlash && text.startsWith("//", index)) index = endOfLine(index);
    else if (hasSlash && text.startsWith("/*", index)) index = after(text.indexOf("*/", index + 2), 2);
    else if (extension === ".lua" && text.startsWith("--[[", index)) index = after(text.indexOf("]]", index + 4), 2);
    else if (hasBraceBlock && text.startsWith("{-", index)) index = after(text.indexOf("-}", index + 2), 2);
    else if (hasParenBlock && text.startsWith("(*", index)) index = after(text.indexOf("*)", index + 2), 2);
    else if (hasDash && text.startsWith("--", index)) index = endOfLine(index);
    else if ((hasSemicolon && character === ";") || (hasPercent && character === "%") || (hasApostrophe && character === "'")) index = endOfLine(index);
    else if (hasHash && character === "#") index = endOfLine(index);
    else if (hasHash || extension === ".php") {
      // A here-document: lines of text up to the line that repeats its name
      const name = /^<<<?[-~]?["'`]?([A-Za-z_]\w*)/.exec(text.slice(index, index + 80))?.[1];
      if (name !== undefined) {
        const close = new RegExp(`\\n[ \\t]*${name}\\b`, "g");
        close.lastIndex = endOfLine(index);
        index = close.exec(text) === null ? text.length : close.lastIndex;
        out += "\n";
        continue;
      }
      index = quotedOrCode();
    } else if (isScript && character === "/" && /(?:^|[(,=:[!&|?{};+*%<>~^\n-]|\b(?:return|typeof|case|in|of|delete|void|throw|do|else|yield|await))[ \t]*$/.test(out.slice(-40))) {
      // A slash where a value is expected starts a regular expression
      const end = endOfRegex(text, index + 1);
      out += "/";
      index = end === -1 ? index + 1 : end;
    } else index = quotedOrCode();
  }
  return out;

  /** Copies one character of code, or skips one quoted text; returns where to go on. */
  function quotedOrCode() {
    const character = text[index];
    const isQuote = character === '"' || character === "'" || character === "`";
    if (!isQuote) {
      out += character;
      return index + 1;
    }
    const triple = character.repeat(3);
    if (character !== "`" && text.startsWith(triple, index) && (character === '"' || SINGLE_QUOTED_TEXT.has(extension))) {
      out += character + character;
      return endOfQuoted(text, index + 3, triple, true, hasHash);
    }
    if (extension === ".rs" && character === '"') {
      // A raw text ends at its quote followed by as many `#` as it opened with
      const marks = /\bb?r(#*)$/.exec(out.slice(-20))?.[1];
      if (marks !== undefined) {
        out += character + character;
        return after(text.indexOf(`"${marks}`, index + 1), 1 + marks.length);
      }
    }
    if (character === "'" && !SINGLE_QUOTED_TEXT.has(extension)) {
      // One character (`'a'`, `'\n'`); without its closing quote it is a lifetime or a label
      const one = /^'(?:\\[^\n]{1,10}?|[^\\'\n])'/u.exec(text.slice(index, index + 16))?.[0];
      out += character;
      return index + (one === undefined ? 1 : one.length);
    }
    const quoteAt = out.length;
    out += character + character;
    let end;
    if (character === "`") {
      // A template in JavaScript, plain text in Go and shell
      end = isScript ? endOfTemplate(text, index + 1) : endOfQuoted(text, index + 1, "`", true, hasHash);
    } else end = endOfQuoted(text, index + 1, character, isLong, true);
    // What stood between the quotes is kept on the side, for the one reader that needs it: the name in an import
    texts?.set(quoteAt, text.slice(index + 1, end - 1));
    return end;
  }
}

/**
 * Test cases as code, with every quoted text already emptied.
 *
 * A JavaScript case has its title as a text (`it(""`), so a helper that calls `it(name, run)`
 * is no test; `.each` and `.for` take their rows first. `(?<![.\w])` keeps
 * `pattern.test("value")` from counting, so the runners that offer `test` as a method are named.
 */
const TEST_CASES = [
  /(?<![.\w])(?:test|it|specify)(?:\.\w{1,30}){0,4}\s{0,20}\(\s{0,200}["'`]/,
  /(?<![.\w])(?:test|it)(?:\.\w{1,30}){0,3}\.(?:each|for)\b/,
  /\b(?:Deno|QUnit|tap)\.test(?:\.\w{1,30}){0,3}\s{0,20}\(/,
  /\bdef\s{1,20}test_\w{0,200}/,
  /\bfunc\s{1,20}Test\w{0,200}\s{0,20}\(/,
  /@Test\b/,
  /#\[(?:\w{1,60}::)?test\]/,
  /(?<![.\w])(?:it|test|specify)\s{1,20}["']/,
];

/**
 * Says whether a file contains at least one recognisable test case.
 *
 * Exists so a fixture or helper under `tests/` is never judged: the purge questions say
 * "every test", which is vacuously true for a file with none. Runs at turn end per candidate,
 * after its size was checked; called by `onStop`.
 *
 * @param text - File contents.
 * @param extension - The file's extension, as in its name.
 * @returns True for `test("…"`, `it("…"`, `test.each`, `Deno.test(`, `def test_`, `func Test`,
 *   `@Test`, `#[test]`, `it "..."`, outside comments and quoted texts.
 */
export function hasTestCase(text, extension) {
  const code = codeOnly(text, extension.toLowerCase());
  return TEST_CASES.some((shape) => shape.test(code));
}

/**
 * Derives the name of the code a test file is about from the test file's own name.
 *
 * @param testName - File name such as `isBoolean.test.ts`, `test_foo.py`, `FooTest.java`.
 * @returns The subject's base name (`isBoolean`, `foo`, `Foo`), or an empty string.
 */
export function subjectBaseName(testName) {
  const parts = testName.split(".");
  // Drop the extension, then dotted test markers such as `.test` and `.spec`
  if (parts.length > 1) parts.pop();
  const stem = parts.filter((part) => !TEST_WORDS.has(part.toLowerCase())).join(".");
  return stem
    .replace(/^(?:test|spec)[_-]/i, "")
    .replace(/[_-](?:tests?|specs?)$/i, "")
    .replace(/(?<=[a-z0-9])(?:Tests?|Specs?)$/, "");
}

/**
 * Lists the files in one directory that could be the subject.
 *
 * @param directory - Absolute directory.
 * @param base - Subject base name from {@link subjectBaseName}.
 * @param preferredExtension - The test file's extension; a single match with it wins.
 * @param importedName - File name as the test imported it, when it imported the subject.
 * @returns Absolute paths: one when unambiguous, several when not, none when absent.
 */
function subjectsIn(directory, base, preferredExtension, importedName = "") {
  let entries = [];
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  // Regular source files only: no directories, links, dotfiles, data or key files, no other tests
  // and of the test's own language: a namesake in another one is not what the test is about
  const language = languageOf(preferredExtension.toLowerCase());
  const names = entries
    .filter((entry) => entry.isFile() && isSourceName(entry.name) && !hasTestWord(entry.name))
    .map((entry) => entry.name)
    .filter((name) => language.includes(extname(name).toLowerCase()));
  const stemOf = (name) => name.slice(0, name.length - extname(name).length);
  const importedExtension = extname(importedName).toLowerCase();
  if (importedExtension !== "") {
    // The import names a file with its extension: that file, or the TypeScript source it
    // stands for, and never another file that merely shares the name
    if (names.includes(importedName)) return [join(directory, importedName)];
    const sources = TYPESCRIPT_FOR[importedExtension] ?? [];
    return names
      .filter((name) => stemOf(name) === base && sources.includes(extname(name).toLowerCase()))
      .map((name) => join(directory, name));
  }
  const matches = names.filter((name) => stemOf(name) === base);
  const preferred = matches.filter((name) => extname(name) === preferredExtension);
  // One file with the test's own extension beats a compiled copy beside it
  const chosen = preferred.length === 1 ? preferred : matches;
  return chosen.map((name) => join(directory, name));
}

/**
 * Says whether the bytes of a file are plain text in UTF-8: no NUL byte, and no sequence that is
 * not valid UTF-8.
 *
 * Exists because the scans that run before a request read UTF-8 text. A file in another encoding
 * (UTF-16, Latin-1) cannot be scanned reliably, so it is kept and never sent. Called by
 * {@link readRegularFile} for the code under test and by `onStop` for the test file.
 *
 * @param bytes - The file's bytes.
 * @returns True for a file that is UTF-8 text throughout. A replacement character the author wrote
 *   is valid text; one that decoding had to put in place of invalid bytes is not.
 *
 * @example
 * ```js
 * isPlainText(Buffer.from("café")); // true
 * isPlainText(Buffer.from("ab", "utf16le")); // false
 * ```
 */
export function isPlainText(bytes) {
  if (bytes.includes(0)) return false;
  try {
    // Strict: an invalid sequence throws, and a valid U+FFFD that the author wrote is not taken for one
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads a file through one open handle, so the bytes are those of the file that was checked.
 *
 * Exists because checking a path and then reading it by name leaves a gap in which a link
 * could be put in its place, and its target sent. Called by {@link findSubject}.
 *
 * @param real - Absolute path with every link already resolved.
 * @returns `{status: "found", text}`, `{status: "too-large"}`, `{status: "not-text"}` or `{status: "none"}`.
 */
function readRegularFile(real) {
  let descriptor;
  try {
    // The last part of the path must be the file itself, not a link put there after the checks
    descriptor = openSync(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const opened = fstatSync(descriptor);
    if (!opened.isFile()) return { status: "none" };
    // The whole subject must be sent or none of it
    if (opened.size > MAX_FILE_BYTES) return { status: "too-large" };
    const bytes = readFileSync(descriptor);
    // It grew while being read
    if (bytes.length > MAX_FILE_BYTES) return { status: "too-large" };
    const now = lstatSync(real);
    // The path must still lead, through no link, to the very file that was read
    if (realpathSync(real) !== real || now.ino !== opened.ino || now.dev !== opened.dev) return { status: "none" };
    // Text in another encoding is not read, and not sent
    if (!isPlainText(bytes)) return { status: "not-text" };
    return { status: "found", text: bytes.toString("utf8") };
  } catch {
    return { status: "none" };
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

/**
 * Collects the module paths a test file imports.
 *
 * Reads the code only: an import written in a comment or inside a text is not one, and must not
 * decide which file is sent as the code under test. A language whose comments are not known here
 * has no imports.
 *
 * @param text - Test file contents.
 * @param extension - The file's extension, as in its name.
 * @returns `relative` specifiers (start with `.`) and `absolute` ones (package or module names).
 */
function importsOf(text, extension) {
  const relativeSpecifiers = [];
  const absoluteSpecifiers = [];
  // Every text in the code is empty; what stood in each is kept by the place of its opening quote
  const quoted = new Map();
  const code = codeOnly(text, extension.toLowerCase(), quoted);
  // An import written inside `${...}` of a template is code, and the reader empties templates: the subject cannot be chosen
  const isHidden = LANGUAGES[0].includes(extension.toLowerCase()) && /\$\{[^`]{0,500}?\b(?:import|require)\b/.test(text);
  // JavaScript, TypeScript, Ruby: a quoted specifier after from / import / require / require_relative
  for (const match of code.matchAll(/\b(from|import|require|require_relative)\s*\(?\s*(["'`])\2/g)) {
    const written = quoted.get(match.index + match[0].length - 2);
    if (written === undefined || written === "") continue;
    const specifier = match[1] === "require_relative" && !written.startsWith(".") ? `./${written}` : written;
    (specifier.startsWith(".") ? relativeSpecifiers : absoluteSpecifiers).push(specifier);
  }
  // Python, Java, Kotlin: dotted module names, with leading dots for a relative import. Only spaces
  // and tabs may stand before the word: a pattern that also takes line breaks is slow on blank lines
  for (const match of code.matchAll(/^[ \t]{0,200}(?:from|import)[ \t]{1,20}(\.{0,20})([A-Za-z_][\w.]{0,300})?(?:[ \t]{1,20}import[ \t]{1,20}(?:\(([^)]{0,2000})|([\w, \t]{1,500})))?/gm)) {
    const [, dots, moduleName = "", listed, inline = ""] = match;
    // `import a as b, c`: the name before `as` is the module's own
    const names = (listed ?? inline).split(",").map((name) => name.trim().split(/\s+/)[0]).filter(Boolean);
    const modulePath = moduleName.replaceAll(".", "/");
    if (dots) {
      const prefix = dots.length === 1 ? "./" : "../".repeat(dots.length - 1);
      // `from . import foo` names the module after `import`
      const modules = moduleName ? [modulePath] : names;
      for (const name of modules) relativeSpecifiers.push(prefix + name);
    } else if (moduleName) {
      // `from package import name` may bring in the module `package/name`
      absoluteSpecifiers.push(modulePath, ...names.map((name) => `${modulePath}/${name}`));
    }
  }
  return { relative: relativeSpecifiers, absolute: absoluteSpecifiers, isHidden };
}

/**
 * Last path segment of an import specifier, without a file extension.
 *
 * @param specifier - Import specifier such as `../src/isBoolean.js`.
 * @returns `isBoolean` for the example.
 */
function lastSegment(specifier) {
  const name = basename(specifier);
  return name.slice(0, name.length - extname(name).length);
}

/**
 * Finds the one file a test file is about, or says why none is used.
 *
 * Exists because the judge needs the code under test, and judging against the wrong file
 * could delete a useful test: every unclear case is a reason to keep. There is no
 * repository-wide search. Runs at turn end per candidate; called by `onStop`.
 *
 * @param root - Absolute project root; a subject outside it is never used.
 * @param testPath - Project-relative test file path.
 * @param testText - Test file contents.
 * @param sessionPaths - Project-relative paths the agent wrote in this session.
 * @returns `{status: "found", path, text}` or `{status: "none" | "ambiguous" | "too-large" | "not-text"}`.
 *
 * @example
 * ```js
 * findSubject("/repo", "src/isBoolean.test.ts", 'import { isBoolean } from "./isBoolean"', []);
 * // { status: "found", path: "src/isBoolean.ts", text: "..." }
 * ```
 */
export function findSubject(root, testPath, testText, sessionPaths) {
  const base = subjectBaseName(basename(testPath));
  if (!base) return { status: "none" };
  const testDirectory = join(root, dirname(testPath));
  const extension = extname(testPath);
  const imports = importsOf(testText, extension);
  // An import the reader cannot see may name the real subject: nothing is guessed
  if (imports.isHidden) return { status: "ambiguous" };
  const testFile = join(root, testPath);
  let found = [];

  const named = imports.relative.filter((specifier) => lastSegment(specifier) === base);
  if (named.length > 0) {
    // The test names its subject with a relative import: that exact place, nowhere else
    for (const specifier of named) {
      found.push(...subjectsIn(resolve(testDirectory, dirname(specifier)), base, extension, basename(specifier)));
    }
  } else if (imports.absolute.some((specifier) => lastSegment(specifier) === base)) {
    // The test imports the name from a package or module path this code cannot resolve
    return { status: "ambiguous" };
  } else if (imports.relative.length > 0) {
    // The test imports other files by path and none is its namesake: a name match would be a guess
    return { status: "none" };
  } else {
    found = subjectsIn(testDirectory, base, extension);
    if (found.length === 0) {
      // Mirrored source directory: drop the test directory segment or swap it for a source one
      const segments = dirname(testPath).split("/");
      segments.forEach((segment, index) => {
        if (!TEST_DIRECTORIES.has(segment)) return;
        for (const replacement of [null, ...MIRROR_DIRECTORIES]) {
          const mirrored = [...segments];
          if (replacement === null) mirrored.splice(index, 1);
          else mirrored[index] = replacement;
          found.push(...subjectsIn(join(root, ...mirrored), base, extension));
        }
      });
    }
    if (found.length === 0 && base.length >= 5 && !GENERIC_NAMES.has(base.toLowerCase())) {
      // A file the agent wrote this session with a distinctive matching name
      found = sessionPaths
        .filter((path) => lastSegment(path) === base && !hasTestWord(basename(path)))
        .filter((path) => languageOf(extension.toLowerCase()).includes(extname(path).toLowerCase()))
        .map((path) => join(root, path));
    }
  }

  // A test is never its own subject
  const unique = [...new Set(found)].filter((file) => file !== testFile);
  if (unique.length === 0) return { status: "none" };
  if (unique.length > 1) return { status: "ambiguous" };
  let real;
  let realRoot;
  try {
    real = realpathSync(unique[0]);
    realRoot = realpathSync(root);
  } catch {
    return { status: "none" };
  }
  // Links are followed before the check, so a linked directory cannot lead outside the project
  const fromRoot = relative(realRoot, real);
  if (fromRoot === "" || fromRoot.startsWith("..") || isAbsolute(fromRoot)) return { status: "none" };
  // However the file was found, only program code is sent: never a dotfile, a data file or a key
  if (!isSourceName(basename(real))) return { status: "none" };
  const read = readRegularFile(real);
  if (read.status !== "found") return read;
  return { status: "found", path: fromRoot.split(sep).join("/"), text: read.text };
}

/** Most files, and most bytes, read when looking for a file that uses what a test file defines. */
const MAX_USER_FILES = 200;
const MAX_USER_BYTES = 8 * 1024 * 1024;

/** Names a test runner calls on its own: a test case is not something another file uses. */
const TEST_ENTRY = /^(?:test_|Test[A-Z0-9_]|Benchmark[A-Z0-9_]|Example[A-Z0-9_]|Fuzz[A-Z0-9_])/;

/** What a JavaScript or TypeScript file lets others use: `export function name`, `export const name`, `export class name` and the like. */
const EXPORTED_DECLARATION =
  /^export\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|interface|type|enum|const|let|var|namespace)\s+([A-Za-z_$][\w$]*)/gm;

/**
 * What a file in any other language declares at the start of a line: `func name`, `def name`,
 * `class Name`, `type Name`, `var name`, `fun name` and the like. A Go method, whose name follows
 * the receiver in brackets, is not one.
 */
const TOP_LEVEL_DECLARATION =
  /^(?:(?:public|private|protected|internal|static|final|abstract|open|sealed|data|async|const|pub(?:\([\w:]+\))?|unsafe)\s+)*(?:func|fn|def|class|struct|trait|interface|enum|type|object|module|record|val|var|const|fun|let)\s+(?!\()([A-Za-z_]\w*)/gm;

/**
 * Lists the names a test file defines that another file could use: helpers, types, fixtures.
 *
 * Exists because a test file can hold a trivial test and also a helper that other test files call
 * (a Go `_test.go` file whose function the package's other tests use); deleting it would break
 * them. Reads declarations at the start of a line in the code, not in comments or texts. In
 * JavaScript and TypeScript only what is exported counts. It is no parser: it names what it can
 * see, and a name it misses is a user it cannot find. Called by {@link findUserOf}.
 *
 * @param text - Test file contents.
 * @param extension - The file's extension, as in its name.
 * @returns The names, without the names of test cases and without names of fewer than three letters.
 *
 * @example
 * ```js
 * declaredNames("func newFixture() int { return 1 }\nfunc TestA(t *testing.T) {}", ".go"); // ["newFixture"]
 * ```
 */
export function declaredNames(text, extension) {
  const lower = extension.toLowerCase();
  const code = codeOnly(text, lower);
  const isScript = LANGUAGES[0].includes(lower);
  const names = new Set();
  for (const match of code.matchAll(isScript ? EXPORTED_DECLARATION : TOP_LEVEL_DECLARATION)) names.add(match[1]);
  if (lower === ".go") {
    // `var ( a = 1 \n b = 2 )`, `const (...)` and `type (...)`: one name at the start of each line of the group
    for (const group of code.matchAll(/^(?:var|const|type)[ \t]*\(([^)]{0,4000})\)/gm)) {
      for (const line of group[1].split("\n")) {
        const name = /^[ \t]*([A-Za-z_]\w*)/.exec(line)?.[1];
        if (name !== undefined) names.add(name);
      }
    }
  }
  if (isScript) {
    // `export { a, b as c }` lets others use a and c
    for (const match of code.matchAll(/^export\s*\{([^}]{0,2000})\}/gm)) {
      for (const part of match[1].split(",")) {
        const name = part.trim().split(/\s+as\s+/).at(-1) ?? "";
        if (/^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
      }
    }
  }
  return [...names].filter((name) => name.length >= 3 && !TEST_ENTRY.test(name));
}

/**
 * Says whether a file imports another by a relative path.
 *
 * @param userText - Contents of the file that may import.
 * @param userPath - Its project-relative path.
 * @param targetPath - Project-relative path of the file that may be imported.
 * @param root - Absolute project root.
 * @returns True when a relative import of the user names the target, with or without an extension
 *   (`./a.test`, `./a.test.js` for `a.test.ts`).
 */
function importsFile(userText, userPath, targetPath, root) {
  const target = join(root, targetPath);
  const bare = (path) => path.slice(0, path.length - extname(path).length);
  return importsOf(userText, extname(userPath)).relative.some((specifier) => {
    const resolved = resolve(dirname(join(root, userPath)), specifier);
    return resolved === target || resolved === bare(target) || bare(resolved) === bare(target);
  });
}

/**
 * Looks for another file, written in this session, that uses something a test file defines.
 *
 * Exists because the two questions put to the decision model judge the tests only. A file that
 * holds a trivial test and a helper that another test calls must be left alone, however trivial
 * its test is. A user is a file that imports the test file by a relative path, or whose text holds
 * one of the names the test file declares (as a whole word: it is a guess that keeps a file, never
 * one that deletes; for Go only in the same directory, which is the same package). Only files
 * Claude wrote in this session are read, with a limit on how many.
 * Runs at turn end for a file about to be listed; called by `onStop`.
 *
 * @param root - Absolute project root.
 * @param testPath - Project-relative path of the test file about to be listed.
 * @param testText - Its contents.
 * @param otherPaths - Project-relative paths the agent wrote in this session.
 * @returns `{status: "used", by}` with the path of a user; `{status: "package-setup"}` for a Go
 *   file with `TestMain` or `init`; `{status: "unused"}`; or `{status: "unchecked"}` when more files
 *   than the limit would have to be read, or a file that may use it cannot be read.
 */
export function findUserOf(root, testPath, testText, otherPaths) {
  const names = declaredNames(testText, extname(testPath));
  const escaped = names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const uses = escaped.length === 0 ? null : new RegExp(`(?<![\\w$])(?:${escaped.join("|")})(?![\\w$])`);
  // A Go helper is seen by the files of its own package, which is its own directory, and by no other
  const isGo = extname(testPath).toLowerCase() === ".go";
  // `TestMain` and `init` of a Go test file run for every test of the package, with no call anyone could search for
  if (isGo && /^func\s+(?:TestMain|init)\s*\(/m.test(codeOnly(testText, ".go"))) return { status: "package-setup" };
  let files = 0;
  let bytes = 0;
  for (const path of otherPaths) {
    if (path === testPath || !isSourceName(basename(path))) continue;
    let stats;
    try {
      stats = lstatSync(join(root, path));
    } catch (error) {
      // Deleted since: nothing there to use anything. Any other failure leaves open whether it is a user
      if (error.code === "ENOENT" || error.code === "ENOTDIR") continue;
      return { status: "unchecked" };
    }
    // A directory with a source name cannot use anything
    if (stats.isDirectory()) continue;
    // A link, a file too large for the plugin to read or another kind of file may use it, and is not looked into: no answer
    if (!stats.isFile() || stats.size > MAX_FILE_BYTES) return { status: "unchecked" };
    files += 1;
    bytes += stats.size;
    // More to read than a turn end can afford: no answer, and the file stays
    if (files > MAX_USER_FILES || bytes > MAX_USER_BYTES) return { status: "unchecked" };
    let text;
    try {
      text = readFileSync(join(root, path), "utf8");
    } catch {
      // It exists and could not be read: it may be a user
      return { status: "unchecked" };
    }
    const isSeen = !isGo || dirname(path) === dirname(testPath);
    if ((isSeen && uses?.test(text)) || importsFile(text, path, testPath, root)) return { status: "used", by: path };
  }
  return { status: "unused" };
}
