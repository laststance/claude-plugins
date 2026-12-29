import { describe, expect, test } from 'claude-code/testing'

import { findShellWrite } from '../hooks/utils/findShellWrite'
import { measureGrowth } from './measureGrowth'

// Edge cases that the pre-landing review found in the shell rules, each with the command that showed it.

describe('variables the command line assigned, beyond a leading NAME=value', () => {
  test('refuses a redirection into a variable set by export, declare, local, readonly or typeset', () => {
    // Arrange
    const commands = [
      'export FILE=TODOS.md; echo x >> "$FILE"',
      'export -x FILE=TODOS.md; echo x >> "$FILE"',
      'declare FILE=TODOS.md; echo x >> "$FILE"',
      'local FILE=docs/todo.md; echo x >> "$FILE"',
      'readonly FILE=TODO.md; echo x >> "$FILE"',
      'typeset -g FILE=TODOS.md; echo x >> "$FILE"',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'docs/todo.md', 'TODO.md', 'TODOS.md'])
  })

  test('keeps the value a variable had when a later command only sets it for one program', () => {
    // Arrange
    const command = 'OUT=TODO.md; OUT=preview.md printenv OUT; echo x >> "$OUT"'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODO.md')
  })

  test('does not follow a variable that is set for one program only', () => {
    // Arrange
    const command = 'FILE=TODOS.md printenv FILE; echo x >> "$FILE"'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBeUndefined()
  })

  test('does not expand a variable inside single quotes or after a backslash, where it is the text $OUT', () => {
    // Arrange
    const commands = ["OUT=TODO.md; touch '$OUT'", 'OUT=TODO.md; touch \\$OUT', "OUT=TODO.md; echo x > '$OUT'"]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('expands a variable inside the command line that a shell is given in single quotes', () => {
    // Arrange
    const commands = ["bash -c 'F=TODOS.md; echo x >> \"$F\"'", "php -r '$f = \"TODOS.md\"; file_put_contents($f, \"x\");'"]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md'])
  })

  test('still refuses a write after a chain of assignments that doubles its value thirty times', () => {
    // Arrange
    const doublings = 'A=$A$A;'.repeat(30)
    const command = `A=ab; ${doublings} echo x >> TODOS.md`

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })
})

describe('commands that run another command line', () => {
  test('refuses a write that su, watch, flock and env -S run', () => {
    // Arrange
    const commands = [
      "su -c 'touch TODOS.md' root",
      "watch -n 5 'date >> TODOS.md'",
      'watch -n 5 date >> TODOS.md',
      'flock /tmp/lock touch TODOS.md',
      'flock -w 5 /tmp/lock tee -a TODO.md',
      "env -S 'tee -a TODOS.md'",
      "env -i -S 'FOO=1 touch TODO.md'",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODO.md', 'TODOS.md', 'TODO.md'])
  })

  test('lets su, watch, flock and env -S run when what they run does not write the file', () => {
    // Arrange
    const commands = [
      "su -c 'cat TODOS.md' root",
      "watch -n 5 'grep TODO TODOS.md'",
      'flock /tmp/TODOS.md.lock git status',
      "env -S 'cat TODOS.md'",
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('refuses a redirection into the variable of a for loop that lists TODOS.md', () => {
    // Arrange
    const commands = [
      'for f in a.md TODOS.md; do echo x >> "$f"; done',
      'for f in TODO.md; do echo x > $f; done',
      'for f in a.md b.md; do echo x >> "$f"; done',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODO.md', undefined])
  })
})

describe('a PowerShell path written as an expression in parentheses', () => {
  test('refuses a cmdlet whose path is built by a command in parentheses that ends in TODOS.md', () => {
    // Arrange
    const commands = [
      "Set-Content (Join-Path $PWD 'TODOS.md') 'x'",
      "Add-Content -Path (Join-Path $dir 'todo.md') -Value 'x'",
      "'x' | Out-File -FilePath (Resolve-Path .\\TODO.md)",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'todo.md', '.\\TODO.md'])
  })

  test('lets a cmdlet whose path in parentheses is another file run', () => {
    // Arrange
    const commands = ["Set-Content (Join-Path $PWD 'notes.md') 'x'", "Add-Content (Get-Item TODOS.md).FullName.bak 'x'"]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'powershell') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})

describe('curl and wget that name the file after the URL', () => {
  test('refuses curl -O and wget without -O when the URL ends in TODOS.md', () => {
    // Arrange
    const commands = [
      'curl -O https://example.test/TODOS.md',
      'curl -sSLO https://example.test/docs/todo.md?raw=1',
      'curl --remote-name https://example.test/a/TODO.md',
      'wget https://example.test/TODOS.md',
      'wget -q https://example.test/docs/todo.md#top',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'todo.md', 'TODO.md', 'TODOS.md', 'todo.md'])
  })

  test('lets a download of a URL that ends in TODOS.md go to standard output or to another file', () => {
    // Arrange
    const commands = [
      'curl -sS https://example.test/TODOS.md',
      'curl -sS https://example.test/TODOS.md -o notes.md',
      'wget -qO- https://example.test/TODOS.md',
      'wget -O notes.md https://example.test/TODOS.md',
      'wget --output-document=notes.md https://example.test/TODOS.md',
      'curl -O https://example.test/index.html',
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})

describe('a directory that keeps the file name', () => {
  test('refuses a copy or a move of TODO.md to a plain word without an extension, which may be a directory', () => {
    // Arrange
    const commands = ['cp incoming/TODO.md docs', 'mv TODOS.md archive', 'ln -s ../TODOS.md links']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['incoming/TODO.md', 'TODOS.md', '../TODOS.md'])
  })

  test('lets a copy or a move of another file to a plain word without an extension run', () => {
    // Arrange
    const commands = ['cp notes.md docs', 'mv notes.md archive']

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})

describe('what the shell reads that is easy to lose', () => {
  test('refuses a redirection whose target is on the next line after a backslash', () => {
    // Arrange
    const command = 'echo x > \\\n    TODO.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODO.md')
  })

  test('refuses a command that a heredoc with an unquoted delimiter substitutes', () => {
    // Arrange
    const commands = ['cat <<EOF\n$(touch TODO.md)\nEOF', 'cat <<EOF\nnote: `touch TODOS.md`\nEOF']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODO.md', 'TODOS.md'])
  })

  test('lets a heredoc with a quoted delimiter hold a substitution as plain text', () => {
    // Arrange
    const commands = [
      "cat <<'EOF'\n$(touch TODO.md)\nEOF",
      'cat <<"EOF"\n$(touch TODO.md)\nEOF',
      'cat <<\\EOF\n$(touch TODO.md)\nEOF',
      'cat <<EOF\n\\$(touch TODO.md)\nEOF',
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('refuses a redirection on the line after an arithmetic command that shifts bits', () => {
    // Arrange
    const command = '(( n = 1 << 2 ))\necho y > TODOS.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })
})

describe('an interpreter or a shell that runs a script file', () => {
  test('lets the text on its standard input be data when a script file or inline code gives the program', () => {
    // Arrange
    const commands = [
      "python3 migrate.py <<'EOF'\nopen('TODO.md', 'w')\nEOF",
      "node migrate.js <<'EOF'\nfs.writeFileSync('TODOS.md', 'x')\nEOF",
      "python3 -c 'import sys; print(sys.stdin.read())' <<'EOF'\nopen('TODO.md', 'w')\nEOF",
      'bash build.sh <<EOF\ntouch TODOS.md\nEOF',
      'bash -c \'cat\' <<EOF\ntouch TODOS.md\nEOF',
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('still reads the standard input as the program when there is no script file and no inline code', () => {
    // Arrange
    const commands = [
      "python3 - <<'PY'\nopen('TODOS.md', 'w')\nPY",
      "python3 <<'PY'\nopen('TODOS.md', 'w')\nPY",
      'bash <<EOF\ntouch TODOS.md\nEOF',
      "bash -s <<'EOF'\ntouch TODOS.md\nEOF",
      "bash -s -- arg <<'EOF'\ntouch TODOS.md\nEOF",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('reads inline code that is written right after its flag, with no space', () => {
    // Arrange
    const commands = [
      `perl -e'open F,">TODOS.md"'`,
      `ruby -e'File.write("TODOS.md","x")'`,
      `php -r'file_put_contents("TODOS.md","x")'`,
      `python3 -c"open('TODOS.md','w')"`,
      `node --eval="fs.writeFileSync('TODOS.md','x')"`,
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })
})

describe('an in-place editor that reads a script file', () => {
  test('lets sed -f read TODO.md as its program and edit the other file', () => {
    // Arrange
    const commands = ['sed -i.bak -f TODO.md notes.txt', "sed -i -e 's/a/b/' -f TODOS.md notes.txt", 'awk -i inplace -f TODO.md notes.txt']

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('still refuses sed -f when the edited file is TODO.md', () => {
    // Arrange
    const command = 'sed -i.bak -f script.sed TODO.md'

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODO.md')
  })
})

describe('PowerShell, beyond the usual cmdlet forms', () => {
  test('refuses a list of paths that holds TODO.md, written with commas', () => {
    // Arrange
    const commands = [
      'Add-Content -Path notes.md,TODO.md -Value example',
      "Set-Content notes.md,docs\\TODOS.md 'x'",
      "'x' | Out-File -FilePath:a.md,TODO.md",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'powershell'))

    // Assert
    expect(written).toEqual(['TODO.md', 'docs\\TODOS.md', 'TODO.md'])
  })

  test('skips the value of -ErrorAction and the other common parameters to find the path', () => {
    // Arrange
    const command = "Add-Content -ErrorAction Stop TODOS.md 'x'"

    // Act
    const written = findShellWrite(command, 'powershell')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('lets a quoted text that only talks about a .NET call run', () => {
    // Arrange
    const commands = [
      `Write-Output "Use WriteAllText('TODO.md', text) here"`,
      `Write-Host 'copy("a", "TODOS.md") is how'`,
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'powershell') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})

describe('a command line made to be slow to read', () => {
  test('does not stall on forty thousand spaces after a > inside a script that names the file', { timeoutMs: 120_000 }, () => {
    // Arrange: a pattern that backtracks over the spaces takes the square of their time
    const commandOf = (count: number) => `python3 -c "print('TODOS.md'); x >${' '.repeat(count)}y"`

    // Act
    const { result: written, growth } = measureGrowth(command => findShellWrite(command, 'posix'), commandOf, 40_000)

    // Assert
    expect(written).toBeUndefined()
    expect(growth).toBeLessThan(3)
  })

  test('does not stall on forty thousand spaces between a path call and its method', { timeoutMs: 120_000 }, () => {
    // Arrange: a pattern that backtracks over the spaces takes the square of their time. The `open` at the end is needed:
    // without it the engine drops the script before it tries the pattern of `Path(…).open('a')`
    const commandOf = (count: number) => `python3 -c "Path('TODOS.md')${' '.repeat(count)}.stat(); print(open)"`

    // Act
    const { result: written, growth } = measureGrowth(command => findShellWrite(command, 'posix'), commandOf, 40_000)

    // Assert
    expect(written).toBeUndefined()
    expect(growth).toBeLessThan(3)
  })

  test('does not stall on sixty-four thousand PowerShell here-string openers with no line break after them', { timeoutMs: 120_000 }, () => {
    // Arrange: a reader that scans to the end for each opener takes the square of their time; the comment makes each scan long
    const commandOf = (count: number) => `${"@' ".repeat(count)}#${'x'.repeat(count * 25)}`

    // Act
    const { result: written, growth } = measureGrowth(command => findShellWrite(command, 'powershell'), commandOf, 64_000)

    // Assert
    expect(written).toBeUndefined()
    expect(growth).toBeLessThan(3)
  })

  test('does not fail on thirty thousand assignments of the path to different variables', { timeoutMs: 120_000 }, () => {
    // Arrange
    const assignments = Array.from({ length: 30_000 }, (_, index) => `v${index} = 'TODOS.md'`).join('\n')
    const command = `python3 -c "${assignments}\nopen(v1, 'a')"`

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })
})
