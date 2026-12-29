import { describe, expect, test } from 'claude-code/testing'

import { findShellWrite } from '../hooks/utils/findShellWrite'
import { measureGrowth } from './measureGrowth'

describe('variables that a command line assigned', () => {
  test('refuses a write through a variable that eval, bash -c and su -c read from the shell around them', () => {
    // Arrange
    const commands = [
      "FILE=TODOS.md; eval 'echo x >> $FILE'",
      `export FILE=TODOS.md; bash -c 'echo x >> "$FILE"'`,
      "OUT=docs/todo.md; sh -c 'tee -a $OUT'",
      `bash -c 'echo x > "$1"' _ TODOS.md`,
      `bash -c 'tee "$0"' TODO.md`,
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'docs/todo.md', 'TODOS.md', 'TODO.md'])
  })

  test('lets a nested shell write another file when a positional word names it', () => {
    // Arrange
    const command = `bash -c 'echo x > "$1"' _ notes.md`

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBeUndefined()
  })

  test('forgets what a subshell or a command substitution assigned when it ends', () => {
    // Arrange
    const commands = [
      'OUT=TODO.md; (OUT=report.md); echo x > "$OUT"',
      'OUT=TODO.md; echo $(OUT=report.md); echo x > "$OUT"',
      'OUT=TODO.md; ( echo hi ); echo x > "$OUT"',
      'OUT=TODO.md; (OUT=report.md); (echo x > "$OUT")',
    ]
    const insideCommands = ['OUT=TODO.md; (OUT=report.md; echo x > "$OUT")', 'OUT=TODOS.md; (OUT=report.md); OUT=a.md; echo x > "$OUT"']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))
    const writtenInside = insideCommands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODO.md', 'TODO.md', 'TODO.md', 'TODO.md'])
    expect(writtenInside).toEqual([undefined, undefined])
  })

  test('follows a loop variable and a default written in the word', () => {
    // Arrange
    const commands = [
      'for f in a.md TODOS.md; do echo x >> "$f"; done',
      'echo x >> "${OUT:-TODOS.md}"',
      'echo x >> ${OUT:=docs/todo.md}',
      'OUT=notes.md; echo x >> "${OUT:-TODOS.md}"',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'docs/todo.md', undefined])
  })

  test('refuses a PowerShell command whose result is kept in a variable', () => {
    // Arrange
    const commands = [
      '$response = Invoke-WebRequest https://example.test/a -OutFile TODO.md',
      '$null = New-Item TODOS.md',
      '$r=Invoke-WebRequest https://example.test/a -OutFile docs/todo.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual(['TODO.md', 'TODOS.md', 'docs/todo.md'])
  })

  test('lets a PowerShell command that only reads the file and keeps it in a variable run', () => {
    // Arrange
    const commands = ['$text = Get-Content TODOS.md', '$items = Get-Content docs/todo.md | Select-String open']

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'powershell') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})

describe('what a command line may add by replacing variables', () => {
  test('replaces no more variables once the copies of one long value have added a million characters', { timeoutMs: 120_000 }, () => {
    // Arrange: each copy adds 4,000 characters, so 240 copies stay under a million and 260 do not
    const commandOf = (copyCount: number) =>
      `A=${'x'.repeat(4_000)}\nFILE=TODOS.md\necho ${'$A '.repeat(copyCount)}\necho y >> "$FILE"`

    // Act
    const writtenUnderTheLimit = findShellWrite(commandOf(240), 'posix')
    const writtenPastTheLimit = findShellWrite(commandOf(260), 'posix')

    // Assert
    expect(writtenUnderTheLimit).toBe('TODOS.md')
    expect(writtenPastTheLimit).toBeUndefined()
  })

  test('reads sixteen thousand plain variables in time proportional to their count, and still knows the one after them that holds TODOS.md', { timeoutMs: 120_000 }, () => {
    // Arrange
    const commandOf = (count: number) => {
      const assignments = Array.from({ length: count }, (_, index) => `V${index}=x`).join('\n')
      return `${assignments}\nFILE=TODOS.md\necho y >> "$FILE"`
    }

    // Act
    const { result: written, growth } = measureGrowth(command => findShellWrite(command, 'posix'), commandOf, 16_000)

    // Assert
    expect(written).toBe('TODOS.md')
    expect(growth).toBeLessThan(3)
  })
})

describe('words the shell spells out before the program sees them', () => {
  test('refuses a program given a word with braces that spells TODOS.md', () => {
    // Arrange
    const commands = [
      'touch {TODOS,x}.md',
      'tee -a docs/{todo,other}.md',
      "sed -i 's/a/b/' {notes,TODO}.md",
      'cp a.md b.md {TODOS,y}.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/todo.md', 'TODO.md', 'TODOS.md'])
  })

  test('lets a word with braces through when none of its spellings is a protected name', () => {
    // Arrange
    const commands = ['touch {notes,other}.md', 'touch file-{1..3}.md', "echo '{TODOS,x}.md'", 'touch {a,b}{1,2}.txt']

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})

describe('shell syntax that changes what a > or a delimiter means', () => {
  test('refuses the redirections zsh and csh write with a bang', () => {
    // Arrange
    const commands = ['echo x >! TODOS.md', 'echo x >>! docs/todo.md', 'echo x >&! TODO.md']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/todo.md', 'TODO.md'])
  })

  test('lets a comparison inside [[ ]] run, and reads the command after it', () => {
    // Arrange
    const comparison = '[[ "$candidate" > TODO.md ]] && echo later'
    const comparisonThenWrite = '[[ a > b ]]; echo x > TODOS.md'

    // Act
    const writtenByComparison = findShellWrite(comparison, 'posix')
    const writtenAfter = findShellWrite(comparisonThenWrite, 'posix')

    // Assert
    expect(writtenByComparison).toBeUndefined()
    expect(writtenAfter).toBe('TODOS.md')
  })

  test('reads the commands after a heredoc whose quoted delimiter holds a dollar', () => {
    // Arrange
    const command = "cat <<'E$F'\nbody\nE$F\necho x >> TODOS.md"

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('reads three hundred thousand substitutions in a heredoc and four hundred thousand words in env -S without failing', { timeoutMs: 120_000 }, () => {
    // Arrange
    const heredoc = `cat <<EOF\n${'$(a) '.repeat(300_000)}\nEOF\necho x >> TODOS.md`
    const envStrings = `env -S '${'a '.repeat(400_000)}'; echo x >> TODOS.md`

    // Act
    const writtenAfterHeredoc = findShellWrite(heredoc, 'posix')
    const writtenAfterEnvStrings = findShellWrite(envStrings, 'posix')

    // Assert
    expect(writtenAfterHeredoc).toBe('TODOS.md')
    expect(writtenAfterEnvStrings).toBe('TODOS.md')
  })

  test('reads the substitutions in a heredoc and the words in env -S in time proportional to their count', { timeoutMs: 120_000 }, () => {
    // Arrange
    const heredocOf = (count: number) => `cat <<EOF\n${'$(a) '.repeat(count)}\nEOF\necho x >> TODOS.md`
    const envStringsOf = (count: number) => `env -S '${'a '.repeat(count)}'; echo x >> TODOS.md`

    // Act
    const heredoc = measureGrowth(command => findShellWrite(command, 'posix'), heredocOf, 40_000)
    const envStrings = measureGrowth(command => findShellWrite(command, 'posix'), envStringsOf, 80_000)

    // Assert
    expect(heredoc.growth).toBeLessThan(3)
    expect(envStrings.growth).toBeLessThan(3)
  })
})

describe('Windows shells and cmd', () => {
  test('refuses what iex and cmd /c run, and the abbreviations of PowerShell parameters', () => {
    // Arrange
    const commands = [
      "iex 'Set-Content TODOS.md x'",
      'Invoke-Expression "Add-Content docs/todo.md y"',
      'cmd /c "echo x > TODOS.md"',
      'cmd.exe /C copy a.md TODO.md',
      'iwr https://example.test/a -o TODOS.md',
      'Set-Content -Pa TODOS.md x',
      'Set-Content -Lit docs/todo.md x',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/todo.md', 'TODOS.md', 'TODO.md', 'TODOS.md', 'TODOS.md', 'docs/todo.md'])
  })

  test('reads a PowerShell list of paths written with blanks after its commas, and a text after a bound path', () => {
    // Arrange
    const refusedCommands = [
      'Set-Content notes.md, TODO.md -Value done',
      'Add-Content -Path notes.md,TODO.md -Value done',
      'Add-Content -Path notes.md, TODOS.md -Value done',
    ]
    const allowedCommands = [
      'Set-Content -Path notes.txt TODO.md',
      'Set-Content -Path out.md (Get-Content TODOS.md)',
      "Add-Content -Path:out.md 'TODOS.md'",
    ]

    // Act
    const written = refusedCommands.map(command => findShellWrite(command, 'powershell'))
    const refusedAllowed = allowedCommands.filter(command => findShellWrite(command, 'powershell') !== undefined)

    // Assert
    expect(written).toEqual(['TODO.md', 'TODO.md', 'TODOS.md'])
    expect(refusedAllowed).toEqual([])
  })

  test('reads the .NET write of a PowerShell command in any letter case', () => {
    // Arrange
    const commands = [
      "[System.IO.File]::writealltext('TODO.md', 'x')",
      "[io.file]::WRITEALLTEXT('docs/todos.md', 'x')",
      "[IO.File]::appendalltext('TODOS.md', 'x')",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual(['TODO.md', 'docs/todos.md', 'TODOS.md'])
  })
})

describe('a PowerShell list of paths that is very long', () => {
  test('reads a list of sixteen thousand paths written with blanks after the commas in time proportional to its length, and finds TODO.md at its end', { timeoutMs: 120_000 }, () => {
    // Arrange
    const commandOf = (count: number) => `Set-Content ${'a.md, '.repeat(count)}TODO.md -Value x`

    // Act
    const { result: written, growth } = measureGrowth(command => findShellWrite(command, 'powershell'), commandOf, 16_000)

    // Assert
    expect(written).toBe('TODO.md')
    expect(growth).toBeLessThan(3)
  })
})
