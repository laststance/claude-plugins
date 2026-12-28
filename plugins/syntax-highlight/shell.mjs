// Shell command lexer shared by tokenize.mjs (the node worker) and the hooks module: no Node, no I/O.
// It splits a command into segments (simple commands) with their words, heredocs and redirections, the way a shell
// reads them; each segment keeps the operator that ended it (`|`, `&&`, `;`, a newline, or null for the last).

const OP = /^(?:&>>?|\d*(?:<<<|<<-?|<>|>>|>&|<&|>\||>|<)(?:&?\d+-?)?|\|\||&&|\|&|[|&;()\n])/

export const lex = src => {
  const segments = []
  // the innermost subshell open here, or null: seg.subshell keeps it, and `end` is the index of the first segment after its `)`
  let subshell = null
  let seg = { words: [], heredocs: [], redirs: [], subshell }
  const pending = []
  let next = null // flag for the next word: 'redir' | 'herestring' | 'heretag'
  let isStdin = false // the next 'redir' word is the file a `<` reads
  const endSegment = op => { if (seg.words.length || seg.heredocs.length) { seg.op = op; segments.push(seg) } seg = { words: [], heredocs: [], redirs: [], subshell } }

  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (c === ' ' || c === '\t') { i++; continue }
    if (c === '\\' && src[i + 1] === '\n') { i += 2; continue }
    if (c === '#') { while (i < src.length && src[i] !== '\n') i++; continue }
    const op = (/^\d*[<>]|^&>|^[|&;()\n]/.test(src.slice(i, i + 4)) ? OP.exec(src.slice(i, i + 12)) : null)
    if (op) {
      const o = op[0]
      i += o.length
      if (o === '\n') {
        for (const h of pending.splice(0)) {
          const bodyStart = i
          let j = i
          while (j <= src.length) {
            let e = src.indexOf('\n', j)
            if (e < 0) e = src.length
            const line = h.strip ? src.slice(j, e).replace(/^\t+/, '') : src.slice(j, e)
            if (line === h.tag) { h.body = [bodyStart, j]; i = Math.min(e + 1, src.length); break }
            if (e >= src.length) { h.body = [bodyStart, src.length]; i = src.length; break }
            j = e + 1
          }
        }
        endSegment('\n')
      } else if (/<<<$|<<-?$/.test(o.replace(/\d+/g, '').replace(/&.*/, ''))) {
        next = o.includes('<<<') ? 'herestring' : (o.includes('-') ? 'heretagStrip' : 'heretag')
        // a heredoc or here-string feeds stdin unless it names another descriptor (`3<<< text`)
        isStdin = /^0?</.test(o)
      } else if (/[<>]/.test(o)) {
        next = /&\d*-?$/.test(o) ? null : 'redir'
        // `< file` (or `0< file`) feeds the segment's stdin: the word after it is kept as seg.stdin too
        isStdin = /^0?<$/.test(o)
        // `> file`, `>> file`, `>| file` or `&> file` takes what the segment prints
        if (/^(?:1?(?:>>?|>\|)|&>>?)$/.test(o)) seg.isSaved = true
      } else if (o !== '&>' && o !== '&>>') {
        endSegment(o)
        // what a subshell sets is gone after its `)`; a `case` pattern's `)` closes none
        if (o === '(') subshell = { outer: subshell, end: Infinity }
        else if (o === ')' && subshell !== null) {
          subshell.end = segments.length
          subshell = subshell.outer
        }
        seg.subshell = subshell
      } else next = 'redir'
      continue
    }
    // a word
    const start = i
    let value = ''
    const map = []
    const literal = []
    // the stretch of the word each character stands in, counted up at each quote: odd inside quotes, even outside. A
    // variable's name ends with its stretch (`"$F"md`), and only an unquoted one is split into words
    const stretches = []
    let stretch = 0
    // records whether each character came from single quotes, `$'...'` or after `\`, so variable expansion skips it
    const push = (ch, at, isLiteral = false) => { value += ch; map.push(at); literal.push(isLiteral); stretches.push(stretch) }
    while (i < src.length) {
      const ch = src[i]
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === ';' || ch === '|' || ch === '&' || ch === '<' || ch === '>' || ch === '(' || ch === ')') break
      if (ch === "'") {
        const e = src.indexOf("'", i + 1)
        const end = e < 0 ? src.length : e
        stretch++
        for (let k = i + 1; k < end; k++) push(src[k], k, true)
        stretch++
        i = e < 0 ? src.length : e + 1
      } else if (ch === '$' && src[i + 1] === "'") {
        let k = i + 2
        stretch++
        while (k < src.length && src[k] !== "'") { if (src[k] === '\\') { push(src[k], k, true); k++ } if (k < src.length) push(src[k], k, true); k++ }
        stretch++
        i = k + 1
      } else if (ch === '"') {
        let k = i + 1
        stretch++
        while (k < src.length && src[k] !== '"') {
          if (src[k] === '\\' && '$`"\\\n'.includes(src[k + 1] ?? '')) { if (src[k + 1] !== '\n') push(src[k + 1], k + 1, true); k += 2 }
          else { push(src[k], k, false); k++ }
        }
        stretch++
        i = k + 1
      } else if (ch === '\\') {
        if (src[i + 1] !== '\n' && i + 1 < src.length) push(src[i + 1], i + 1, true)
        i += 2
      } else if ((ch === '$' && src[i + 1] === '(') || ch === '`') {
        // command substitution kept inside the word, raw
        let depth = ch === '`' ? 0 : 1
        let k = i + (ch === '`' ? 1 : 2)
        push(ch, i, false); if (ch === '$') push('(', i + 1, false)
        while (k < src.length && (ch === '`' ? src[k] !== '`' : depth > 0)) {
          if (ch !== '`') { if (src[k] === '(') depth++; else if (src[k] === ')') depth-- }
          push(src[k], k, false); k++
        }
        // the loop stops at a closing backtick, and past a closing parenthesis: the character after `$(…)` is not its own
        i = ch === '`' ? k + 1 : k
      } else { push(ch, i, false); i++ }
    }
    const word = { start, end: Math.min(i, src.length), value, map, literal, stretches }
    // seg.stdin is what the last redirection of stdin reads, as the shell applies them left to right: the file after
    // `<`, or a word with no name for a heredoc or a here-string, whose text has no file
    if (next === 'heretag' || next === 'heretagStrip') {
      const h = { tag: value, strip: next === 'heretagStrip', body: null }
      pending.push(h); seg.heredocs.push(h)
      if (isStdin) seg.stdin = { ...word, value: '' }
      isStdin = false
    } else if (next === 'herestring') {
      seg.herestring = word
      if (isStdin) seg.stdin = { ...word, value: '' }
      isStdin = false
    } else if (next === 'redir') {
      seg.redirs.push(word)
      if (isStdin) seg.stdin = word
      isStdin = false
    }
    else seg.words.push(word)
    next = null
  }
  endSegment(null)
  return segments
}


/** Programs that run the next word as the real command (`env FOO=1 node`, `sudo ls`). */
export const WRAPPERS = new Set(['env', 'sudo', 'time', 'exec', 'command', 'nohup', 'uv', 'run', 'poetry', 'pipx', 'npx', 'bunx', 'pnpm', 'dlx', 'xcrun', 'caffeinate'])

/** Words of the shell's own that open a list of commands (`do cat a.md`). Not `if`, `while` and `until`: what follows them is a test. */
export const LIST_OPENERS = new Set(['do', 'then', 'else', '{'])

/** A leading `NAME=value` word: an assignment, not the program. */
export const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/

/** The file name of a word's path (`/usr/bin/git` -> `git`). */
export const base = w => w.value.slice(w.value.lastIndexOf('/') + 1)

/**
 * Where a segment's program stands among its words, past `do`, `then`, `else` and `{`, assignments and wrappers.
 *
 * Called by {@link programOf}, and by outputs.mjs for the words after `export` and the like.
 *
 * @param seg - One segment from {@link lex}.
 * @returns the index of the program's word, or -1 for a segment with none (assignments only, or `then` on a line of its own)
 * @example
 * programIndexOf(lex('sudo FOO=1 cat a.md')[0]) // => 2
 * programIndexOf(lex('then cat a.md')[0]) // => 1
 */
export const programIndexOf = seg => {
  const ws = seg.words
  let isListStart = true
  for (let k = 0; k < ws.length; k++) {
    const v = ws[k].value
    // a list opener is one only as the segment's first words (`do { cat a.md`)
    if (isListStart && LIST_OPENERS.has(v)) continue
    isListStart = false
    // assignments and wrappers stand before the program, a wrapper's own flags too
    if (ASSIGN.test(v) || WRAPPERS.has(v) || (k > 0 && WRAPPERS.has(ws[k - 1].value) && v.startsWith('-'))) continue
    return k
  }
  return -1
}

/**
 * Finds the program a segment runs, by {@link programIndexOf}.
 *
 * @param seg - One segment from {@link lex}.
 * @returns `{ name, args }` (`args` the plain words after the program), or null for a segment with no program
 * @example
 * programOf(lex('sudo FOO=1 cat a.md')[0]) // => { name: 'cat', args: ['a.md'] }
 */
export const programOf = seg => {
  const index = programIndexOf(seg)
  return index === -1 ? null : { name: base(seg.words[index]), args: seg.words.slice(index + 1).map(w => w.value) }
}
