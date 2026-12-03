import { LITERAL_DOLLAR, LITERAL_LEFT_BRACE, LITERAL_RIGHT_BRACE, MAX_SUBSTITUTION_DEPTH, RESERVED_WORDS } from '../constants'
import type { ShellDialect } from '../constants'
import { restoreLiterals } from './restoreLiterals'
import { substitutionTextsOf } from './substitutionTextsOf'

/** One redirection of a simple command: `> file`, `2>> file`, `<< EOF`, `<<< text`. */
export type Redirect = {
  /** The operator without its file descriptor: `>`, `>>`, `>|`, `&>`, `&>>`, `>&`, `<`, `<<`, `<<-`, `<<<`, `<&`, `<>`. */
  operator: string
  /** The word after the operator, quotes removed: a file, a descriptor, a heredoc's delimiter, a here-string's text. */
  target: string
  /** What a heredoc holds, from the line after its operator up to its delimiter; `undefined` for any other operator. */
  body: string | undefined
}

/** One simple command: its words with the quotes removed, and the redirections written around them. */
export type SimpleCommand = {
  words: string[]
  redirects: Redirect[]
  /**
   * How many subshells (`( … )`) and substitutions (`$( )`, backticks) around the command it runs in: what it
   * assigns is gone when the subshell ends. `0` for a command of the line itself.
   */
  scopeDepth: number
  /** Which subshell or substitution it runs in, among all of them in the text: two siblings at one depth have two ids. `0` for the line itself. */
  scopeId: number
}

/** The scope a list of commands runs in: how deep it is, and which one it is. */
type Scope = { depth: number; id: number }

/** A heredoc whose body starts on the line after the one that opened it. */
type PendingHeredoc = {
  redirect: Redirect
  /** `<<-` ignores the tabs in front of the delimiter line. */
  isStrippingTabs: boolean
  /** A delimiter written without quotes or a backslash lets the shell run the `$( )` and backticks of the body. */
  isExpanding: boolean
}

/** The characters that end an unquoted word. */
const WORD_END_CHARACTERS: Record<ShellDialect, string> = {
  posix: ' \t\r\n|&;()<>',
  powershell: ' \t\r\n|&;(){}<>',
}

/** A redirection operator at the start of a token, with the file descriptor written in front of it. Sticky: it matches at `lastIndex` only. */
const REDIRECT_OPERATOR: Record<ShellDialect, RegExp> = {
  posix: /(\d*)(&>>|&>|>>!|>>|>\||>&!|>&|>!|>|<<<|<<-|<<|<&|<>|<)/y,
  powershell: /(\d+|\*)?(>>|>&|>|<)/y,
}

/** A separator between commands. Sticky: it matches at `lastIndex` only. */
const COMMAND_SEPARATOR: Record<ShellDialect, RegExp> = {
  posix: /\|&|\|\||\||&&|&|;;&|;;|;&|;/y,
  powershell: /\|\||\||&&|&|;|[{}]/y,
}

/** What a backslash may escape inside POSIX double quotes. Any other backslash is text. */
const POSIX_DOUBLE_QUOTE_ESCAPES = '\\"$`'

/** A character that is text where it was written (in quotes, or after a backslash): a `$`, `{` or `}` keeps a mark that says so. */
function markLiteral(character: string): string {
  if (character === '$') return LITERAL_DOLLAR
  if (character === '{') return LITERAL_LEFT_BRACE
  if (character === '}') return LITERAL_RIGHT_BRACE
  return character
}

/** What takes the place of a `$( )` or backtick list in the word around it. */
const SUBSTITUTION_PLACEHOLDER = '$(…)'

/**
 * Splits a command line into its simple commands, with the quotes removed from their words and their redirections apart.
 *
 * Why it exists: whether `TODOS.md` is written depends on how the line is built. In
 * `git commit -m "mention > TODOS.md"` the `>` is text, in `echo x >TODOS.md` it is a redirection, and a heredoc
 * body is data for `cat` but code for `python3 -`. Called by {@link findShellWrite}.
 *
 * The reader follows quotes, escapes, comments, separators (`;`, `&&`, `|`, newlines), subshells, arithmetic
 * commands (`(( … ))`, which it skips whole), conditional expressions (`[[ a > b ]]`, whose `>` compares), `$( )` and backtick lists (their commands are returned too, even
 * inside double quotes and inside the body of a heredoc whose delimiter is not quoted), heredocs (also inside
 * `$( )`) and here-strings. It never throws and reads each character once: a quote or heredoc that is not
 * closed runs to the end of the text. A `$` that is text (in single quotes, or after a backslash) comes back as
 * {@link LITERAL_DOLLAR}, so that it is not read as the start of a variable.
 *
 * @param source - The command line, as the tool call spelled it.
 * @param dialect - The shell it is written for: `posix` (Bash, zsh, sh) or `powershell`.
 * @param nesting - How deep this text sits inside the substitutions of a heredoc body; the caller leaves it out.
 * @param scopeCounter - The next scope id to hand out, shared by the texts of one command line; the caller leaves it out.
 * @returns The simple commands in the order they end, those inside a `$( )` before the command that holds them, each
 *   with the scope it runs in.
 * @example
 * parseCommands('cat >> "TODOS.md" <<EOF\nx\nEOF', 'posix')
 * // => [{ words: ['cat'], redirects: [{ operator: '>>', target: 'TODOS.md', body: undefined }, { operator: '<<', target: 'EOF', body: 'x' }], scopeDepth: 0, scopeId: 0 }]
 * parseCommands("git commit -m 'a > TODOS.md'", 'posix')
 * // => [{ words: ['git', 'commit', '-m', 'a > TODOS.md'], redirects: [], scopeDepth: 0, scopeId: 0 }]
 */
export function parseCommands(
  source: string,
  dialect: ShellDialect,
  nesting = 0,
  scopeCounter: { next: number } = { next: 1 },
): SimpleCommand[] {
  const isPosix = dialect === 'posix'
  // Where the last line break is, so that a here-string opener on the last line is not searched for more lines
  const lastLineBreakIndex = source.lastIndexOf('\n')
  const escapeCharacter = isPosix ? '\\' : '`'
  const wordEndCharacters = WORD_END_CHARACTERS[dialect]
  const redirectOperator = REDIRECT_OPERATOR[dialect]
  const commandSeparator = COMMAND_SEPARATOR[dialect]
  const commands: SimpleCommand[] = []
  let position = 0
  // The scope of the list being read: a substitution inside it runs one level deeper
  let activeScope: Scope = { depth: 0, id: 0 }

  /** Matches a sticky pattern at the current position. */
  function matchAt(pattern: RegExp): RegExpExecArray | null {
    pattern.lastIndex = position
    return pattern.exec(source)
  }

  /** The index of the line break that ends the line holding `from`, or the end of the text. */
  function endOfLine(from: number): number {
    const lineBreakIndex = source.indexOf('\n', from)
    return lineBreakIndex === -1 ? source.length : lineBreakIndex
  }

  /** The index just after the `))` that closes the arithmetic command that starts at `from`, or the end of the text. */
  function endOfArithmeticCommand(from: number): number {
    let openParentheses = 0
    let index = from
    while (index < source.length) {
      const character = source.charAt(index)
      if (character === '(') openParentheses += 1
      if (character === ')') openParentheses -= 1
      index += 1
      if (openParentheses === 0) return index
    }
    return source.length
  }

  /** Skips blanks, and a line break that the escape character joins to the next line. */
  function skipBlanks(): void {
    while (position < source.length) {
      const character = source.charAt(position)
      if (' \t\r'.includes(character)) {
        position += 1
      } else if (character === escapeCharacter && source.charAt(position + 1) === '\n') {
        position += 2
      } else {
        break
      }
    }
  }

  /** Reads the bodies of the heredocs a line opened: each runs up to a line that is its delimiter by itself. */
  function readHeredocBodies(pendingHeredocs: PendingHeredoc[]): void {
    for (const { redirect, isStrippingTabs, isExpanding } of pendingHeredocs.splice(0)) {
      const bodyLines: string[] = []
      // The delimiter was read with its literal characters marked; the closing line spells them as text
      const closingLine = restoreLiterals(redirect.target)

      while (position < source.length) {
        const lineEnd = endOfLine(position)
        const line = source.slice(position, lineEnd)
        position = Math.min(lineEnd + 1, source.length)

        const delimiterCandidate = (isStrippingTabs ? line.replace(/^\t+/, '') : line).replace(/\r$/, '')
        if (delimiterCandidate === closingLine) break
        bodyLines.push(line)
      }

      redirect.body = bodyLines.join('\n')

      // The shell runs what `$( )` and backticks hold in a body that its delimiter leaves open to expansion
      if (isExpanding && nesting < MAX_SUBSTITUTION_DEPTH) {
        for (const substitution of substitutionTextsOf(redirect.body)) {
          const substitutionScopeId = scopeCounter.next
          scopeCounter.next += 1
          // One command at a time: spreading a long list into one call can exceed the engine's argument limit
          for (const command of parseCommands(substitution, dialect, nesting + 1, scopeCounter)) {
            commands.push({
              ...command,
              scopeDepth: command.scopeDepth + activeScope.depth + 1,
              scopeId: command.scopeId === 0 ? substitutionScopeId : command.scopeId,
            })
          }
        }
      }
    }
  }

  /** Reads a `$( )` or backtick list into `commands` and returns what the word around it keeps in its place. */
  function readSubstitution(closer: ')' | '`', depth: number): string {
    // Text nested deeper than the limit stays part of the command around it, which is read all the same
    if (depth < MAX_SUBSTITUTION_DEPTH) {
      const scopeId = scopeCounter.next
      scopeCounter.next += 1
      readList(closer, depth + 1, { depth: activeScope.depth + 1, id: scopeId })
    }
    return SUBSTITUTION_PLACEHOLDER
  }

  /** Reads a single-quoted text; the position is at the opening quote. PowerShell writes a quote inside it by doubling it. */
  function readSingleQuoted(): string {
    let text = ''
    position += 1

    while (position < source.length) {
      const character = source.charAt(position)
      if (character === "'") {
        if (!isPosix && source.charAt(position + 1) === "'") {
          text += "'"
          position += 2
          continue
        }
        position += 1
        return text
      }
      text += markLiteral(character)
      position += 1
    }

    return text
  }

  /** Reads a double-quoted text up to its closing quote; the position is after the opening one. */
  function readDoubleQuoted(depth: number): string {
    let text = ''
    // The braces of a `${NAME}` that are open: those are the shell's, every other brace in quotes is text
    let openExpansionBraces = 0

    while (position < source.length) {
      const character = source.charAt(position)

      if (character === '"') {
        // PowerShell writes a quote inside double quotes by doubling it
        if (!isPosix && source.charAt(position + 1) === '"') {
          text += '"'
          position += 2
          continue
        }
        position += 1
        return text
      }

      if (character === escapeCharacter) {
        const escaped = source.charAt(position + 1)
        if (!isPosix) {
          // The backtick makes any character text
          text += markLiteral(escaped)
          position += 2
        } else if (escaped === '\n') {
          // A backslash before a line break joins the lines
          position += 2
        } else if (escaped !== '' && POSIX_DOUBLE_QUOTE_ESCAPES.includes(escaped)) {
          text += markLiteral(escaped)
          position += 2
        } else {
          // A backslash that escapes nothing is text
          text += character
          position += 1
        }
        continue
      }

      if (character === '$' && source.charAt(position + 1) === '(') {
        position += 2
        text += readSubstitution(')', depth)
        continue
      }
      if (isPosix && character === '`') {
        position += 1
        text += readSubstitution('`', depth)
        continue
      }

      if (character === '{' && text.endsWith('$')) {
        openExpansionBraces += 1
        text += character
      } else if (character === '}' && openExpansionBraces > 0) {
        openExpansionBraces -= 1
        text += character
      } else {
        text += character === '{' || character === '}' ? markLiteral(character) : character
      }
      position += 1
    }

    return text
  }

  /** Reads an ANSI-C quoted text (`$'…'`) up to its closing quote; the position is after `$'`. */
  function readAnsiCQuoted(): string {
    let text = ''

    while (position < source.length) {
      const character = source.charAt(position)
      if (character === "'") {
        position += 1
        return text
      }
      if (character === '\\') {
        text += markLiteral(source.charAt(position + 1))
        position += 2
        continue
      }
      text += markLiteral(character)
      position += 1
    }

    return text
  }

  /** Reads a PowerShell here-string (`@'` or `@"` at the end of a line, up to a line that starts with the closing `'@` or `"@`). */
  function readHereString(): string | undefined {
    const quote = source.charAt(position + 1)
    if (position > lastLineBreakIndex) return undefined
    const firstLineBreakIndex = source.indexOf('\n', position)

    const terminatorIndex = source.indexOf(`\n${quote}@`, firstLineBreakIndex)
    const contentEnd = terminatorIndex === -1 ? source.length : terminatorIndex
    const content = source.slice(firstLineBreakIndex + 1, contentEnd)
    position = terminatorIndex === -1 ? source.length : terminatorIndex + `\n${quote}@`.length
    return content
  }

  /** Reads one word, quotes removed, up to the next unquoted blank or operator; `closer` is the one of the list the word is in. */
  function readWord(depth: number, closer: ')' | '`' | undefined): string {
    let word = ''

    while (position < source.length) {
      const character = source.charAt(position)
      if (wordEndCharacters.includes(character)) break
      // The backtick that closes a backtick list ends the word it follows
      if (character === '`' && closer === '`') break

      if (character === "'") {
        word += readSingleQuoted()
        continue
      }
      if (character === '"') {
        position += 1
        word += readDoubleQuoted(depth)
        continue
      }

      // The escape character makes the next one text; before a line break it joins the lines and adds nothing
      if (character === escapeCharacter) {
        const escaped = source.charAt(position + 1)
        position += 2
        if (escaped !== '\n') word += markLiteral(escaped)
        continue
      }

      if (character === '$') {
        const next = source.charAt(position + 1)
        if (next === '(') {
          position += 2
          word += readSubstitution(')', depth)
          continue
        }
        // `$'…'` and `$"…"` are quoted texts of their own in POSIX shells
        if (isPosix && next === "'") {
          position += 2
          word += readAnsiCQuoted()
          continue
        }
        if (isPosix && next === '"') {
          position += 2
          word += readDoubleQuoted(depth)
          continue
        }
      }
      if (isPosix && character === '`') {
        position += 1
        word += readSubstitution('`', depth)
        continue
      }

      // A PowerShell here-string is one word that holds its lines
      if (!isPosix && character === '@' && word === '' && ['"', "'"].includes(source.charAt(position + 1))) {
        const hereString = readHereString()
        if (hereString !== undefined) {
          word += hereString
          continue
        }
      }

      word += character
      position += 1
    }

    return word
  }

  /** Reads commands up to `closer` (consumed), or up to the end of the text when it has none; `baseScope` is the scope the list starts in. */
  function readList(closer: ')' | '`' | undefined, depth: number, baseScope: Scope = { depth: 0, id: 0 }): void {
    let words: string[] = []
    let redirects: Redirect[] = []
    const pendingHeredocs: PendingHeredoc[] = []
    const outerScope = activeScope
    // The `( … )` of this list that are open, by scope id: the commands inside them run in a subshell
    const openSubshellIds: number[] = []
    // Inside `[[ … ]]` a `<` or `>` compares two words
    let isInConditional = false
    // Whether only reserved words (`if`, `while`, `!`) are in front: the next word is where a command starts
    let isCommandPosition = true
    activeScope = baseScope

    function endCommand(): void {
      if (words.length > 0 || redirects.length > 0) {
        commands.push({ words, redirects, scopeDepth: activeScope.depth, scopeId: activeScope.id })
      }
      words = []
      redirects = []
      isInConditional = false
      isCommandPosition = true
    }

    while (position < source.length) {
      const character = source.charAt(position)

      // Blanks between tokens
      if (character === ' ' || character === '\t' || character === '\r') {
        position += 1
        continue
      }

      // An escaped line break between words joins the two lines
      if (character === escapeCharacter && source.charAt(position + 1) === '\n') {
        position += 2
        continue
      }

      // A line break ends the command, and the heredocs it opened have their bodies on the next lines
      if (character === '\n') {
        endCommand()
        position += 1
        readHeredocBodies(pendingHeredocs)
        continue
      }

      // A comment runs to the end of the line
      if (character === '#') {
        position = endOfLine(position)
        continue
      }
      if (!isPosix && source.startsWith('<#', position)) {
        const commentEnd = source.indexOf('#>', position + 2)
        position = commentEnd === -1 ? source.length : commentEnd + 2
        continue
      }

      // The closer of this `$( )` or backtick list ends it
      if (character === closer) {
        position += 1
        endCommand()
        activeScope = outerScope
        return
      }

      // An arithmetic command `(( … ))` is not a list of commands: its `<<` is a shift, never a heredoc
      if (isPosix && character === '(' && source.charAt(position + 1) === '(' && words.length === 0 && redirects.length === 0) {
        position = endOfArithmeticCommand(position)
        continue
      }

      // A PowerShell expression in parentheses, in the place of an argument, stands for its last word
      if (!isPosix && character === '(' && words.length > 0) {
        position += 1
        const commandsBefore = commands.length
        if (depth < MAX_SUBSTITUTION_DEPTH) readList(')', depth + 1, activeScope)
        const lastCommand = commands.length > commandsBefore ? commands[commands.length - 1] : undefined
        // A property of the result (`(Get-Item x).FullName`) is no longer the last word of the group
        const isWholeArgument = position >= source.length || ' \t\r\n;|&)'.includes(source.charAt(position))
        words.push((isWholeArgument ? lastCommand?.words[lastCommand.words.length - 1] : undefined) ?? SUBSTITUTION_PLACEHOLDER)
        continue
      }

      // The parentheses of a subshell, a function or a case pattern split commands like a separator does
      if (character === '(' || character === ')') {
        position += 1
        endCommand()
        // What `(` opens runs in a subshell, up to its `)`; one that closes nothing (a case pattern) is no scope at all
        if (isPosix && character === '(') {
          openSubshellIds.push(scopeCounter.next)
          scopeCounter.next += 1
        }
        if (isPosix && character === ')') openSubshellIds.pop()
        const innermostSubshellId = openSubshellIds[openSubshellIds.length - 1]
        activeScope =
          innermostSubshellId === undefined
            ? baseScope
            : { depth: baseScope.depth + openSubshellIds.length, id: innermostSubshellId }
        continue
      }

      const redirectMatch = matchAt(redirectOperator)
      if (redirectMatch !== null && isInConditional) {
        // `[[ a > b ]]` compares two words: the operator is one of its words
        words.push(redirectMatch[0])
        position += redirectMatch[0].length
        continue
      }
      if (redirectMatch !== null) {
        const fileDescriptor = redirectMatch[1] ?? ''
        const operator = redirectMatch[2] ?? ''
        position += redirectMatch[0].length

        // `<(list)` and `>(list)` are words that run a list
        const isProcessSubstitution =
          isPosix && fileDescriptor === '' && (operator === '<' || operator === '>') && source.charAt(position) === '('
        if (isProcessSubstitution) {
          position += 1
          words.push(readSubstitution(')', depth))
          continue
        }

        skipBlanks()
        const targetStart = position
        const redirect: Redirect = { operator, target: readWord(depth, closer), body: undefined }
        redirects.push(redirect)
        if (operator === '<<' || operator === '<<-') {
          // A quote or a backslash in the delimiter keeps the shell from expanding the body
          const isExpanding = !/['"\\]/.test(source.slice(targetStart, position))
          pendingHeredocs.push({ redirect, isStrippingTabs: operator === '<<-', isExpanding })
        }
        continue
      }

      const separatorMatch = matchAt(commandSeparator)
      if (separatorMatch !== null) {
        endCommand()
        position += separatorMatch[0].length
        continue
      }

      const wordStart = position
      const word = readWord(depth, closer)
      words.push(word)
      // `[[` opens a conditional expression and `]]` closes it
      if (isPosix && word === '[[' && isCommandPosition) isInConditional = true
      if (word === ']]') isInConditional = false
      if (!RESERVED_WORDS.has(word)) isCommandPosition = false
      // A character no branch handles must not stall the reader
      if (position === wordStart) position += 1
    }

    endCommand()
    activeScope = outerScope
  }

  readList(undefined, 0)
  return commands
}
