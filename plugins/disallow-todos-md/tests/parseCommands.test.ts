import { describe, expect, test } from 'claude-code/testing'

import { parseCommands } from '../hooks/utils/parseCommands'

describe('parseCommands in a POSIX shell', () => {
  test('splits a line into commands at ;, &&, ||, | and line breaks', () => {
    // Arrange
    const source = 'a; b && c || d | e\nf'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands.map(command => command.words)).toEqual([['a'], ['b'], ['c'], ['d'], ['e'], ['f']])
  })

  test('removes the quotes around words and joins a quoted part to the text beside it', () => {
    // Arrange
    const source = `echo 'a b' "c d" e'f'"g" $'TODOS.md'`

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands.map(command => command.words)).toEqual([['echo', 'a b', 'c d', 'efg', 'TODOS.md']])
  })

  test('keeps an operator inside quotes as text of the word', () => {
    // Arrange
    const source = 'git commit -m "fix > TODOS.md; then | more"'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands).toMatchObject([
      { words: ['git', 'commit', '-m', 'fix > TODOS.md; then | more'], redirects: [] },
    ])
  })

  test('reads an escaped character as text, an escaped operator included', () => {
    // Arrange
    const source = 'echo a\\ b \\> c'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands).toMatchObject([{ words: ['echo', 'a b', '>', 'c'], redirects: [] }])
  })

  test('takes the redirections out of the words, with a file descriptor or without one', () => {
    // Arrange
    const source = 'echo hi 2>>err.log >out.txt'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands).toMatchObject([
      {
        words: ['echo', 'hi'],
        redirects: [
          { operator: '>>', target: 'err.log', body: undefined },
          { operator: '>', target: 'out.txt', body: undefined },
        ],
      },
    ])
  })

  test('reads the operators &>, &>>, >|, >& and <> as redirections', () => {
    // Arrange
    const source = 'a &>one; b &>>two; c >|three; d 2>&1; e 3<>four'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands.map(command => command.redirects.map(redirect => [redirect.operator, redirect.target]))).toEqual([
      [['&>', 'one']],
      [['&>>', 'two']],
      [['>|', 'three']],
      [['>&', '1']],
      [['<>', 'four']],
    ])
  })

  test('does not read a number in the middle of a word as a file descriptor', () => {
    // Arrange
    const source = 'echo a2>out'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands).toMatchObject([
      { words: ['echo', 'a2'], redirects: [{ operator: '>', target: 'out', body: undefined }] },
    ])
  })

  test('reads a heredoc body up to the line that is its delimiter', () => {
    // Arrange
    const source = 'cat <<EOF\nline 1\nline 2\nEOF\necho done'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands).toMatchObject([
      { words: ['cat'], redirects: [{ operator: '<<', target: 'EOF', body: 'line 1\nline 2' }] },
      { words: ['echo', 'done'], redirects: [] },
    ])
  })

  test('reads a heredoc whose delimiter is quoted, and one that ignores tabs before its delimiter', () => {
    // Arrange
    const sources = ["cat <<'EOF'\nbody\nEOF", 'cat <<-EOF\n\tindented\n\tEOF']

    // Act
    const bodies = sources.map(source => parseCommands(source, 'posix')[0]?.redirects[0]?.body)

    // Assert
    expect(bodies).toEqual(['body', '\tindented'])
  })

  test('reads two heredocs opened on one line, in order', () => {
    // Arrange
    const source = 'cat <<A <<B\nfirst\nA\nsecond\nB'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands[0]?.redirects.map(redirect => redirect.body)).toEqual(['first', 'second'])
  })

  test('keeps the text after a heredoc operator on its line as part of that command', () => {
    // Arrange
    const source = 'cat <<EOF >> TODOS.md\nbody\nEOF'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands).toMatchObject([
      {
        words: ['cat'],
        redirects: [
          { operator: '<<', target: 'EOF', body: 'body' },
          { operator: '>>', target: 'TODOS.md', body: undefined },
        ],
      },
    ])
  })

  test('reads a here-string as the text of its redirection', () => {
    // Arrange
    const source = 'cat <<< "hello world"'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands).toMatchObject([
      { words: ['cat'], redirects: [{ operator: '<<<', target: 'hello world', body: undefined }] },
    ])
  })

  test('returns the commands inside $( ) before the command that holds them, in double quotes or not', () => {
    // Arrange
    const source = 'echo "$(date) now" $(whoami) x'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands.map(command => command.words)).toEqual([['date'], ['whoami'], ['echo', '$(…) now', '$(…)', 'x']])
  })

  test('reads a heredoc inside $( ) inside double quotes, as a commit message is written', () => {
    // Arrange
    const source = 'git commit -m "$(cat <<\'EOF\'\nSubject\n\nBody > TODOS.md\nEOF\n)"'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands).toMatchObject([
      { words: ['cat'], redirects: [{ operator: '<<', target: 'EOF', body: 'Subject\n\nBody > TODOS.md' }] },
      { words: ['git', 'commit', '-m', '$(…)'], redirects: [] },
    ])
  })

  test('reads backtick lists and process substitutions like $( )', () => {
    // Arrange
    const sources = ['echo `date` x', 'diff <(sort a) <(sort b)']

    // Act
    const words = sources.map(source => parseCommands(source, 'posix').map(command => command.words))

    // Assert
    expect(words).toEqual([
      [['date'], ['echo', '$(…)', 'x']],
      [['sort', 'a'], ['sort', 'b'], ['diff', '$(…)', '$(…)']],
    ])
  })

  test('ends a word at the backtick that closes its backtick list', () => {
    // Arrange
    const source = 'echo `echo x > TODOS.md`'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands[0]).toMatchObject({
      words: ['echo', 'x'],
      redirects: [{ operator: '>', target: 'TODOS.md', body: undefined }],
    })
  })

  test('reads the commands of a subshell one by one', () => {
    // Arrange
    const source = '(a; b) && c'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands.map(command => command.words)).toEqual([['a'], ['b'], ['c']])
  })

  test('skips a comment to the end of its line', () => {
    // Arrange
    const source = 'echo a # b > c\necho d'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands).toMatchObject([
      { words: ['echo', 'a'], redirects: [] },
      { words: ['echo', 'd'], redirects: [] },
    ])
  })

  test('does not read a # in the middle of a word as a comment', () => {
    // Arrange
    const source = 'echo a#b ${#path}'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands).toMatchObject([{ words: ['echo', 'a#b', '${#path}'], redirects: [] }])
  })

  test('joins two lines at a backslash line break between words', () => {
    // Arrange
    const source = 'echo a \\\n  b'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands).toMatchObject([{ words: ['echo', 'a', 'b'], redirects: [] }])
  })

  test('joins the two halves of a word that a backslash line break splits', () => {
    // Arrange
    const source = 'echo x > TODO\\\nS.md'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands).toMatchObject([
      { words: ['echo', 'x'], redirects: [{ operator: '>', target: 'TODOS.md', body: undefined }] },
    ])
  })

  test('runs a quote, a heredoc or a substitution that is never closed to the end of the text without failing', () => {
    // Arrange
    const sources = ["echo 'abc > TODOS.md", 'echo "abc > TODOS.md', 'cat <<EOF\nbody', 'echo $(date']

    // Act
    const commands = sources.map(source => parseCommands(source, 'posix'))

    // Assert
    expect(commands).toMatchObject([
      [{ words: ['echo', 'abc > TODOS.md'], redirects: [] }],
      [{ words: ['echo', 'abc > TODOS.md'], redirects: [] }],
      [{ words: ['cat'], redirects: [{ operator: '<<', target: 'EOF', body: 'body' }] }],
      [
        { words: ['date'], redirects: [] },
        { words: ['echo', '$(…)'], redirects: [] },
      ],
    ])
  })

  test('reads text nested deeper than the limit as part of the command around it, without failing', () => {
    // Arrange
    const source = `${'$('.repeat(200)}echo x > TODOS.md${')'.repeat(200)}`

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands.some(command => command.redirects.some(redirect => redirect.target === 'TODOS.md'))).toBe(true)
  })

  test('returns nothing for an empty or blank command line', () => {
    // Arrange
    const sources = ['', '   ', '\n\n\t']

    // Act
    const commands = sources.map(source => parseCommands(source, 'posix'))

    // Assert
    expect(commands).toMatchObject([[], [], []])
  })
})

describe('parseCommands in PowerShell', () => {
  test('reads a backslash as part of a path', () => {
    // Arrange
    const source = 'Set-Content C:\\repo\\TODOS.md x'

    // Act
    const commands = parseCommands(source, 'powershell')

    // Assert
    expect(commands).toMatchObject([{ words: ['Set-Content', 'C:\\repo\\TODOS.md', 'x'], redirects: [] }])
  })

  test('reads the backtick as the escape character', () => {
    // Arrange
    const source = 'Write-Output a` b'

    // Act
    const commands = parseCommands(source, 'powershell')

    // Assert
    expect(commands).toMatchObject([{ words: ['Write-Output', 'a b'], redirects: [] }])
  })

  test('reads a doubled quote inside a quoted text as one quote', () => {
    // Arrange
    const source = `Write-Output 'it''s' "say ""hi"""`

    // Act
    const commands = parseCommands(source, 'powershell')

    // Assert
    expect(commands).toMatchObject([{ words: ['Write-Output', "it's", 'say "hi"'], redirects: [] }])
  })

  test('reads a here-string as one word that holds its lines', () => {
    // Arrange
    const source = "Set-Content x @'\nline 1\nline 2\n'@"

    // Act
    const commands = parseCommands(source, 'powershell')

    // Assert
    expect(commands).toMatchObject([{ words: ['Set-Content', 'x', 'line 1\nline 2'], redirects: [] }])
  })

  test('reads the commands inside the braces of a script block one by one', () => {
    // Arrange
    const source = 'Get-Content a | ForEach-Object { Add-Content b $_ }'

    // Act
    const commands = parseCommands(source, 'powershell')

    // Assert
    expect(commands.map(command => command.words)).toEqual([['Get-Content', 'a'], ['ForEach-Object'], ['Add-Content', 'b', '$_']])
  })

  test('reads the redirections > >> *> and 2> with their targets', () => {
    // Arrange
    const source = 'Write-Output x > a.txt; Write-Output x *> b.txt; Write-Output x 2>> c.txt'

    // Act
    const commands = parseCommands(source, 'powershell')

    // Assert
    expect(commands.map(command => command.redirects.map(redirect => [redirect.operator, redirect.target]))).toEqual([
      [['>', 'a.txt']],
      [['>', 'b.txt']],
      [['>>', 'c.txt']],
    ])
  })

  test('skips a block comment and a line comment', () => {
    // Arrange
    const source = 'Get-Content a <# b > c #> d # e > f\nGet-Content g'

    // Act
    const commands = parseCommands(source, 'powershell')

    // Assert
    expect(commands).toMatchObject([
      { words: ['Get-Content', 'a', 'd'], redirects: [] },
      { words: ['Get-Content', 'g'], redirects: [] },
    ])
  })
})

describe('parseCommands scopes, conditionals and clobber operators', () => {
  test('tells the commands of two sibling subshells apart, and the commands of the line from both', () => {
    // Arrange
    const source = 'a; (b; c); (d); e'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands.map(command => [command.words[0], command.scopeDepth])).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 1],
      ['d', 1],
      ['e', 0],
    ])
    expect(commands[1]?.scopeId).toBe(commands[2]?.scopeId)
    expect(commands[1]?.scopeId).not.toBe(commands[3]?.scopeId)
    expect(commands[0]?.scopeId).toBe(0)
  })

  test('puts the commands of a substitution one scope deeper than the command that holds it', () => {
    // Arrange
    const source = 'echo $(a; b) `c`'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands.map(command => [command.words[0], command.scopeDepth])).toEqual([
      ['a', 1],
      ['b', 1],
      ['c', 1],
      ['echo', 0],
    ])
    expect(commands[0]?.scopeId).not.toBe(commands[2]?.scopeId)
  })

  test('reads a > inside [[ ]] as a word and the command after it as a command of its own', () => {
    // Arrange
    const source = '[[ "$a" > TODO.md ]] && echo x > out.md'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands.map(command => command.words)).toEqual([['[[', '$a', '>', 'TODO.md', ']]'], ['echo', 'x']])
    expect(commands.map(command => command.redirects.map(redirect => redirect.target))).toEqual([[], ['out.md']])
  })

  test('reads >!, >>! and >&! as redirections that write their target', () => {
    // Arrange
    const source = 'echo a >! one.md; echo b >>! two.md; echo c >&! three.md'

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands.map(command => command.redirects.map(redirect => [redirect.operator, redirect.target]))).toEqual([
      [['>!', 'one.md']],
      [['>>!', 'two.md']],
      [['>&!', 'three.md']],
    ])
  })
})
