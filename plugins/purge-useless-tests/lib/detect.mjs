import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";

/** Largest file, in bytes, that is hashed, read or sent. */
export const MAX_FILE_BYTES = 1024 * 1024;

/** Largest judge input in characters: test file plus subject plus question text. */
export const INPUT_BUDGET_CHARS = 24000;

const TEST_DIRECTORIES = new Set(["test", "tests", "__tests__", "spec", "specs"]);
const TEST_WORDS = new Set(["test", "tests", "spec", "specs"]);
const MIRROR_DIRECTORIES = ["src", "lib", "app", "main"];
/** Files that hold data or secrets, never "the code a test is about". */
const DATA_EXTENSIONS = new Set([".json", ".jsonc", ".yaml", ".yml", ".toml", ".ini", ".env", ".lock", ".md", ".txt", ".csv", ".pem", ".key", ".crt", ".p12", ".map"]);
const GENERIC_NAMES = new Set(["index", "main", "utils", "util", "helpers", "common", "types", "mod", "lib", "init"]);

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
 * Says whether a path follows a test-file convention of any language.
 *
 * Exists because the plugin judges test files only, without a per-language parser.
 * Runs at turn end for every created file; called by `onStop`.
 *
 * @param path - Project-relative path with forward slashes.
 * @returns True for a `test`/`tests`/`__tests__`/`spec` directory segment or a test word in the name.
 *
 * @example
 * ```js
 * isTestPath("src/isBoolean.test.ts"); // true
 * isTestPath("src/latest.ts"); // false
 * ```
 */
export function isTestPath(path) {
  const segments = path.split("/");
  const name = segments.pop();
  return segments.some((segment) => TEST_DIRECTORIES.has(segment)) || hasTestWord(name);
}

/**
 * Matches a project-relative path against a glob from the project's `keep` list.
 *
 * @param rawGlob - Pattern using `**`, `*` and `?`; a leading `./` is ignored and a trailing `/` means everything below.
 * @param path - Project-relative path with forward slashes.
 * @returns True when the whole path matches.
 *
 * @example
 * ```js
 * matchesGlob("test/contract/**", "test/contract/api.test.ts"); // true
 * ```
 */
export function matchesGlob(rawGlob, path) {
  // `./tests/**` and `tests/` mean what they look like
  let glob = rawGlob.replace(/^\.\//, "");
  if (glob.endsWith("/")) glob += "**";
  let pattern = "";
  for (let index = 0; index < glob.length; index += 1) {
    const character = glob[index];
    if (character === "*" && glob[index + 1] === "*") {
      // `**/` also matches no directory at all
      if (glob[index + 2] === "/") {
        pattern += "(?:.*/)?";
        index += 2;
      } else {
        pattern += ".*";
        index += 1;
      }
    } else if (character === "*") pattern += "[^/]*";
    else if (character === "?") pattern += "[^/]";
    else pattern += character.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${pattern}$`, "s").test(path);
}

/**
 * Says whether text contains at least one recognisable test case.
 *
 * Exists so a fixture or helper under `tests/` is never judged: the purge questions say
 * "every test", which is vacuously true for a file with none. Called by `onStop`.
 *
 * @param text - File contents.
 * @returns True for `test(`, `it(`, `def test_`, `func Test`, `@Test`, `#[test]`, `it "..."`.
 */
export function hasTestCase(text) {
  // `(?<![.\w])` keeps `pattern.test(value)` from counting as a test case
  return /(?<![.\w])(?:test|it|specify)\s*(?:\.\w+\s*)*\(|\bdef\s+test_\w*|\bfunc\s+Test\w*\s*\(|@Test\b|#\[(?:\w+::)?test\]|\b(?:it|test|specify)\s+["']/.test(
    text,
  );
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
 * @param exactName - File name the test imported with its extension, when it gave one.
 * @returns Absolute paths: one when unambiguous, several when not, none when absent.
 */
function subjectsIn(directory, base, preferredExtension, exactName = "") {
  let entries = [];
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  // Regular source files only: no directories, links, dotfiles, data or secret files
  const names = entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith(".") && !DATA_EXTENSIONS.has(extname(entry.name).toLowerCase()))
    .map((entry) => entry.name);
  // The test named the file with its extension: that file or nothing
  if (exactName && names.includes(exactName) && !hasTestWord(exactName)) return [join(directory, exactName)];
  const matches = names.filter(
    (name) => name.slice(0, name.length - extname(name).length) === base && !hasTestWord(name),
  );
  const preferred = matches.filter((name) => extname(name) === preferredExtension);
  // One file with the test's own extension beats a stylesheet or a compiled copy beside it
  const chosen = preferred.length === 1 ? preferred : matches;
  return chosen.map((name) => join(directory, name));
}

/**
 * Collects the module paths a test file imports.
 *
 * @param text - Test file contents.
 * @returns `relative` specifiers (start with `.`) and `absolute` ones (package or module names).
 */
function importsOf(text) {
  const relativeSpecifiers = [];
  const absoluteSpecifiers = [];
  // JavaScript, TypeScript, Ruby: a quoted specifier after from / import / require / require_relative
  for (const match of text.matchAll(/\b(from|import|require|require_relative)\s*\(?\s*["']([^"']+)["']/g)) {
    const specifier = match[1] === "require_relative" && !match[2].startsWith(".") ? `./${match[2]}` : match[2];
    (specifier.startsWith(".") ? relativeSpecifiers : absoluteSpecifiers).push(specifier);
  }
  // Python, Java, Kotlin: dotted module names, with leading dots for a relative import
  for (const match of text.matchAll(/^\s*(?:from|import)\s+(\.*)([A-Za-z_][\w.]*)?(?:\s+import\s+([\w, ]+))?/gm)) {
    const [, dots, moduleName = "", names = ""] = match;
    if (dots) {
      const prefix = dots.length === 1 ? "./" : "../".repeat(dots.length - 1);
      // `from . import foo` names the module after `import`
      const modules = moduleName ? [moduleName] : names.split(",").map((name) => name.trim());
      for (const name of modules.filter(Boolean)) relativeSpecifiers.push(prefix + name.replaceAll(".", "/"));
    } else if (moduleName) {
      absoluteSpecifiers.push(moduleName.replaceAll(".", "/"));
    }
  }
  return { relative: relativeSpecifiers, absolute: absoluteSpecifiers };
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
 * @returns `{status: "found", path, text}` or `{status: "none" | "ambiguous" | "too-large"}`.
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
  const imports = importsOf(testText);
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
        .map((path) => join(root, path));
    }
  }

  // A test is never its own subject
  const unique = [...new Set(found)].filter((file) => file !== testFile);
  if (unique.length === 0) return { status: "none" };
  if (unique.length > 1) return { status: "ambiguous" };
  let real;
  let stats;
  try {
    real = realpathSync(unique[0]);
    stats = statSync(real);
  } catch {
    return { status: "none" };
  }
  // Links are followed before the check, so a linked directory cannot lead outside the project
  const fromRoot = relative(realpathSync(root), real);
  if (fromRoot.startsWith("..") || !stats.isFile()) return { status: "none" };
  // The whole subject must be sent or none of it
  if (stats.size > MAX_FILE_BYTES) return { status: "too-large" };
  return { status: "found", path: fromRoot.split(sep).join("/"), text: readFileSync(real, "utf8") };
}
