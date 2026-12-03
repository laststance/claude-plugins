import { describe, expect, test } from 'claude-code/testing'

import { findShellWrite } from '../hooks/utils/findShellWrite'
import { parseCommands } from '../hooks/utils/parseCommands'

// One command for each spelling that the rule tables list, so that a name dropped from a table fails a test.

describe('spellings of a shell and of its quoting', () => {
  test('refuses a write inside a command line that has quotes escaped inside double quotes', () => {
    // Arrange
    const commands = [
      'bash -c "echo \\"x\\" >> TODOS.md"',
      'sh -c "echo \\$HOME >> TODOS.md"',
      'bash -c "printf \\`date\\` >> TODO.md"',
      "bash -c $'echo x >> TODOS.md'",
      'bash -c $"echo x >> TODOS.md"',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODO.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a redirection that names both outputs with >&', () => {
    // Arrange
    const command = 'echo x >& TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('refuses a write inside a process substitution that takes input', () => {
    // Arrange
    const command = 'tee >(cat > TODOS.md) < notes.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('refuses a write by a program that is given with its directory and its .exe suffix', () => {
    // Arrange
    const commands = ['tee.exe TODOS.md', "'C:\\Git\\usr\\bin\\TEE.EXE' TODOS.md", '/usr/bin/touch TODOS.md', 'bash.exe -c "touch TODOS.md"']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('reads PowerShell variables in any letter case', () => {
    // Arrange
    const commands = ["$File = 'TODOS.md'; Add-Content $file 'x'", "$file = 'TODOS.md'; Add-Content $FILE 'x'"]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md'])
  })
})

describe('programs that the rule tables list', () => {
  test('refuses a write behind each wrapper the tables list', () => {
    // Arrange
    const commands = [
      'doas tee TODOS.md',
      'builtin exec touch TODOS.md',
      'exec touch TODOS.md',
      'ionice -c 2 touch TODOS.md',
      'stdbuf -o0 tee TODOS.md',
      'setsid touch TODOS.md',
      'nice -n 5 touch TODOS.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a script that each interpreter the tables list writes', () => {
    // Arrange
    const commands = [
      `lua -e "io.open('TODOS.md', 'a')"`,
      `luajit -e "io.open('TODOS.md', 'w')"`,
      `osascript -e 'do shell script "echo x >> TODOS.md"'`,
      `tsx -e "fs.writeFileSync('TODOS.md', 'x')"`,
      `ts-node -e "fs.appendFileSync('TODOS.md', 'x')"`,
      `pypy3 -c "open('TODOS.md', 'w')"`,
      `python3.12 -c "open('TODOS.md', 'w')"`,
      `nodejs -e "fs.writeFileSync('TODOS.md', 'x')"`,
      `mawk 'BEGIN { print "x" >> "TODOS.md" }'`,
    ]

    // Act
    const passedCommands = commands.filter(command => findShellWrite(command, 'posix') === undefined)

    // Assert
    expect(passedCommands).toEqual([])
  })

  test('refuses a write that each shell the tables list runs with -c', () => {
    // Arrange
    const commands = ['ksh -c "touch TODOS.md"', 'dash -c "touch TODOS.md"', 'fish -c "touch TODOS.md"', 'ash -c "touch TODOS.md"', 'csh -c "touch TODOS.md"', 'tcsh -c "touch TODOS.md"']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('skips the time stamp of touch -t and -d and the reference of truncate -r when it looks for the file', () => {
    // Arrange
    const commands = ['touch -t 2001010000.30 notes.md', 'touch -d yesterday notes.md', 'truncate -r TODOS.md notes.md', 'touch --date=yesterday notes.md']

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('refuses the PowerShell cmdlets and aliases that the tables list', () => {
    // Arrange
    const commands = [
      'ren notes.md TODOS.md',
      'copy notes.md TODOS.md',
      'move notes.md TODOS.md',
      'cpi notes.md TODOS.md',
      'mi notes.md TODOS.md',
      'rni notes.md TODOS.md',
      'clc TODOS.md',
      "Get-Process | Export-Csv TODOS.md",
      "Get-Process | Export-Clixml -Path TODOS.md",
      'irm https://example.test/a -OutFile TODOS.md',
      'Invoke-RestMethod https://example.test/a -OutFile TODOS.md',
      "sc TODOS.md 'x'",
    ]

    // Act
    const passedCommands = commands.filter(command => findShellWrite(command, 'powershell') !== 'TODOS.md')

    // Assert
    expect(passedCommands).toEqual([])
  })
})

describe('parseCommands depth guard', () => {
  test('reads twenty thousand nested substitutions without overflowing the stack', () => {
    // Arrange
    const source = `${'$('.repeat(20_000)}echo x`

    // Act
    const commands = parseCommands(source, 'posix')

    // Assert
    expect(commands.length).toBeGreaterThan(0)
  })
})
