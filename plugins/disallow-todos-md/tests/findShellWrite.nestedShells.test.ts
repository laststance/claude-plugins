import { describe, expect, test } from 'claude-code/testing'

import { findShellWrite } from '../hooks/utils/findShellWrite'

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
  test('reads a command that copies one long value into a hundred thousand words without growing without limit', () => {
    // Arrange
    const longValue = 'x'.repeat(9000)
    const copies = Array.from({ length: 100_000 }, (_, index) => `$A${index % 10}`).join(' ')
    const command = `A0=${longValue}\necho ${copies}\necho y >> TODOS.md`

    // Act
    // gstack-timing-ok: the budget keeps this near a tenth of a second; the bound below is the contract
    const startedAt = performance.now()
    const written = findShellWrite(command, 'posix')
    const elapsedMs = performance.now() - startedAt

    // Assert
    expect(written).toBe('TODOS.md')
    expect(elapsedMs).toBeLessThan(3000)
  })

  test('reads a command that assigns a hundred thousand plain variables before the one that holds TODOS.md', () => {
    // Arrange
    const assignments = Array.from({ length: 100_000 }, (_, index) => `V${index}=x`).join('\n')
    const command = `${assignments}\nFILE=TODOS.md\necho y >> "$FILE"`

    // Act
    // gstack-timing-ok: linear in the length of the command; the bound below is the contract
    const startedAt = performance.now()
    const written = findShellWrite(command, 'posix')
    const elapsedMs = performance.now() - startedAt

    // Assert
    expect(written).toBe('TODOS.md')
    expect(elapsedMs).toBeLessThan(3000)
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

  test('reads a command line of a hundred thousand substitutions in a heredoc and in env -S without failing', () => {
    // Arrange
    const heredoc = `cat <<EOF\n${'$(a) '.repeat(300_000)}\nEOF\necho x >> TODOS.md`
    const envStrings = `env -S '${'a '.repeat(400_000)}'; echo x >> TODOS.md`

    // Act
    // gstack-timing-ok: linear in the length of the command; the bounds below are the contract
    const startedAt = performance.now()
    const writtenAfterHeredoc = findShellWrite(heredoc, 'posix')
    const writtenAfterEnvStrings = findShellWrite(envStrings, 'posix')
    const elapsedMs = performance.now() - startedAt

    // Assert
    expect(writtenAfterHeredoc).toBe('TODOS.md')
    expect(writtenAfterEnvStrings).toBe('TODOS.md')
    expect(elapsedMs).toBeLessThan(5000)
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
  test('reads a list of a hundred and fifty thousand paths written with blanks after the commas, and finds TODO.md at its end', () => {
    // Arrange
    const command = `Set-Content ${'a.md, '.repeat(150_000)}TODO.md -Value x`

    // Act
    // gstack-timing-ok: the words of a list are joined once; the bound below is the contract
    const startedAt = performance.now()
    const written = findShellWrite(command, 'powershell')
    const elapsedMs = performance.now() - startedAt

    // Assert
    expect(written).toBe('TODO.md')
    expect(elapsedMs).toBeLessThan(3000)
  })
})
