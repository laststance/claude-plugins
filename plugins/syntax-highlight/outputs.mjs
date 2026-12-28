// Decides how an Output block is coloured: which Language the whole block is, and which Output shapes its lines may
// have. Shared by the hooks module (to skip blocks with nothing to colour) and tokenize.mjs (to colour them): no Node,
// no I/O. Every rule is deterministic: the same command and output always plan the same way.

import { ASSIGN, LIST_OPENERS, base, lex, programIndexOf, programOf } from './shell.mjs'

/**
 * @typedef {object} OutputPlan
 * @property {string | null} language - Language of the whole block, as a language id or file extension the worker
 *   resolves to a grammar (`md`, `json`, `diff`), or null when the command names none.
 * @property {string[]} shapes - Ids of the Output shapes the command can print (`ls`, `grep`, ...), in test order.
 * @property {string[]} counted - The files the command gave `wc`, as written (`release notes.md`).
 * @property {number[]} columns - For each of `counted`, how many counts its `wc` writes in a row (`wc -l`: 1, `wc`: 3),
 *   or 0 when the flags do not say.
 * @property {string[]} grepped - The files and folders a grep in the command searches, as written (`Makefile`).
 * @property {boolean} context - Whether a grep in the command can print context rows (`-A`, `-B`, `-C`, `--context`,
 *   `-3`, ...), or the command cannot be read.
 * @property {string[]} prefixes - What the greps in the command can print before a row, out of {@link GREP_PREFIXES}.
 */

// ---------- Output shapes ----------

/** What a grep can print before a row: the file and the line, the file alone, the line alone. */
const GREP_PREFIXES = ['path:line:', 'path:', 'line:']

/**
 * The TextMate patterns of the `grep` shape for the prefixes the grep can print, tried in order.
 *
 * The path of a hit ends at the first `:`, so a number inside it (`adr-0003-rows.md:5:`) is not the line. A context row's
 * path (`adr-0003-rows.md-6-text`) has no such end: it is read up to an extension, else up to the last number before a
 * blank, else up to the first number. Called for {@link SHAPES} and {@link shapeGrammars}.
 *
 * @param prefixes - Some of {@link GREP_PREFIXES}.
 * @param allowsContext - Whether the grep can print context rows.
 * @returns the grammar's patterns
 * @example
 * grepPatterns(['line:'], false).length // => 2: `12:`, and a hit that another program printed
 */
const grepPatterns = (prefixes, allowsContext) => {
  const path = { name: 'entity.name.type.path.grep' }
  const line = { name: 'constant.numeric.line.grep' }
  const separator = { name: 'punctuation.separator.grep' }
  const hit = match => ({ match, captures: { 1: path, 2: separator, 3: line, 4: separator } })
  const hasPath = prefixes.includes('path:')
  // a hit that some other program printed (`tsc | grep error`) takes the shape by its strong form, so it is read as one
  // unless the grep prints paths alone, when a number after the path is text (`a.log:12:30:45 ERROR`)
  const hasHits = prefixes.includes('path:line:') || !hasPath
  const hasLines = prefixes.includes('line:')
  return [
    ...(allowsContext ? [{ match: '^(--)$', captures: { 1: { name: 'comment.separator.grep' } } }] : []),
    ...(allowsContext && hasHits ? [hit('^([^:\\s]*?\\.[A-Za-z][A-Za-z0-9]*)(-)(\\d+)(-)')] : []),
    ...(hasLines ? [{ match: '^(\\d+)(:)', captures: { 1: line, 2: separator } }] : []),
    ...(hasHits ? [hit('^([^:\\s]+)(:)(\\d+)(:)')] : []),
    ...(allowsContext && hasLines ? [{ match: '^(\\d+)(-)', captures: { 1: line, 2: separator } }] : []),
    ...(allowsContext && hasHits ? [
      hit('^([^:\\s]+)(-)(\\d+)(-)'),
      hit('^([^:\\s][^:]*?\\.[A-Za-z][A-Za-z0-9]*)(-)(\\d+)(-)'),
    ] : []),
    ...(hasHits ? [hit('^([^:\\s][^:]*)(:)(\\d+)(:)')] : []),
    ...(allowsContext && hasHits ? [hit('^([^:\\s][^:]*?)(-)(\\d+)(-)')] : []),
    ...(hasPath ? [{ match: '^([^:\\s]*/[^:]*|[^:\\s/]+\\.[A-Za-z0-9]+)(:)', captures: { 1: path, 2: separator } }] : []),
  ]
}

const STRING = '"(?:[^"\\\\]|\\\\.)*"'
const PLUTIL_VALUE = [
  { match: STRING, name: 'string.quoted.double.plutil' },
  { match: '\\b(?:true|false)\\b', name: 'constant.language.plutil' },
  { match: '-?\\b\\d+(?:\\.\\d+)?\\b', name: 'constant.numeric.plutil' },
  { match: '<[0-9a-fA-F ]+>', name: 'constant.other.data.plutil' },
]

/**
 * The Output shapes, in the order a line is tested against them. `programs` turn a shape on when the command runs one
 * of them. Whether a line has the shape is two tests: `strong`, the rows nothing but this command prints (an `ls -l`
 * mode string, a `path:12:` hit), and `weak`, the looser rows prose can look like (a line ending in `:`, a bare `12:`),
 * or null. In a block with a Language only `strong` counts, so prose stays in the Language; without one, `strong` or
 * `weak` does. Each runs in linear time: the render hook tests every line synchronously, up to 200,000 characters.
 * `patterns` colour such a line (TextMate rules, one line at a time); their regex sources are read by both JavaScript
 * and oniguruma, so they keep to syntax both share.
 */
const SHAPES = [
  {
    id: 'ls',
    // `ls -l` / `ls -la`: mode, links, owner, group, size, date, name; `total N`; `dir:` headers of a multi-folder list
    programs: ['ls', 'gls'],
    strong: /^(?:[-bcdlpsD][-rwxsStT]{9}[@+.]?\s+\d+\s|total \d+$)/,
    // `total` followed by more, and a `dir:` header, which any prose line ending in `:` also looks like
    weak: /^(?:total \d|\S.*:$)/,
    patterns: [
      { match: '^(total)(\\s+)(\\S+)$', captures: { 1: { name: 'keyword.other.total.ls' }, 3: { name: 'constant.numeric.ls' } } },
      ...['d', 'l', 'x', 'f'].map(kind => ({
        match: `^(${kind === 'd' ? 'd' : kind === 'l' ? 'l' : '[-bcpsD]'})(${kind === 'x' ? '[-rwxsStT]{2}[xsS][-rwxsStT]{6}|[-rwxsStT]{5}[xsS][-rwxsStT]{3}|[-rwxsStT]{8}[xtT]' : '[-rwxsStT]{9}'})([@+.]?)(\\s+)(\\d+)(\\s+)(\\S+)(\\s+)(\\S+)(\\s+)(\\S+(?:,\\s*\\d+)?)(\\s+)(\\S+\\s+\\S+\\s+\\S+)(\\s)(.*)$`,
        captures: {
          1: { name: 'keyword.other.type.ls' },
          2: { name: 'storage.modifier.mode.ls' },
          3: { name: 'comment.xattr.ls' },
          5: { name: 'constant.numeric.links.ls' },
          7: { name: 'variable.other.owner.ls' },
          9: { name: 'variable.other.group.ls' },
          11: { name: 'constant.numeric.size.ls' },
          13: { name: 'comment.date.ls' },
          15: kind === 'd' ? { name: 'entity.name.type.directory.ls' }
            : kind === 'l' ? { patterns: [{ match: '(.*?)( -> )(.*)', captures: { 1: { name: 'entity.name.tag.symlink.ls' }, 2: { name: 'keyword.operator.arrow.ls' }, 3: { name: 'string.unquoted.target.ls' } } }] }
              : kind === 'x' ? { name: 'entity.name.function.executable.ls' } : {},
        },
      })),
      { match: '^(\\S.*)(:)$', captures: { 1: { name: 'entity.name.section.folder.ls' } } },
    ],
  },
  {
    id: 'plutil',
    // `plutil -p`: `"key" => value` and `0 => value`
    programs: ['plutil'],
    strong: /^\s*(?:"(?:[^"\\]|\\.)*"|\d+) => /,
    weak: null,
    patterns: [
      {
        match: `^(\\s*)(${STRING})( => )(.*)$`,
        captures: { 2: { name: 'support.type.property-name.plutil' }, 3: { name: 'keyword.operator.arrow.plutil' }, 4: { patterns: PLUTIL_VALUE } },
      },
      {
        match: '^(\\s*)(\\d+)( => )(.*)$',
        captures: { 2: { name: 'constant.numeric.index.plutil' }, 3: { name: 'keyword.operator.arrow.plutil' }, 4: { patterns: PLUTIL_VALUE } },
      },
    ],
  },
  {
    id: 'git-status',
    // `git status --short` (`XY path`, `## branch...upstream [ahead 1]`) and the long form's `modified:   path` rows
    programs: ['git status'],
    // `XY path` with a status letter and nothing after the path but a rename's `-> path` (git quotes a path with a
    // space), `## branch...upstream` (dot-separated branch parts keep it linear), long-form rows
    strong: /^(?:(?:[MTADRCU?!][ MTADRCU?!]| [MTADRCU?!]) (?:"(?:[^"\\]|\\.)*"|[^\s"]\S*)(?: -> (?:"(?:[^"\\]|\\.)*"|[^\s"]\S*))?$|## [^\s.]+(?:\.[^\s.]+)*\.\.\.\S+(?: \[[^\]]+\])?$|\t(?:modified|new file|deleted|renamed|typechange|both modified|both added):\s|On branch \S+$)/,
    // status letters before more words, which prose (`MR 12 is merged`) and a diff's context line (` A simple
    // approach`) also are; a blank status; `## branch` with no upstream, which a Markdown heading (`## Usage`) also is
    weak: /^(?:[MTADRCU?!][ MTADRCU?!] \S| [MTADRCU?!] \S| {3}\S|## \S|On branch \S)/,
    patterns: [
      {
        match: '^([ MTADRCU?!])([ MTADRCU?!])( )(.*)$',
        captures: {
          1: { patterns: [{ match: 'M|T', name: 'markup.changed.git-status' }, { match: 'A|\\?', name: 'markup.inserted.git-status' }, { match: 'D', name: 'markup.deleted.git-status' }, { match: 'R|C|U|!', name: 'keyword.other.git-status' }] },
          2: { patterns: [{ match: 'M|T', name: 'markup.changed.git-status' }, { match: 'A|\\?', name: 'markup.inserted.git-status' }, { match: 'D', name: 'markup.deleted.git-status' }, { match: 'R|C|U|!', name: 'keyword.other.git-status' }] },
        },
      },
      { match: '^(## )(\\S+?)(?:(\\.\\.\\.)(\\S+))?( \\[.*\\])?$', captures: { 2: { name: 'entity.name.function.branch.git-status' }, 4: { name: 'string.unquoted.upstream.git-status' }, 5: { name: 'constant.numeric.ahead-behind.git-status' } } },
      { match: '^(On branch )(\\S+)', captures: { 2: { name: 'entity.name.function.branch.git-status' } } },
      { match: '^(\\t)(modified|typechange|both modified)(:)', captures: { 2: { name: 'markup.changed.git-status' } } },
      { match: '^(\\t)(new file|both added)(:)', captures: { 2: { name: 'markup.inserted.git-status' } } },
      { match: '^(\\t)(deleted)(:)', captures: { 2: { name: 'markup.deleted.git-status' } } },
      { match: '^(\\t)(renamed)(:)', captures: { 2: { name: 'keyword.other.git-status' } } },
    ],
  },
  {
    id: 'wc',
    // `wc -l a b`: counts, then the name (`total` for the sum)
    programs: ['wc'],
    // a first count whose spaces and digits fill exactly 8 columns, as BSD wc pads it (` %7d`), before any name
    // (`release notes.md` too), or counts before a
    // path-like name or `total`; a count indented less and followed by a word (`  3 items`) is prose. The name is read
    // with [^\n] and not `.`, which stops at a \r or U+2028 a line can hold and makes the counts before it backtrack
    // quadratically
    strong: /^(?:(?=(?: {7}\d| {6}\d{2}| {5}\d{3}| {4}\d{4}| {3}\d{5}| {2}\d{6}| \d{7}| \d{8,})(?:\s|$)) *\d+(?:\s+\d+)*(?:\s+\S[^\n]*)?|\s*\d+(?:\s+\d+)*\s+(?:[^\s./]*[./]\S*|total))$/,
    // any line of counts and text, which `2 deployments failed` also is
    weak: /^\s*\d+(?:\s+\d+)*(?:\s+\S[^\n]*)?$/,
    patterns: [
      { match: '^(\\s*)(\\d+(?:\\s+\\d+)*)(\\s+)(total)$', captures: { 2: { name: 'constant.numeric.count.wc' }, 4: { name: 'keyword.other.total.wc' } } },
      // a count has blank space or the line's end after it: the year of `2026-11-28.md` is part of the name
      { match: '^(\\s*)(\\d+(?:\\s+\\d+)*)(?=\\s|$)', captures: { 2: { name: 'constant.numeric.count.wc' } } },
    ],
  },
  {
    id: 'grep',
    // `grep -n` / `rg`: `path:line:text`, context rows `path-line-text`, `path:text` across files, `line:text` in one
    // file, `--` between groups
    programs: ['grep', 'egrep', 'fgrep', 'ggrep', 'rg', 'ag', 'git grep'],
    // `path:line:` where the path has a `/` or `.` (the first class leaves out `./`, so the match is linear); the
    // groups give the hit's path and line number to adoptContextRows
    strong: /^([^:\s./]*[./][^:\s]*):(\d+):/,
    // its other rows (context rows, `path:` without a line, a bare `12:` from one file, `--`) look like dates, times and
    // `7-day`: isWeakGrepRow tests them against the prefixes the command's grep can print
    weak: null,
    patterns: grepPatterns(GREP_PREFIXES, true),
  },
]

const SHAPE_BY_ID = new Map(SHAPES.map(shape => [shape.id, shape]))

/** Every Output shape id, in test order: what an Output block of an unknown command is tested against. */
export const SHAPE_IDS = SHAPES.map(shape => shape.id)

/**
 * The TextMate scope an Output shape's grammar is registered under.
 *
 * @param id - An Output shape id from {@link SHAPE_IDS}.
 * @returns the scope, `text.output.<id>`
 * @example
 * shapeScope('ls') // => 'text.output.ls'
 */
export const shapeScope = id => `text.output.${id}`

/**
 * The scope of the grammar that colours a line in the worker: the shape's own, or for a grep row the one that reads only
 * the prefixes the command's grep can print.
 *
 * So `adr-0003-rows.md:5:text` is line 5 of `adr-0003-rows.md`, and `12:30:45 text` after `grep -n` in one file is its line
 * 12. Called by tokenize.mjs for each run of lines {@link assignLines} gave a shape.
 *
 * @param scope - What {@link assignLines} gave the line.
 * @param plan - From {@link planOutput}.
 * @returns the scope of a grammar in {@link shapeGrammars}
 * @example
 * grammarScopeOf('text.output.ls', plan) // => 'text.output.ls'
 * grammarScopeOf('text.output.grep', { context: false, prefixes: ['line:'] }) // => 'text.output.grep.line'
 */
export const grammarScopeOf = (scope, plan) =>
  // a plan that names no prefixes allows every one, as in assignLines
  scope === shapeScope('grep') ? grepScope(plan.prefixes ?? GREP_PREFIXES, plan.context !== false) : scope

/**
 * The scope of the grep grammar for these prefixes: each by its name without the colons, then `context`.
 *
 * Called by {@link shapeGrammars}, which registers each grammar under it, and by {@link grammarScopeOf}, which picks one.
 *
 * @param prefixes - What the grep can print before a row, in the order of {@link GREP_PREFIXES}.
 * @param allowsContext - Whether the grep can print context rows (`-A`, `-B`, `-C`).
 * @returns the scope
 * @example
 * grepScope(['path:line:', 'path:'], true) // => 'text.output.grep.path-line.path.context'
 */
const grepScope = (prefixes, allowsContext) =>
  [shapeScope('grep'), ...prefixes.map(prefix => prefix.slice(0, -1).replace(':', '-')), ...(allowsContext ? ['context'] : [])].join('.')

/** Every choice of {@link GREP_PREFIXES}, in their order. */
const GREP_PREFIX_CHOICES = GREP_PREFIXES.reduce((choices, prefix) => [...choices, ...choices.map(choice => [...choice, prefix])], [[]])

/**
 * The TextMate grammar of every Output shape, keyed by scope, for the worker's grammar registry. The grep shape has one
 * more for each choice of prefixes, which {@link grammarScopeOf} picks from.
 *
 * @returns `{ [scope]: rawGrammar }`
 * @example
 * shapeGrammars()['text.output.ls'].patterns.length // => 6
 */
export const shapeGrammars = () =>
  Object.fromEntries([
    ...SHAPES.map(shape => [shapeScope(shape.id), shape.patterns]),
    ...[true, false].flatMap(allowsContext => GREP_PREFIX_CHOICES.map(prefixes => [grepScope(prefixes, allowsContext), grepPatterns(prefixes, allowsContext)])),
  ].map(([scopeName, patterns]) => [scopeName, { scopeName, patterns }]))

// ---------- shell variables ----------

/** Shell builtins whose non-flag `NAME=value` arguments create lasting variable assignments. */
const DECLARE_BUILTINS = new Set(['export', 'local', 'readonly', 'declare', 'typeset'])

/** A `NAME+=value` word: appending leaves the variable's value unknown. Runs in linear time (anchored at `^`). */
const APPEND_ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)\+=/

/**
 * How long a word may grow by the variables put into it. The longest path a system takes is 4,096 characters (Linux), and
 * without a bound `B=$A$A…;C=$B$B…` grows tenfold with each assignment.
 */
const MAX_EXPANDED_WORD = 4096

/** Into how many words one unquoted variable is split at most. Past it the word stays whole, so a long list repeated many times stays cheap. */
const MAX_FIELDS = 100

/**
 * Whether a character can open a shell variable name (`[A-Za-z_]`). Called by {@link expandWordParts} and
 * {@link isNameChar} when scanning `$NAME` and `${NAME}` references.
 *
 * @param char - A single character from a word's text.
 * @returns true when the character is an ASCII letter or underscore, else false
 * @example
 * isNameStart('F') // => true
 * isNameStart('1') // => false
 */
const isNameStart = char => (char >= 'A' && char <= 'Z') || (char >= 'a' && char <= 'z') || char === '_'

/**
 * Whether a character can continue a shell variable name (`[A-Za-z0-9_]`). Called by {@link expandWordParts} to find
 * the longest run of name characters after `$` or `${`.
 *
 * @param char - A single character from a word's text.
 * @returns true when the character is an ASCII letter, digit or underscore, else false
 * @example
 * isNameChar('2') // => true
 * isNameChar('-') // => false
 */
const isNameChar = char => isNameStart(char) || (char >= '0' && char <= '9')

/**
 * Finds the lasting `NAME=value` assignment words in a segment: every assignment in an assignment-only segment, or
 * every assignment after `export`, `local`, `readonly`, `declare` or `typeset` and its flags.
 *
 * Called by {@link readSegments} to count lasting assignments across the command and record known values.
 *
 * @param segment - One segment from {@link lex}.
 * @returns the lasting assignment word objects from the segment, in order
 * @example
 * lastingAssignmentsOf(lex('export -r F=a.md')[0]).map(word => word.value) // => ['F=a.md']
 */
const lastingAssignmentsOf = segment => {
  const words = segment.words
  // a segment with no program holds assignments only, so every `NAME=value` word lasts
  if (programOf(segment) === null) return words.filter(word => ASSIGN.test(word.value))
  const programIndex = programIndexOf(segment)
  // only the declaration builtins create lasting assignments after their flags
  if (!DECLARE_BUILTINS.has(base(words[programIndex]))) return []
  let argIndex = programIndex + 1
  // skip leading flags (`-r`, `-x`, `--`) before the builtin's assignments
  while (argIndex < words.length && words[argIndex].value.startsWith('-')) argIndex++
  return words.slice(argIndex).filter(word => ASSIGN.test(word.value))
}

/**
 * Replaces every non-literal `$NAME` and `${NAME}` in a word's text with the variable's known value, and `${NAME:-default}`
 * with the value or, when nothing in the command sets the name, with the default. All other parameter forms (`${NAME%x}`)
 * and literal characters stay untouched.
 *
 * A `$` or a backtick inside a variable's value is text, as in the shell, and is not read again. A value that would take the word past
 * {@link MAX_EXPANDED_WORD} is not put in: its reference stays as written, so a variable built from it is not known either.
 * Called by {@link replaceWord} and {@link fieldsOf}, and by {@link readSegments} for the value of an assignment.
 *
 * @param word - The word's characters (`value`), and for each whether it is quoted or escaped (`literal`) and the stretch
 *   between quotes it stands in (`stretches`), from {@link lex}.
 * @param known - Map of variable names known before this point to their string values.
 * @param isSet - Whether the command sets a name, to a known value or not: only a name it does not set takes its default.
 * @returns
 * - `value`: the text with the values put in
 * - `changed`: whether any was
 * - `isRuntime`: whether the text still needs a run of the shell to be known (`$(cmd)`, a backtick, a variable not known)
 * - `breaks`: where blank space from the value of an unquoted variable stands, at which the shell splits the word; at most
 *   {@link MAX_FIELDS}, as past it the word is not split
 * @example
 * expandWordParts({ value: '$F', literal: [false, false], stretches: [0, 0] }, new Map([['F', 'a.md']]), () => true).value // => 'a.md'
 */
const expandWordParts = ({ value: text, literal: literalFlags, stretches }, known, isSet) => {
  // skip scanning when the text holds no `$`
  if (!text.includes('$')) return { value: text, changed: false, isRuntime: literalFlags.some((isLiteral, at) => !isLiteral && text[at] === '`'), breaks: [] }
  let result = ''
  const breaks = []
  let changed = false
  let isRuntime = false
  let index = 0
  // scan the text once left to right so expansion runs in linear time
  while (index < text.length) {
    // only an unescaped, non-single-quoted `$` opens a variable reference
    if (text[index] === '$' && !literalFlags[index]) {
      const isBraced = text[index + 1] === '{' && !literalFlags[index + 1]
      const nameStart = isBraced ? index + 2 : index + 1
      // a name runs over plain characters up to the next quote: `"$F"md` is `$F` and `md`
      const isPlain = at => at < text.length && !literalFlags[at] && stretches[at] === stretches[index]
      if (isPlain(nameStart) && isNameStart(text[nameStart])) {
        // the longest run of name characters, so `$F_2` never expands `$F`
        let nameEnd = nameStart + 1
        while (isPlain(nameEnd) && isNameChar(text[nameEnd])) nameEnd++
        const name = text.slice(nameStart, nameEnd)
        // `${NAME}` holds a bare name closed at once by `}`, `${NAME:-default}` a default too; any other form is left as written
        const fallback = isBraced ? defaultAt(text, nameEnd, isPlain) : null
        const isReference = !isBraced || fallback !== null || (isPlain(nameEnd) && text[nameEnd] === '}')
        const end = fallback !== null ? fallback.end + 1 : isBraced ? nameEnd + 1 : nameEnd
        const replacement = isReference ? known.get(name) ?? (isSet(name) ? undefined : fallback?.value) : undefined
        if (replacement !== undefined && result.length + replacement.length <= MAX_EXPANDED_WORD) {
          // an even stretch is outside quotes
          if (stretches[index] % 2 === 0) {
            for (const { index: blankAt } of replacement.matchAll(/\s/g)) {
              if (breaks.length === MAX_FIELDS) break
              breaks.push(result.length + blankAt)
            }
          }
          result += replacement
          changed = true
          index = end
          continue
        }
        // leave a name that is not known, or one whose value is too long, verbatim and advance past its whole name
        result += text.slice(index, nameEnd)
        isRuntime = true
        index = nameEnd
        continue
      }
    }
    if (!literalFlags[index] && (text[index] === '$' || text[index] === '`')) isRuntime = true
    result += text[index]
    index++
  }
  return { value: result, changed, isRuntime, breaks }
}

/**
 * The default of a `${NAME:-default}` reference, when it is plain text. Called by {@link expandWordParts} after the name.
 *
 * @param text - The word's characters.
 * @param at - The index right after the name.
 * @param isPlain - Whether the character at an index is unescaped and in the stretch between quotes the `$` opened in.
 * @returns `{ value, end }` with the default and the index of the closing `}`, or null when no `:-` stands there, the
 *   reference is not closed, or the default is empty, quoted by itself, or needs the shell (`$OTHER`, a backtick, a brace)
 * @example
 * defaultAt('${F:-a.md}', 3, () => true) // => { value: 'a.md', end: 9 }
 */
const defaultAt = (text, at, isPlain) => {
  if (!text.startsWith(':-', at) || !isPlain(at)) return null
  let end = at + 2
  while (isPlain(end) && !'}$`{'.includes(text[end])) end++
  return isPlain(end) && text[end] === '}' && end > at + 2 ? { value: text.slice(at + 2, end), end } : null
}

/**
 * Substitutes known variables into a word object, keeping its `start` and `end` offsets untouched.
 *
 * Called by {@link readSegments} for each word in `redirs` and `stdin`, which name one file each.
 *
 * @param word - One word object from {@link lex}.
 * @param known - Map of variable names known from earlier segments.
 * @param isSet - Whether the command sets a name.
 * @returns the original word when nothing changed, or a shallow copy with the substituted `value`
 * @example
 * replaceWord({ start: 0, end: 2, value: '$F', map: [0, 1], literal: [false, false], stretches: [0, 0] }, new Map([['F', 'a.md']]), () => true).value // => 'a.md'
 */
const replaceWord = (word, known, isSet) => {
  const expanded = expandWordParts(word, known, isSet)
  return expanded.changed ? { ...word, value: expanded.value } : word
}

/**
 * Substitutes known variables into a word of a command, and splits it as the shell does: `F='a.md b.ts'; cat $F` reads two
 * files, `cat "$F"` one.
 *
 * Called by {@link readSegments} for each word in `words`. zsh does not split, but there such a word names no file, so the
 * command prints nothing the split could colour wrongly.
 *
 * @param word - One word object from {@link lex}.
 * @param known - Map of variable names known from earlier segments.
 * @param isSet - Whether the command sets a name.
 * @returns the words the shell sees: the original alone when nothing changed, an assignment always whole
 * @example
 * fieldsOf(lex('$F')[0].words[0], new Map([['F', 'a.md b.ts']]), () => true).map(word => word.value) // => ['a.md', 'b.ts']
 * fieldsOf(lex('"$F"')[0].words[0], new Map([['F', 'a.md b.ts']]), () => true).map(word => word.value) // => ['a.md b.ts']
 */
const fieldsOf = (word, known, isSet) => {
  const { value, changed, breaks } = expandWordParts(word, known, isSet)
  if (!changed) return [word]
  if (breaks.length === 0 || breaks.length >= MAX_FIELDS || ASSIGN.test(word.value)) return [{ ...word, value }]
  // cut at each blank, and drop the empty texts between two of them
  return [...breaks, value.length].map((end, k) => value.slice(k === 0 ? 0 : breaks[k - 1] + 1, end)).filter(field => field !== '').map(field => ({ ...word, value: field }))
}

/** Builtins that give a value to the variables they name: what it is, only a run of the command can tell. */
const VARIABLE_WRITERS = new Set(['read', 'mapfile', 'readarray', 'getopts', 'unset', 'vared'])

/** Words of the shell's own that can stand before a command: those that open a list, those that open a test, `!` and `time`. */
const COMMAND_OPENERS = new Set([...LIST_OPENERS, 'if', 'elif', 'while', 'until', '!', 'time'])

/**
 * A segment's words from its command on, past the shell's own words before it (`do for f in a.ts`, `while read -r F`).
 *
 * Called by {@link namesWrittenBy} and {@link loopOf}, as a loop or a `read` most often stands behind such a word.
 *
 * @param segment - One segment from {@link lex}.
 * @returns the words, none when the segment holds only the shell's own (`then` on a line of its own)
 * @example
 * commandWordsOf(lex('do for f in a.ts')[0]).map(word => word.value) // => ['for', 'f', 'in', 'a.ts']
 */
const commandWordsOf = ({ words }) => {
  const start = words.findIndex(word => !COMMAND_OPENERS.has(word.value))
  return start === -1 ? [] : words.slice(start)
}

/**
 * The names a segment gives a value that its text does not show: `read F`, `unset F`, `printf -v F`, `select F in`, `F+=`.
 *
 * Called by {@link readSegments}, which then never takes such a name as known, whatever else the command assigns to it.
 *
 * @param segment - One segment from {@link lex}.
 * @returns the names; for a builtin of {@link VARIABLE_WRITERS} every word after it, as a flag or a prompt names no variable
 * @example
 * namesWrittenBy(lex('read -r F <<< app.ts')[0]) // => ['-r', 'F']
 * namesWrittenBy(lex('cat a.md')[0]) // => []
 */
const namesWrittenBy = segment => {
  const appended = segment.words.flatMap(word => APPEND_ASSIGN.exec(word.value)?.[1] ?? [])
  // `select F in …`: the person at the terminal picks the value
  const words = commandWordsOf(segment)
  if (words[0]?.value === 'select' && words.length > 1) return [...appended, words[1].value]
  // assignments stand before the program: `while IFS= read -r F`
  const [program, ...args] = words.slice(words.findIndex(word => !ASSIGN.test(word.value))).map(word => word.value)
  if (VARIABLE_WRITERS.has(program)) return [...appended, ...args]
  if (program === 'printf' && args[0] === '-v' && args.length > 1) return [...appended, args[1]]
  return appended
}

/**
 * The variable and the words of a `for NAME in …` segment. Called by {@link readSegments}.
 *
 * @param segment - One segment from {@link lex}.
 * @returns `{ name, words }`, or null for a segment that opens no such loop (`for ((…))`, `for f` with no `in`)
 * @example
 * loopOf(lex('for f in a.ts b.ts')[0]) // => { name: 'f', words: [<a.ts>, <b.ts>] }
 */
const loopOf = segment => {
  const [opener, name, inWord, ...words] = commandWordsOf(segment)
  return opener?.value === 'for' && inWord?.value === 'in' ? { name: name.value, words } : null
}

/**
 * Lexes a shell command and replaces known variables (`$NAME` and `${NAME}`) in every segment after their lasting
 * assignment, so commands that read a file through a variable (`F=CHANGELOG.md; sed -n '1,9p' "$F"`) still name it.
 *
 * A variable is known when the command assigns it once and changes it in no other way ({@link namesWrittenBy}). One a
 * subshell assigns is known in that subshell alone. One assigned after `&&` or `||` counts as assigned: should it be
 * skipped, the name is most often empty, and a command that reads it prints nothing to colour.
 *
 * A loop's variable stands for the first of its words when they all share an extension (`for f in a.ts b.ts`): the
 * extension is what its uses are read for. One that the command sets again after the loop's `for` is not known.
 *
 * Called by {@link planOutput} and {@link readsApart} in place of {@link lex}.
 *
 * @param command - The shell command string to lex and expand.
 * @returns the segments from {@link lex}, with known variables replaced in `words`, `redirs` and `stdin`
 * @example
 * readSegments('F=a.md; cat "$F"')[1].words[1].value // => 'a.md'
 */
const readSegments = command => {
  const segments = lex(command)
  const assignmentCounts = new Map()
  const lastAssignedAt = new Map()
  const writtenNames = new Set()
  const loopedNames = new Set()
  // first pass: count lasting assignments and note the names changed in any other way, anywhere in the command
  for (const [index, segment] of segments.entries()) {
    for (const name of namesWrittenBy(segment)) writtenNames.add(name)
    const loop = loopOf(segment)
    if (loop !== null) loopedNames.add(loop.name)
    for (const word of lastingAssignmentsOf(segment)) {
      const name = word.value.slice(0, word.value.indexOf('='))
      assignmentCounts.set(name, (assignmentCounts.get(name) ?? 0) + 1)
      lastAssignedAt.set(name, index)
    }
  }

  const known = new Map()
  const isSet = name => assignmentCounts.has(name) || loopedNames.has(name) || writtenNames.has(name)
  // the names known in a subshell alone, with the index of the first segment after it; the innermost ends first
  const subshellNames = []
  const resolved = []
  // second pass: expand each segment from earlier known variables, then record its own lasting assignments
  for (const [index, segment] of segments.entries()) {
    // a subshell that has ended takes its variables with it
    while (subshellNames.length > 0 && subshellNames.at(-1).end <= index) known.delete(subshellNames.pop().name)
    const nextSegment = {
      ...segment,
      words: segment.words.flatMap(word => fieldsOf(word, known, isSet)),
      redirs: segment.redirs.map(word => replaceWord(word, known, isSet)),
      ...(segment.stdin ? { stdin: replaceWord(segment.stdin, known, isSet) } : {}),
    }
    resolved.push(nextSegment)

    // each loop gives its variable a value of its own, whatever it held before; an assignment after `for` may stand in the loop
    const loop = loopOf(nextSegment)
    if (loop !== null) {
      const files = loop.words.map(word => word.value)
      if ((lastAssignedAt.get(loop.name) ?? -1) > index || writtenNames.has(loop.name) || sharedExtension(files) === null) known.delete(loop.name)
      else {
        known.set(loop.name, files[0])
        if (segment.subshell !== null) subshellNames.push({ name: loop.name, end: segment.subshell.end })
      }
    }

    const assignments = lastingAssignmentsOf(segment)
    if (assignments.length === 0) continue
    // an assignment-only segment updates left to right; a declaration builtin evaluates all arguments before setting any
    const isPureAssignment = programOf(segment) === null
    const pendingKnown = new Map()
    for (const word of assignments) {
      const equalsIndex = word.value.indexOf('=')
      const name = word.value.slice(0, equalsIndex)
      // a variable is known only when assigned once across the whole command and changed in no other way
      if (assignmentCounts.get(name) !== 1 || loopedNames.has(name) || writtenNames.has(name)) continue
      const assigned = { value: word.value.slice(equalsIndex + 1), literal: word.literal.slice(equalsIndex + 1), stretches: word.stretches.slice(equalsIndex + 1) }
      // in its own only assignment the name is not set yet: `F="${F:-notes.md}"` takes the default
      const expanded = expandWordParts(assigned, known, other => other !== name && isSet(other))
      // leave the variable unknown when any non-literal `$` or backtick remains after expansion
      if (expanded.isRuntime) continue
      if (segment.subshell !== null) subshellNames.push({ name, end: segment.subshell.end })
      if (isPureAssignment) known.set(name, expanded.value)
      else pendingKnown.set(name, expanded.value)
    }
    // publish builtin assignments once the whole segment has been evaluated
    for (const [name, value] of pendingKnown) known.set(name, value)
  }
  return resolved
}

// ---------- the Language a command prints ----------

/** Programs that print nothing on success, so they never decide what an Output block holds. */
const SILENT = new Set(['cd', 'pushd', 'popd', 'export', 'unset', 'set', 'source', '.', 'alias', 'unalias', 'trap', 'mkdir', 'rmdir', 'touch', 'rm', 'mv', 'cp', 'ln', 'chmod', 'chown', 'true', 'false', ':', 'sleep', 'wait', 'shopt', 'setopt'])

/** Programs that print the files they are given (or their stdin, unchanged) */
const VIEWERS = new Set(['cat', 'bat', 'batcat', 'head', 'tail', 'less', 'more', 'nl', 'tac'])

/** Programs that pass lines of their stdin through, so a pipeline keeps the Language of what fed it */
const FILTERS = new Set(['head', 'tail', 'grep', 'egrep', 'fgrep', 'rg', 'sort', 'uniq', 'less', 'more', 'tac', 'nl'])

/** Flags of a viewer that take a value, which is not a file (`head -n 20`, `tail -c 100`, `bat -l md`). */
const VALUE_FLAGS = new Set(['-n', '-c', '-l', '--lines', '--bytes', '--language', '-r', '--line-range', '--style', '--theme'])

/** Valid file extension characters: rejects unexpanded shell braces (`${F:-b.ts}` -> `ts}`). Runs in linear time. */
const VALID_EXTENSION = /^[a-z0-9][a-z0-9+_-]*$/

/** The Languages a URL's extension names, by extension. Any other (`/users.list`) says nothing of the body. */
const URL_LANGUAGES = new Map([
  ...['md', 'json', 'yaml', 'yml', 'xml', 'html', 'diff', 'toml', 'css', 'js', 'ts', 'py', 'sh'].map(extension => [extension, extension]),
  ['patch', 'diff'],
])

/** curl's flags that add headers or a log to what it prints, or save the body to a file. */
const CURL_NOT_BODY_FLAGS = new Set([
  '-o', '-O', '-I', '-i', '-v', '-D', '--output', '--remote-name', '--remote-name-all', '--output-dir', '--head', '--include', '--show-headers', '--verbose',
  '--dump-header', '--trace', '--trace-ascii',
])

/** curl's short flags that take a value, joined or as the next word, and its long ones whose value can be a URL. */
const CURL_VALUE_FLAGS = new Set([
  ...'AbcCdeEFhHKmPQrtTuUwxXyYz'.split('').map(letter => `-${letter}`),
  '--referer', '--proxy', '--preproxy', '--doh-url', '--data', '--data-raw', '--data-urlencode', '--header', '--user-agent',
])

const extensionOf = file => {
  const name = file.slice(file.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return null
  const extension = name.slice(dot + 1).toLowerCase()
  return VALID_EXTENSION.test(extension) ? extension : null
}

/** The extension all the files share, or null when they differ, lack one or there are none. */
const sharedExtension = files => {
  const exts = new Set(files.map(extensionOf))
  if (exts.size !== 1) return null
  return [...exts][0]
}

/** The words of `args` that name files: not flags, and not the values of flags that take one; after `--`, all but `-`. */
const fileArgs = args => {
  const files = []
  for (let k = 0; k < args.length; k++) {
    const a = args[k]
    // `--` ends the flags: every word after it is a file, `-notes.md` too. Not `-` alone, which is stdin there as well
    // (`cat guide.md | cat -- -`)
    if (a === '--') {
      files.push(...args.slice(k + 1).filter(word => word !== '-'))
      break
    }
    if (VALUE_FLAGS.has(a)) { k++; continue }
    if (a === '-' || a.startsWith('-') || a.startsWith('+')) continue
    files.push(a)
  }
  return files
}

/** git's own flags that take the next word as their value (`git -C repo`, `git --namespace site`), as git 2.56 reads them. */
const GIT_VALUE_FLAGS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--attr-source'])

/** A git subcommand past git's own flags (`git -C repo diff` -> `diff`), and the words after it. */
const gitSubcommand = args => {
  for (let k = 0; k < args.length; k++) {
    if (GIT_VALUE_FLAGS.has(args[k])) { k++; continue }
    if (args[k].startsWith('-')) continue
    return { sub: args[k], rest: args.slice(k + 1) }
  }
  return { sub: null, rest: [] }
}

/** The names a program is known by for {@link SHAPES}: `git status` for git's subcommands, else the program. */
const namesOf = program => {
  if (program.name !== 'git') return [program.name]
  const { sub } = gitSubcommand(program.args)
  return sub ? [`git ${sub}`] : []
}

/**
 * The Language of a segment's stdin: the file a `<` reads (`cat - guide.md < intro.md`), which the shell gives the
 * program in place of the pipe (a heredoc or a here-string is text with no Language), else what the stage before it
 * printed. Called by {@link planOutput} and
 * {@link readsApart} before {@link languageOf}.
 *
 * @param seg - One segment from lex.
 * @param fed - The Language the stage before it in the pipeline printed, or null.
 * @returns a language id or extension, or null when stdin has no known Language
 * @example
 * stdinOf(lex('cat < intro.md')[0], null) // => 'md'
 */
const stdinOf = (seg, fed) => (seg.stdin ? extensionOf(seg.stdin.value) : fed)

/**
 * Whether a pipeline stage prints the lines of its stdin: a viewer or a filter given no file of its own, and no `<`,
 * heredoc or here-string in place of the pipe. A stage that reads its own file instead (`... | cat app.ts`) prints
 * nothing of what the stages before it wrote. Called by {@link feedStage}.
 *
 * @param seg - The stage's segment, from lex.
 * @param program - The stage's program, from programOf.
 * @returns true when the pipe's lines come out of the stage
 * @example
 * passesStdin(lex('head -n 3')[0], { name: 'head', args: ['-n', '3'] }) // => true
 * passesStdin(lex('cat app.ts')[0], { name: 'cat', args: ['app.ts'] }) // => false
 */
const passesStdin = (seg, program) => {
  const { name, args } = program
  if (seg.stdin) return false
  if (VIEWERS.has(name)) return fileArgs(args).length === 0 || args.includes('-')
  if (namesOf(program).some(known => GREP_PROGRAMS.has(known))) return searchedOf(program).every(word => word === '-')
  if (name === 'sed' && args.includes('-n')) return args.filter(a => !a.startsWith('-')).length <= 1
  return FILTERS.has(name) && fileArgs(args).length <= 1
}

/**
 * Moves the state of a pipeline one stage on: the Language the stage prints, and whether its rows carry a grep's
 * prefixes (`cat a.ts | grep -Hn TODO | head`), which makes them the `grep` shape's rows, not lines of the Language.
 * The prefixes last through stages that pass their stdin on and end at one that reads its own file. Called by
 * {@link planOutput} and {@link readsApart}, so both read a pipeline the same way.
 *
 * @param seg - The stage's segment, from lex.
 * @param program - The stage's program, from programOf.
 * @param fed - The Language the stage before it printed, or null.
 * @param isPrefixed - Whether the rows fed to the stage carry a grep's prefixes.
 * @param isHits - Whether those prefixes are a file name and a line number (`path:12:`).
 * @returns `{ fed, isPrefixed, isHits }` for the stage's own output
 * @example
 * feedStage(lex('grep -Hn TODO')[0], { name: 'grep', args: ['-Hn', 'TODO'] }, 'ts', false) // => { fed: 'ts', isPrefixed: true, isHits: true }
 */
const feedStage = (seg, program, fed, isPrefixed, isHits = false) => {
  const isGrep = namesOf(program).some(name => GREP_PROGRAMS.has(name))
  const passes = passesStdin(seg, program)
  return {
    fed: languageOf(program, stdinOf(seg, fed)),
    isPrefixed: (isPrefixed && passes) || (isGrep && prefixesRows(program)),
    // rows of `path:12:`, which a block with a Language tells from the Language's lines; a bare `12:` it cannot
    isHits: (isHits && passes) || (isGrep && writesHits(program)),
  }
}

/**
 * The Language of the body a curl prints, from the extension of its URL's path. Called by {@link languageOf}.
 *
 * @param args - The words after `curl`.
 * @returns a language id, or null when curl prints headers or saves the body, no URL has an extension of
 *   {@link URL_LANGUAGES}, or its URLs name several Languages
 * @example
 * urlLanguageOf(['-sL', 'https://example.com/o/r/pull/1.diff']) // => 'diff'
 * urlLanguageOf(['-sI', 'https://example.com/conf.yaml']) // => null
 */
const urlLanguageOf = args => {
  const languages = new Set()
  for (let k = 0; k < args.length; k++) {
    const arg = args[k]
    // a long flag is one name, a short group (`-sSLo`) one flag per letter up to the first that takes a value
    const letters = arg.startsWith('--') ? [arg.split('=')[0]] : /^-./.test(arg) ? arg.slice(1).split('').map(letter => `-${letter}`) : []
    const valueAt = letters.findIndex(flag => CURL_VALUE_FLAGS.has(flag))
    if (letters.slice(0, valueAt === -1 ? undefined : valueAt).some(flag => CURL_NOT_BODY_FLAGS.has(flag))) return null
    // the value of the group's last flag is the next word
    if (valueAt !== -1 && valueAt === letters.length - 1 && !arg.includes('=')) k++
    // the path, without the query and the fragment: a host (`example.com`) has no extension to read
    const urlPath = /^https?:\/\/[^/?#]+(\/[^?#]*)/.exec(arg)?.[1]
    if (letters.length === 0 && /^https?:\/\//.test(arg)) languages.add(URL_LANGUAGES.get(extensionOf(urlPath ?? '')) ?? null)
  }
  return languages.size === 1 ? [...languages][0] : null
}

/** A page that opens with its doctype or `<html>`: what a URL ending in `.md` shows in a repository's file view. */
const HTML_PAGE = /^\s*<(?:!doctype html|html)[\s>]/i

/**
 * The path of a `git show` word that names a file in a commit or the index (`HEAD:README.md`, `:2:src/a.ts`).
 *
 * Called by {@link languageOf}: git prints such a file whole, where it prints a commit as a diff.
 *
 * @param word - One word after `git show` that is no flag.
 * @returns the path, or null for a commit, a search for one (`:/fix`, `HEAD^{/fix: x}`) or a path after `--`
 * @example
 * gitObjectPath('HEAD:README.md') // => 'README.md'
 * gitObjectPath(':/fix') // => null
 */
const gitObjectPath = word => /^(?::[0-3]:|(?!:\/)[^:{]*:)(.+)$/.exec(word)?.[1] ?? null

/**
 * The Language a pipeline stage prints, given what fed it.
 *
 * @param program - The stage's program, from {@link programOf}.
 * @param fed - The Language of the stage's stdin (the stage before it in a pipeline), or null.
 * @returns a language id or extension, or null when the stage prints no known Language
 */
const languageOf = (program, fed) => {
  const { name, args } = program
  if (VIEWERS.has(name)) {
    const files = fileArgs(args)
    // a viewer with no file reads its stdin: what fed it passes through
    if (files.length === 0) return fed
    // `-` among the files prints stdin between them: one Language only when stdin's is the files' too
    const shared = sharedExtension(files)
    return args.includes('-') && shared !== fed ? null : shared
  }
  if (name === 'sed' && args.includes('-n')) {
    // `sed -n '1,40p' file.md` prints lines of the file as they are; the script is the first plain word (sed's -n takes
    // no value, unlike head's)
    const files = args.filter(a => !a.startsWith('-')).slice(1)
    return files.length === 0 ? fed : sharedExtension(files)
  }
  if (FILTERS.has(name)) {
    // a filter given files of its own (`grep -n x a.ts`) prints Output shapes, not the Language. A grep's files are
    // told from its patterns as the grep reads them (`grep -v -e draft -e WIP` names none)
    if (GREP_PROGRAMS.has(name)) return searchedOf(program).every(word => word === '-') ? fed : null
    const plain = fileArgs(args)
    return plain.length <= 1 ? fed : null
  }
  if (name === 'jq' || name === 'gojq' || name === 'jaq') return args.some(a => /^-[a-zA-Z]*[rj]/.test(a) || a === '--raw-output') ? null : 'json'
  if (name === 'yq') return args.some((a, k) => (a === '-o' || a === '--output-format') && /^j/.test(args[k + 1] ?? '')) || args.includes('-oj') ? 'json' : 'yaml'
  if (name === 'plutil' && args.includes('-convert')) return args[args.indexOf('-convert') + 1] === 'json' ? 'json' : args[args.indexOf('-convert') + 1] === 'xml1' ? 'xml' : null
  if (name === 'diff') return args.some(a => /^-[a-zA-Z]*u/.test(a) || a === '--unified') ? 'diff' : null
  if (name === 'gh') return args[0] === 'api' ? 'json' : null
  if (name === 'curl') return urlLanguageOf(args)
  if (name === 'git') {
    const { sub, rest } = gitSubcommand(args)
    // the words after `--` pick files of a commit (`git show HEAD -- ':!tests'`), so they name no object
    const beforePaths = rest.includes('--') ? rest.slice(0, rest.indexOf('--')) : rest
    const objects = sub === 'show' ? beforePaths.filter(word => !word.startsWith('-')).map(gitObjectPath) : []
    // a file of a commit is printed as it is; beside a commit, which is a diff, the block has no one Language
    if (objects.some(file => file !== null)) return objects.includes(null) ? null : sharedExtension(objects)
    if (sub === 'diff' || sub === 'show' || sub === 'format-patch') return rest.some(a => a === '--stat' || a === '--name-only' || a === '--name-status' || a === '--shortstat' || a === '--numstat') ? null : 'diff'
    if ((sub === 'log' || sub === 'stash') && rest.some(a => a === '-p' || a === '--patch')) return 'diff'
    return null
  }
  return null
}

/**
 * Plans how to colour the Output block of a command: the Language of the whole block, and the Output shapes its lines
 * may have.
 *
 * The Language comes from the commands that print: a stage piped into another prints nothing of its own, a silent
 * command (`cd`) prints nothing at all. When the printing commands name exactly one Language (`cd x && cat a.md`),
 * the block is that Language. Output shapes are turned on by any stage that runs their program, piped or not, since a
 * filter keeps a line's shape (`plutil -p f | grep Bundle`). A command that cannot be read (empty: a row drawn before
 * its command was seen) turns on every shape.
 *
 * @param command - The shell command the Bash call ran, or '' when unknown.
 * @param output - The block's text, for a JSON or Markdown block whose command names no Language (`curl`, `gh issue view`).
 * @returns the plan
 * @example
 * planOutput('cd refs && cat pitfalls.md records.md', '# Pitfalls')
 * // => { language: 'md', shapes: [], counted: [], columns: [], grepped: [], context: false, prefixes: [] }
 * planOutput('wc -l *.md && cat this-mac.md', '  95 developing.md\n# This Mac')
 * // => { language: 'md', shapes: ['wc'], counted: ['*.md'], columns: [1], grepped: [], context: false, prefixes: [] }
 */
export const planOutput = (command, output) => {
  const segments = command.trim() === '' ? [] : readSegments(command)
  if (segments.length === 0) return { language: sniffJson(output) ?? sniffMarkdown(output), shapes: SHAPE_IDS, counted: [], columns: [], grepped: [], context: true, prefixes: [...GREP_PREFIXES] }

  const names = new Set()
  const printed = new Set()
  const counted = []
  const columns = []
  const grepped = []
  const prefixes = new Set()
  let context = false
  let fed = null
  let isPrefixed = false
  let isHits = false
  let isFed = false
  for (const seg of segments) {
    const program = programOf(seg)
    const isPiped = seg.op === '|' || seg.op === '|&'
    if (program !== null) {
      for (const name of namesOf(program)) names.add(name)
      // every word of wc's that is no flag and no flag's value is a file it counts
      if (program.name === 'wc') {
        const files = operandsOf(program.args, WC_VALUE_FLAGS)
        const perRow = wcColumns(program.args)
        counted.push(...files)
        columns.push(...files.map(() => perRow))
      }
      // a grep's hits name its files, and the strong form takes no name with a space or without a `.` or `/`
      // (`Makefile`): those the command gave it are known. `-` is stdin, which has no name of its own
      if (namesOf(program).some(name => GREP_PROGRAMS.has(name))) {
        grepped.push(...searchedOf(program).filter(arg => arg !== '' && arg !== '-'), ...labelOf(program))
        if (hasContextFlag(program)) context = true
        for (const prefix of prefixesOf(program, isFed || seg.stdin !== undefined)) prefixes.add(prefix)
      }
      ;({ fed, isPrefixed, isHits } = feedStage(seg, program, fed, isPrefixed, isHits))
    }
    // the last stage of a pipeline prints; a silent command prints nothing, and rows of `path:12:` are the grep
    // shape's, not a print of the Language. Rows under a bare `12:` stay one: a block with a Language cannot tell them
    // from its lines, so with a file of another Language after them the block has none and every row is tested
    if (!isPiped) {
      if (program !== null && printsOutput(seg, program)) printed.add(isHits ? null : fed)
      fed = null
      isPrefixed = false
      isHits = false
    }
    isFed = isPiped
  }

  const languages = [...printed].filter(lang => lang !== null)
  const named = languages.length === 1 ? languages[0] : languages.length === 0 ? (sniffJson(output) ?? sniffMarkdown(output, names.has('git status'))) : null
  // a server can answer with a web page about the file instead of the file (`…/blob/main/README.md`)
  const language = names.has('curl') && languages.length === 1 && HTML_PAGE.test(output) ? 'html' : named
  const shapes = SHAPES.filter(shape => shape.programs.some(name => names.has(name))).map(shape => shape.id)
  return { language, shapes, counted, columns, grepped, context, prefixes: GREP_PREFIXES.filter(prefix => prefixes.has(prefix)) }
}

/**
 * Whether what a pipeline's last stage prints is in the block.
 *
 * Called by {@link planOutput} and {@link readsApart}, so both count the same programs as printing.
 *
 * @param seg - The stage's segment from {@link readSegments}.
 * @param program - The program it runs, from `programOf`.
 * @returns false for a program that prints nothing on success, and for one whose output a file takes, else true
 * @example
 * printsOutput(lex('cat a.md > b.md')[0], { name: 'cat', args: ['a.md'] }) // => false
 */
const printsOutput = (seg, program) => !SILENT.has(program.name) && seg.isSaved !== true

/**
 * Whether the command prints its Language's text more than once with another program's Output-shape rows between the
 * prints (`head -n 1 a.ts; git status --short; cat b.ts`).
 *
 * The worker then starts the Language's grammar afresh after such rows, since each later print is a file of its own:
 * the first file's state (an open comment) must not run into it, and its frontmatter must open it. With one print, a
 * row of a shape inside it is the file's own text (an example in a fenced block), so the state runs on across it.
 * With several prints, a shape row inside one of the files (a git status line in a comment) restarts the grammar too:
 * the output does not say where each print ends. A print of the Language piped through a grep that writes a prefix
 * before each row (`cat a.ts | grep -Hn --label=a.ts TODO`) is that grep's rows, not a print of the Language; through
 * a grep that writes none (`grep -v draft`), it stays one.
 * Called by tokenize.mjs.
 *
 * @param command - The shell command the Bash call ran, or '' when unknown.
 * @returns true when a print of another program's Output shapes sits between two prints of the Language
 * @example
 * readsApart('cat a.md; wc -l b.md; cat b.md') // => true
 * readsApart('wc -l *.md && cat guide.md') // => false
 */
export const readsApart = command => {
  const segments = command.trim() === '' ? [] : readSegments(command)
  const shapePrograms = new Set(SHAPES.flatMap(shape => shape.programs))
  let hasPrintedLanguage = false
  let hasShapesSince = false
  let fed = null
  let names = []
  let isPrefixed = false
  for (const seg of segments) {
    const program = programOf(seg)
    if (program !== null) {
      ;({ fed, isPrefixed } = feedStage(seg, program, fed, isPrefixed))
      names.push(...namesOf(program))
    }
    // only the last stage of a pipeline prints
    if (seg.op === '|' || seg.op === '|&') continue
    const prints = program !== null && printsOutput(seg, program)
    if (prints && fed !== null && !isPrefixed) {
      // the Language printed again after another program's rows: a file of its own
      if (hasPrintedLanguage && hasShapesSince) return true
      hasPrintedLanguage = true
      hasShapesSince = false
    } else if (prints && names.some(name => shapePrograms.has(name))) {
      hasShapesSince = hasPrintedLanguage
    }
    fed = null
    names = []
    isPrefixed = false
  }
  return false
}

/** Blocks past this size are not parsed to see whether they are JSON. */
const MAX_SNIFF = 200_000

/** `json` when the whole text parses as a JSON object or array, else null. */
const sniffJson = output => {
  const text = output.trim()
  if (text.length > MAX_SNIFF || !/^[[{]/.test(text) || !/[\]}]$/.test(text)) return null
  try { JSON.parse(text); return 'json' } catch { return null }
}

/** Fence line opening a fenced code block (0–3 spaces, then three or more backticks or tildes), and what follows the marks. */
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})([^]*)/

/** Level 2–6 Markdown heading. Runs in O(1) time (anchored at `^`, bounded quantifier). */
const DEEP_HEADING = /^#{2,6} \S/

/**
 * The branch line of `git status -b`: `## main...origin/main [ahead 1]`, `## main` with no upstream, a detached HEAD, a
 * repository with no commit. Runs in linear time (`\S+` ends at the first blank).
 */
const BRANCH_LINE = /^## (?:HEAD \(no branch\)|(?:No commits yet|Initial commit) on \S+|\S+(?: \[[^\]]+\])?)$/

/** Level 1 Markdown heading. Runs in O(1) time. */
const TOP_HEADING = /^# \S/

/** Bullet or numbered Markdown list item. Runs in linear time: `\s*` fails in O(1) at each backtracked space. */
const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)]) \S/

/**
 * Whether a line holds an in-line Markdown mark: two `**` at least one character apart, two backticks at least one
 * character apart, or `](` with `[` before it and `)` after it.
 *
 * Uses only `indexOf` and `lastIndexOf` so a 200,000-character line is scanned in linear time. Called by
 * {@link sniffMarkdown}.
 *
 * @param line - One line of the Output block.
 * @returns true when the line matches any of the three in-line marks
 * @example
 * hasInlineMarkdownMark('**Nothing is lost.**') // => true
 */
const hasInlineMarkdownMark = line => {
  // two `**` at least one character apart: the first takes 2 characters, so the second starts at least 3 later
  const boldStart = line.indexOf('**')
  if (boldStart !== -1 && line.lastIndexOf('**') >= boldStart + 3) return true
  // two backticks at least one character apart: the second starts at least 2 later
  const codeStart = line.indexOf('`')
  if (codeStart !== -1 && line.lastIndexOf('`') >= codeStart + 2) return true
  // a Markdown link `](` with `[` before it and `)` after it
  const linkOpen = line.indexOf('[')
  if (linkOpen === -1) return false
  const linkMiddle = line.indexOf('](', linkOpen + 1)
  return linkMiddle !== -1 && line.lastIndexOf(')') >= linkMiddle + 2
}

/**
 * Recognises Markdown from an Output block's text when the command names no Language (such as `curl` or `gh issue view`).
 *
 * Counts at least one level 2–6 heading outside fenced code blocks and at least two marks in all (each deep heading
 * and each fence line counts as a mark; each other line counts at most once). Stops reading as soon as `'md'` is
 * decided. Called by {@link planOutput}.
 *
 * @param output - The Output block's text.
 * @param hasGitStatus - Whether the command runs `git status`, whose branch line looks like a heading: a `##` line of its
 *   form then counts for nothing.
 * @returns `'md'` when the text is Markdown, else null
 * @example
 * sniffMarkdown('## What it does\n- Keeps headings coloured') // => 'md'
 * sniffMarkdown('# comment\n- item') // => null
 * sniffMarkdown('## main...origin/main\n- item', true) // => null
 */
export const sniffMarkdown = (output, hasGitStatus = false) => {
  // skip blocks past the sniffing cap so scanning stays bounded
  if (output.length > MAX_SNIFF) return null
  // the marks of the code block the line stands in, '' outside any
  let openFence = ''
  let hasDeepHeading = false
  let marks = 0
  let lineStart = 0
  // scan line by line without splitting the whole text, stopping as soon as `'md'` is decided
  while (lineStart <= output.length) {
    const newlineIndex = output.indexOf('\n', lineStart)
    const lineEnd = newlineIndex === -1 ? output.length : newlineIndex
    const line = output.slice(lineStart, lineEnd)
    const [, fence, afterFence] = FENCE_LINE.exec(line) ?? [null, '', '']
    // a block ends at a line of the marks that opened it, as many or more, with nothing after them: a ```` block can show ``` lines
    const isClosing = openFence !== '' && fence.startsWith(openFence) && afterFence.trim() === ''
    // a fence line that opens or closes a block counts as one mark
    if (isClosing || (openFence === '' && fence !== '')) {
      openFence = isClosing ? '' : fence
      marks++
      if (hasDeepHeading && marks >= 2) return 'md'
    } else if (openFence === '' && !(hasGitStatus && BRANCH_LINE.test(line))) {
      // outside fences a line counts once: as a deep heading, else as one other mark
      if (DEEP_HEADING.test(line)) {
        hasDeepHeading = true
        marks++
        if (marks >= 2) return 'md'
      } else if (TOP_HEADING.test(line) || LIST_ITEM.test(line) || hasInlineMarkdownMark(line)) {
        marks++
        if (hasDeepHeading && marks >= 2) return 'md'
      }
    }
    // end the loop once the final line has been checked
    if (newlineIndex === -1) break
    lineStart = newlineIndex + 1
  }
  return null
}

// ---------- which line is coloured how ----------

/** What {@link assignLines} gives a line drawn in the block's Language. */
export const BLOCK = 'block'

/** The programs whose hits the `grep` shape colours, from its entry in {@link SHAPES}. */
const GREP_PROGRAMS = new Set(SHAPES.find(shape => shape.id === 'grep').programs)

/** GNU wc's flags that take the next word as their value (`wc --total never a.md`), which is no file to count. */
const WC_VALUE_FLAGS = new Set(['--files0-from', '--total'])

/**
 * The words of a command that are neither flags nor their values: every word after `--`, which ends the flags
 * (`wc -l -- -notes.md`), and the words before it that do not open with `-` or follow a flag that takes a value.
 * Called by {@link planOutput}.
 *
 * @param args - A program's words after its name.
 * @param valueFlags - The program's flags that take the next word as their value.
 * @returns the words, in order
 * @example
 * operandsOf(['-l', '--', '-notes.md'], WC_VALUE_FLAGS) // => ['-notes.md']
 * operandsOf(['--total', 'never', 'a.md'], WC_VALUE_FLAGS) // => ['a.md']
 */
const operandsOf = (args, valueFlags) => {
  const words = []
  for (let k = 0; k < args.length; k++) {
    if (args[k] === '--') {
      words.push(...args.slice(k + 1))
      break
    }
    // a flag's value is the next word; any other word that does not open with `-` is an operand
    if (valueFlags.has(args[k])) k++
    else if (!args[k].startsWith('-')) words.push(args[k])
  }
  return words
}

/** wc's flags that each add a count to a row, by the letter of the short flag. */
const WC_COUNT_FLAGS = { '--bytes': 'c', '--chars': 'm', '--lines': 'l', '--words': 'w', '--max-line-length': 'L' }

/**
 * How many counts a `wc` writes before a file's name: one for each kind its flags ask for, or lines, words and bytes
 * (3) with none. Tells a row's last count from a name that opens with a number, in {@link countedNameAt}. Called by
 * {@link planOutput}.
 *
 * @param args - wc's words after the program.
 * @returns the number of counts, or 0 when the flags do not say (`-c` with `-m`: GNU wc writes both, BSD wc one)
 * @example
 * wcColumns(['-l', 'a.md']) // => 1
 * wcColumns(['a.md']) // => 3
 */
const wcColumns = args => {
  const kinds = new Set()
  for (const arg of args) {
    if (arg === '--') break
    if (arg.startsWith('--')) {
      const kind = WC_COUNT_FLAGS[arg.split('=')[0]]
      if (kind) kinds.add(kind)
    } else if (arg.startsWith('-')) for (const letter of arg.slice(1)) if ('clmwL'.includes(letter)) kinds.add(letter)
  }
  if (kinds.has('c') && kinds.has('m')) return 0
  return kinds.size === 0 ? 3 : kinds.size
}

/**
 * For each file a plan's `wc` counts, how many counts its rows may hold: a file named to two `wc` runs has two.
 * Called by {@link assignLines} and by the worker, for {@link countedNameAt}.
 *
 * @param plan - From {@link planOutput}; a plan without `columns` (an older hooks module's) gives an empty map.
 * @returns the numbers of counts by file name; a name missing from it, or with 0 among its numbers, takes any
 * @example
 * columnsOf({ language: null, shapes: ['wc'], counted: ['a.md'], columns: [1], grepped: [] }) // => Map { 'a.md' => Set { 1 } }
 */
export const columnsOf = plan => {
  const byName = new Map()
  for (const [k, name] of (plan.counted ?? []).entries()) {
    if (plan.columns?.[k] === undefined) continue
    if (!byName.has(name)) byName.set(name, new Set())
    byName.get(name).add(plan.columns[k])
  }
  return byName
}

// flags that take a value, by program, those of them that give the pattern (ag has none: its -f follows links), and
// the flags with which the program writes a file name or a number before each row it prints.
// A value flag missing here leaves its value among the words, where the first is taken for the pattern and the pattern
// for a file (`rg --color never "release notes" src`), so each list holds every such flag in the program's own help:
// GNU and BSD grep with git grep, rg 16 and ag 2.2. A value that is optional and joined with `=` (grep's
// `--color=never`) is not one
const GREP_FLAGS = {
  grep: {
    values: [
      '-e', '-f', '-d', '-D', '--regexp', '--file', '--include', '--exclude', '--exclude-from', '--exclude-dir', '--include-dir', '--label',
      '--binary-files', '--devices', '--directories', '--group-separator', '--max-depth', '--threads', '--parent-basename',
    ],
    patterns: ['-e', '-f', '--regexp', '--file'],
    // `--label` names stdin and prints nothing by itself: the name shows only with -H
    prefixes: ['-n', '-H', '-b', '--line-number', '--with-filename', '--byte-offset'],
  },
  rg: {
    values: [
      '-e', '-f', '-g', '-G', '-t', '-T', '-j', '-M', '-E', '-r', '-d', '--regexp', '--file', '--glob', '--glob-not', '--iglob', '--type',
      '--type-not', '--type-add', '--type-clear', '--threads', '--max-columns', '--encoding', '--engine', '--replace', '--max-depth',
      '--maxdepth', '--max-filesize', '--max-bytes', '--sort', '--sortr', '--pre', '--pre-glob', '--ignore-file', '--in', '--in0', '--color',
      '--colors', '--context-separator', '--field-context-separator', '--field-match-separator', '--path-separator', '--hostname-bin',
      '--hyperlink-format', '--dfa-size-limit', '--regex-size-limit', '--generate',
    ],
    patterns: ['-e', '-f', '--regexp', '--file'],
    prefixes: ['-n', '-H', '-b', '--line-number', '--with-filename', '--byte-offset', '--column', '--vimgrep'],
  },
  ag: {
    values: [
      '-G', '-g', '-p', '-W', '--ignore', '--ignore-dir', '--depth', '--pager', '--path-to-ignore', '--file-search-regex', '--filename-pattern',
      '--width', '--workers', '--color-line-number', '--color-match', '--color-path', '--ackmate-dir-filter',
    ],
    patterns: [],
    prefixes: ['-H', '--heading', '--numbers', '--filename', '--column', '--ackmate', '--vimgrep'],
  },
}
// context and count flags take a number in every grep; ag's can go without one, so only a number is taken as theirs
const COUNT_FLAGS = new Set(['-A', '-B', '-C', '-m', '--after-context', '--before-context', '--context', '--max-count', '--after', '--before'])

/** Grep flags that ask the grep to print context rows around hits (`-` separators and `--` group breaks). */
const GREP_CONTEXT_FLAGS = new Set([
  '-A', '-B', '-C',
  '--after-context', '--before-context', '--context',
  '--after', '--before',
  '--passthru', '--passthrough',
])

/** git grep's own flags for the whole function around a hit. ag's `-W` is the width of a row, and the others have neither. */
const GIT_GREP_CONTEXT_FLAGS = new Set(['-W', '--function-context'])

/**
 * Whether a grep program was given a flag that asks it to print context rows (`-A`, `-B`, `-C`, `--context`, `-3`, ...).
 *
 * Called by {@link planOutput} to set `context` on the returned {@link OutputPlan}.
 *
 * @param program - A grep, rg, ag or git grep program, from {@link programOf}.
 * @returns true when any context flag or single-digit numeric flag (`-3`) is present
 * @example
 * hasContextFlag({ name: 'grep', args: ['-n', '-A', '1', 'x', 'notes'] }) // => true
 * hasContextFlag({ name: 'grep', args: ['-n', 'x', 'notes'] }) // => false
 */
const hasContextFlag = program => {
  const { flags } = grepArgs(program)
  // inspect each parsed flag for a named context flag or a single-digit shorthand (`-3`)
  for (const flag of flags) {
    if (GREP_CONTEXT_FLAGS.has(flag) || /^-\d$/.test(flag) || (program.name === 'git' && GIT_GREP_CONTEXT_FLAGS.has(flag))) return true
  }
  return false
}

/**
 * What a grep can print before each row, out of {@link GREP_PREFIXES}. Called by {@link planOutput}.
 *
 * A line number needs a flag, but for ag, which prints it unless it reads stdin. A path is printed by a search with no file
 * named, by git grep, and with `-H`. It may be printed for several files, a folder, a glob or a variable, of which only one
 * file may be there: such a grep is planned with and without it. As grep, rg 14, ag 2.2 and git printed them to a pipe.
 *
 * @param program - A grep, rg, ag or git grep program, from {@link programOf}.
 * @param isFed - Whether the grep's stdin is a pipe or a file, which it reads when no file is named.
 * @returns the prefixes, none for a grep that prints its rows bare
 * @example
 * prefixesOf({ name: 'grep', args: ['ERROR', 'app.log'] }, false) // => []
 * prefixesOf({ name: 'grep', args: ['-rn', 'TODO', 'src'] }, false) // => ['path:line:', 'line:']
 */
const prefixesOf = (program, isFed) => {
  const { flags } = grepArgs(program)
  const has = (...names) => names.some(name => flags.has(name))
  const isAg = program.name === 'ag'
  const isGit = program.name === 'git'
  const searchesByItself = isAg || program.name === 'rg'
  const isRecursive = !searchesByItself && has('-r', '-R', '--recursive', '--dereference-recursive', '-d', '--directories')
  const files = searchedOf(program)
  // with no file named, grep reads stdin, rg and ag do when something feeds it, and git grep never does
  const readsStdin = files.length === 0 ? !isGit && !isRecursive && (isFed || !searchesByItself) : files.every(file => file === '-')
  const isCount = has('-c', '--count', '--count-matches')
  const isNumbered = isAg
    ? !readsStdin && !has('--nonumbers')
    : has('-n', '--line-number', '-b', '--byte-offset', '--column', '--vimgrep') && !has('-N', '--no-line-number')
  const line = isNumbered && !isCount
  // rg's -h is its help, and its -I what the others call -h
  const isPathHidden = has('--no-filename', '--nofilename', program.name === 'rg' ? '-I' : '-h')
  const isPathSure = has('-H', '--with-filename', '--filename', '--vimgrep') || isGit || (files.length === 0 && !readsStdin)
  const isPathPossible = isPathSure || (!readsStdin && (isRecursive || files.length > 1 || files.some(file => /[*?[{$`]/.test(file) || (searchesByItself && extensionOf(file) === null))))
  if (isPathHidden || !isPathPossible) return line ? ['line:'] : []
  if (!line) return ['path:']
  return isPathSure ? ['path:line:'] : ['path:line:', 'line:']
}

/**
 * Whether a line is a row the command's grep can print, by the prefix it opens with. Called by {@link assignLines} for a
 * line of a block with no Language that is no hit by the `grep` shape's strong form.
 *
 * @param line - A line of the block.
 * @param prefixes - What the grep can print, from {@link prefixesOf}.
 * @param allowsContext - Whether it can print context rows, whose separators are `-`.
 * @returns true when the line opens with one of the prefixes, or is the `--` between two groups of context rows
 * @example
 * isWeakGrepRow('12:text', ['line:'], false) // => true
 * isWeakGrepRow('2026-12-16 12:30:45 ERROR', ['line:'], false) // => false
 */
const isWeakGrepRow = (line, prefixes, allowsContext) =>
  (allowsContext && line === '--') || prefixes.some(prefix => (allowsContext ? CONTEXT_ROWS : HIT_ROWS)[prefix].test(line))

/** How a hit opens, by prefix. Each runs in linear time: `[^:]*` ends at the first `:`, and each dot is tried once. */
const HIT_ROWS = {
  'path:line:': /^[^:\s][^:]*:\d+:/,
  'path:': /^(?:[^:\s/]*\/[^:]*:|[^:\s/]+\.[A-Za-z0-9]+:)/,
  'line:': /^\d+:/,
}

/** How a hit or a context row opens, by prefix. A context row with a path alone (`a.md-text`) reads like any other text. */
const CONTEXT_ROWS = {
  'path:line:': /^[^:\s][^:]*?[:-]\d+[:-]/,
  'path:': HIT_ROWS['path:'],
  'line:': /^\d+[:-]/,
}

/**
 * A grep's flags and its other words, told apart as getopt tells them, with the program's own table (rg's `-t` takes a
 * file type, ag's takes nothing).
 *
 * In a group of short flags, the first that takes a value takes the rest of the group (`-efoo`) or else the next word
 * (`-ne foo`); a long flag takes the next word unless joined with `=`; `--` ends the flags. Called by
 * {@link searchedOf} and {@link prefixesRows}.
 *
 * @param program - A grep, rg, ag or git grep program, from programOf.
 * @returns `flags` (each short flag as `-n`, each long one by its name), `words` (neither flags nor their values, in
 *   order), `hasPatternFlag` (a flag gave the pattern, so no word is it), the program's `table` in {@link GREP_FLAGS}
 *   and `label` (the value of `--label`, or null)
 * @example
 * grepArgs({ name: 'grep', args: ['-Hn', '-e', 'release notes', 'src/app.ts'] })
 * // => { flags: Set { '-H', '-n', '-e' }, words: ['src/app.ts'], hasPatternFlag: true, table: GREP_FLAGS.grep, label: null }
 */
const grepArgs = program => {
  const table = GREP_FLAGS[program.name === 'rg' || program.name === 'ag' ? program.name : 'grep']
  const takesValue = flag => table.values.includes(flag) || COUNT_FLAGS.has(flag)
  // a count flag takes the next word only when it is a number
  const takesNext = (flag, next) => !COUNT_FLAGS.has(flag) || /^\d+$/.test(next ?? '')
  // git grep's words start after its subcommand, found as namesOf finds it: in `git -C grep grep`, the first `grep` is
  // a folder
  const args = program.name === 'git' ? gitSubcommand(program.args).rest : program.args
  const flags = new Set()
  const words = []
  let hasPatternFlag = false
  let label = null
  for (let k = 0; k < args.length; k++) {
    const arg = args[k]
    if (arg === '--') {
      words.push(...args.slice(k + 1))
      break
    }
    if (arg.startsWith('--')) {
      const flag = arg.split('=')[0]
      flags.add(flag)
      // the name grep gives stdin, after `=` or as the next word
      if (flag === '--label') label = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : (args[k + 1] ?? null)
      if (table.patterns.includes(flag)) hasPatternFlag = true
      if (takesValue(flag) && !arg.includes('=') && takesNext(flag, args[k + 1])) k++
      continue
    }
    if (arg.startsWith('-') && arg.length > 1) {
      // a group of short flags: the first that takes a value takes the rest of the group, or else the next word
      for (let c = 1; c < arg.length; c++) {
        const flag = `-${arg[c]}`
        flags.add(flag)
        if (!takesValue(flag)) continue
        if (table.patterns.includes(flag)) hasPatternFlag = true
        if (c === arg.length - 1 && takesNext(flag, args[k + 1])) k++
        break
      }
      continue
    }
    words.push(arg)
  }
  return { flags, words, hasPatternFlag, table, label }
}

/**
 * The files and folders a grep searches: its words that are not flags, flag values or the pattern. The pattern is the
 * value of `-e` or `-f`, else the first word left. Called by {@link planOutput}.
 *
 * @param program - A grep, rg, ag or git grep program, from programOf.
 * @returns the searched names, in order
 * @example
 * searchedOf({ name: 'grep', args: ['-n', 'release notes', 'src/app.ts'] }) // => ['src/app.ts']
 */
const searchedOf = program => {
  const { words, hasPatternFlag } = grepArgs(program)
  // without -e or -f, the first word is the pattern
  return hasPatternFlag ? words : words.slice(1)
}

/**
 * The name a grep prints before the rows it read from stdin: the value of `--label`, shown only with -H, and only when
 * the grep reads stdin (no file given, or `-` among them). Its rows then name it as a searched file's rows name the
 * file (`release notes.ts:3:`). Called by {@link planOutput}.
 *
 * @param program - A grep, rg, ag or git grep program, from programOf.
 * @returns the label in a list, or an empty list when the grep prints none
 * @example
 * labelOf({ name: 'grep', args: ['-Hn', '--label=release notes.ts', 'TODO'] }) // => ['release notes.ts']
 * labelOf({ name: 'grep', args: ['--label=draft.md', '-v', 'draft'] }) // => []
 * labelOf({ name: 'grep', args: ['-Hn', '--label=x.md', 'TODO', 'src/a.ts'] }) // => []
 */
const labelOf = program => {
  const { flags, label } = grepArgs(program)
  const files = searchedOf(program)
  const readsStdin = files.length === 0 || files.includes('-')
  return label !== null && label !== '' && readsStdin && (flags.has('-H') || flags.has('--with-filename')) ? [label] : []
}

/**
 * Whether a grep writes a file name or a number before each row it prints (`grep -Hn`, `rg --vimgrep`): its rows are
 * then the `grep` shape's, not lines of the text it read. Called by {@link readsApart}.
 *
 * @param program - A grep, rg, ag or git grep program, from programOf.
 * @returns true when one of the program's prefix flags is given
 * @example
 * prefixesRows({ name: 'grep', args: ['-Hn', '--label=src/x.ts', 'TODO'] }) // => true
 * prefixesRows({ name: 'grep', args: ['--label=draft.md', '-v', 'draft'] }) // => false
 */
const prefixesRows = program => {
  const { flags, table } = grepArgs(program)
  return table.prefixes.some(flag => flags.has(flag))
}

/**
 * Whether a line is a grep hit in a file or folder the command gave the grep: `src/release notes.ts:12:`,
 * `Makefile:3:` or, under a folder, `docs/my notes/a.md:3:`.
 *
 * The strong form takes no path with a space or without a `.` or `/`, as prose can hold one before a colon; the
 * command naming the file tells them apart. A context row (`-` for `:`) is taken for a name with a space; for a name
 * without one it reads like a date (`2026-11-28` after a file named `2026`), so only the hit's `:` form is taken.
 * Each check reads the line once. Called by {@link assignLines}.
 *
 * @param line - A line of the block.
 * @param grepped - The names the command gave a grep, from {@link planOutput}.
 * @returns true when the line is a hit in one of them
 * @example
 * isHitOf('src/release notes.ts:12:deploy', new Set(['src/release notes.ts'])) // => true
 * isHitOf('Makefile:3:TODO', new Set(['Makefile'])) // => true
 * isHitOf('2026-11-28 release', new Set(['2026'])) // => false
 */
const isHitOf = (line, grepped) => {
  for (const name of grepped) {
    if (!line.startsWith(name)) continue
    const rest = line.slice(name.length)
    // the line number right after the name (a context row's `-` only when the name has a space), or a path under the
    // named folder before it
    if ((/\s/.test(name) ? /^[:-]\d+[:-]/ : /^:\d+:/).test(rest) || /^\/[^:\n]*[:-]\d+[:-]/.test(rest)) return true
  }
  return false
}

/**
 * Whether a grep writes both a file name and a line number before each row (`grep -Hn`, `rg --vimgrep`): rows of
 * `path:12:`, the form a block with a Language still tells from its lines. Called by {@link feedStage}.
 *
 * @param program - A grep, rg, ag or git grep program, from programOf.
 * @returns true when the flags ask for both
 * @example
 * writesHits({ name: 'grep', args: ['-Hn', 'TODO'] }) // => true
 * writesHits({ name: 'grep', args: ['-n', 'TODO'] }) // => false
 */
const writesHits = program => {
  const { flags } = grepArgs(program)
  if (flags.has('--vimgrep')) return true
  const isNamed = ['-H', '--with-filename', '--filename'].some(flag => flags.has(flag))
  return isNamed && ['-n', '--line-number', '--numbers'].some(flag => flags.has(flag))
}

/**
 * The path and line number a grep hit names: by the `grep` shape's strong form, else as a hit in a file or folder the
 * command gave the grep (`Makefile:3:`), which the strong form does not take. Called by {@link adoptContextRows}.
 *
 * @param line - A line with the `grep` scope.
 * @param grepped - The names the command gave a grep, from {@link planOutput}.
 * @returns `{ path, number }`, or null for a row that is no hit (a context row)
 * @example
 * hitOf('Makefile:3:TODO', new Set(['Makefile'])) // => { path: 'Makefile', number: 3 }
 */
const hitOf = (line, grepped) => {
  const strong = SHAPE_BY_ID.get('grep').strong.exec(line)
  if (strong !== null) return { path: strong[1], number: Number(strong[2]) }
  for (const name of grepped) {
    if (!line.startsWith(name)) continue
    // the name itself, or a path under the named folder, then `:12:`
    const hit = /^(\/[^:\n]*)?:(\d+):/.exec(line.slice(name.length))
    if (hit !== null) return { path: name + (hit[1] ?? ''), number: Number(hit[2]) }
  }
  return null
}

/**
 * Where the name starts in wc's row for a file the command gave it: counts, then that file's name as written.
 *
 * GNU wc writes a lone file's count unpadded (`7 release notes.md`), which the `wc` shape's strong form does not take
 * when the name has a space or no `.` or `/` (prose looks the same). The command naming the file tells them apart.
 * The name is matched at the line's end, so one that opens with a number (`7 2026 notes.md`) is found too, and of two
 * names that fit, the longer is the file's. A name fits only with as many counts before it as its `wc` writes, so in
 * `wc -l "2026 report.md"; wc report.md` the row `7 30 2026 report.md` is `report.md`'s, its last count 2026. Each
 * check reads the line once. Called by {@link assignLines} (through {@link isCountOf}) and by the worker, which draws
 * the name in the default colour.
 *
 * @param line - A line of the block.
 * @param counted - The files the command gave `wc`, from {@link planOutput}.
 * @param columns - From {@link columnsOf}: the numbers of counts each file's rows may hold. Empty takes any.
 * @returns the index of the name's first character, or -1 when the line counts none of those files
 * @example
 * countedNameAt('7 release notes.md', new Set(['release notes.md'])) // => 2
 * countedNameAt('7 2026 notes.md', new Set(['2026 notes.md'])) // => 2
 * countedNameAt('7 release notes', new Set(['release notes.md'])) // => -1
 * countedNameAt('7 30 2026 report.md', new Set(['2026 report.md', 'report.md']), new Map([['2026 report.md', new Set([1])], ['report.md', new Set([3])]])) // => 10
 */
export const countedNameAt = (line, counted, columns = new Map()) => {
  // a row that does not open with a count is no wc row, whatever names follow
  if (!/^\s*\d/.test(line)) return -1
  let at = -1
  for (const name of counted) {
    if (!line.endsWith(name)) continue
    const counts = line.slice(0, line.length - name.length)
    // before the name: digits and spaces only, at least one count, and a space before the name
    if (!/\s$/.test(counts) || !/\d/.test(counts) || /[^\d\s]/.test(counts)) continue
    // as many counts as the file's wc writes, when the command says how many
    const allowed = columns.get(name)
    if (allowed !== undefined && !allowed.has(0) && !allowed.has(counts.trim().split(/\s+/).length)) continue
    if (at === -1 || counts.length < at) at = counts.length
  }
  return at
}

/** Whether a line is wc's row for a file the command gave it, by {@link countedNameAt}. Called by {@link assignLines}. */
const isCountOf = (line, counted, columns) => countedNameAt(line, counted, columns) !== -1

/** The characters a regex `.` stops at inside a line (`\n` splits the lines before any test). */
const DOT_STOPS = ['\r', ' ', ' ']

/**
 * Whether a line with a \r, U+2028 or U+2029 in it can still be wc's counts and a name: such a character may stand in
 * the blank space around the counts, and never in the name.
 *
 * The `wc` shape reads the name with `[^\n]`, which keeps its tests linear; 0.1.0 read it with `.`, which stops at
 * these characters, and a block with no Language colours exactly the lines 0.1.0 coloured. Reads the line a fixed
 * number of times. Called by {@link assignLines} before the `wc` shape's tests.
 *
 * @param line - A line of the block.
 * @returns false when the name would hold one of the characters; true for a line with none of them
 * @example
 * isNameUnbroken('1 release notes') // => false
 * isNameUnbroken('1\r2 notes.md') // => true
 */
const isNameUnbroken = line => {
  const last = Math.max(...DOT_STOPS.map(stop => line.lastIndexOf(stop)))
  if (last === -1) return true
  // up to the last of them there are counts and blank space only, as the name starts after it
  const before = line.slice(0, last + 1)
  if (/[^\d\s]/.test(before)) return false
  // after a count, more counts or the name must follow; with no count yet, the whole row starts after it
  return !/\d/.test(before) || /\S/.test(line.slice(last + 1))
}

/**
 * Gives the `grep` shape to the context rows around a hit (`grep -A 1`): `src/a.ts-13-text` beside `src/a.ts:12:text`.
 *
 * A context row alone reads like prose (`7-day trial`), so in a block with a Language no test takes it. The hit beside
 * it tells it apart: a context row names the same path and the line number next to its neighbour's. Left in the
 * Language, such a row can open a comment (`src/a.ts-13-/*`) that runs into the file printed after the grep. Each line
 * is read once per direction. Called by {@link assignLines}.
 *
 * @param lines - The block's lines.
 * @param scopes - What {@link assignLines} gave each line so far; the context rows found are set to the `grep` scope.
 * @param grepped - The names the command gave a grep, whose hits {@link hitOf} reads too.
 * @example
 * const scopes = ['text.output.grep', 'block']
 * adoptContextRows(['src/a.ts:12:const a = 1', 'src/a.ts-13-/*'], scopes, new Set()) // scopes[1] => 'text.output.grep'
 */
const adoptContextRows = (lines, scopes, grepped) => {
  const grep = shapeScope('grep')
  // forwards for the rows after a hit (-A), backwards for the rows before it (-B)
  for (const step of [1, -1]) {
    let path = null
    let number = 0
    for (let k = step === 1 ? 0 : lines.length - 1; k >= 0 && k < lines.length; k += step) {
      const hit = scopes[k] === grep ? hitOf(lines[k], grepped) : null
      if (hit !== null) {
        path = hit.path
        number = hit.number
      } else if (path !== null && lines[k].startsWith(`${path}-${number + step}-`)) {
        // a context row: the same file, the next line in this direction
        scopes[k] = grep
        number += step
      } else path = null
    }
  }
}

/**
 * Gives each line of an Output block what colours it: the first Output shape of the plan it has, else the block's
 * Language, else nothing.
 *
 * Called by the hooks module (through {@link hasColour}) and by the worker, so both read a block the same way. In a
 * block with a Language a line takes a shape only by its `strong` test: `metadata:` or `## Usage` in a Markdown file
 * stays Markdown even when the command also ran `ls` or `git status`.
 *
 * @param lines - The block's lines.
 * @param plan - From {@link planOutput}; the worker passes `language: null` when the Language has no grammar.
 * @returns per line, an Output shape's scope (`text.output.ls`), {@link BLOCK}, or null for a line left as it is
 * @example
 * assignLines(['  95 a.md', '# Title'], { language: 'md', shapes: ['wc'] })
 * // => ['text.output.wc', 'block']
 * assignLines(['metadata:'], { language: 'md', shapes: ['ls'] })
 * // => ['block']
 */
export const assignLines = (lines, plan) => {
  const shapes = plan.shapes.map(id => SHAPE_BY_ID.get(id)).filter(Boolean)
  // with a Language, only rows nothing but the command prints take a shape; prose stays in the Language
  const isStrongOnly = plan.language !== null
  // a plan that says nothing about the grep keeps every form of its rows
  const allowsContext = plan.context !== false
  const prefixes = plan.prefixes ?? GREP_PREFIXES
  const counted = new Set(plan.counted ?? [])
  const columns = columnsOf(plan)
  const grepped = new Set(plan.grepped ?? [])
  const scopes = lines.map(line => {
    const shape = shapes.find(s => {
      // a wc row's name holds no character a regex `.` stops at
      if (s.id === 'wc' && !isNameUnbroken(line)) return false
      if (s.strong.test(line) || (s.id === 'wc' && isCountOf(line, counted, columns)) || (s.id === 'grep' && isHitOf(line, grepped))) return true
      if (isStrongOnly) return false
      if (s.id === 'grep') return isWeakGrepRow(line, prefixes, allowsContext)
      return s.weak !== null && s.weak.test(line)
    })
    if (shape) return shapeScope(shape.id)
    return plan.language === null ? null : BLOCK
  })
  // a grep's context rows read like prose, so with a Language only the hit beside them tells them
  if (isStrongOnly && shapes.some(s => s.id === 'grep')) adoptContextRows(lines, scopes, grepped)
  return scopes
}

/**
 * Whether a plan colours anything of an Output block, so a block with nothing to colour is drawn by Claude Code as is.
 *
 * @param lines - The block's lines.
 * @param plan - From {@link planOutput}.
 * @returns true when the block has a Language or a line with one of the plan's Output shapes
 * @example
 * hasColour(['hello'], { language: null, shapes: ['ls'] }) // => false
 */
export const hasColour = (lines, plan) => plan.language !== null || assignLines(lines, plan).some(scope => scope !== null)
