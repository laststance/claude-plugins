import { describe, expect, test } from 'claude-code/testing'

import { findShellWrite } from '../hooks/utils/findShellWrite'
import { measureGrowth } from './measureGrowth'

describe('what a shell is told to run', () => {
  test('reads only the first -c of a shell, and not a -c that follows a script file', () => {
    // Arrange
    const refusedCommand = `bash -c 'echo x > TODOS.md' -c 'echo y > notes.md'`
    const allowedCommands = [
      `bash script.sh -c 'echo x > TODOS.md'`,
      `bash -c 'echo hi' _ "echo x > TODOS.md"`,
      `bash -c 'printf %s "$1"' _ "open('TODO.md', 'w')"`,
    ]

    // Act
    const written = findShellWrite(refusedCommand, 'posix')
    const refusedAllowedCommands = allowedCommands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(written).toBe('TODOS.md')
    expect(refusedAllowedCommands).toEqual([])
  })

  test('refuses su -c with the user named first, and a shell flag with a value in front of -c', () => {
    // Arrange
    const commands = [`su root -c 'tee TODOS.md'`, `bash -o pipefail -c 'echo x > TODO.md'`, `sh -ec 'touch docs/todo.md'`]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODO.md', 'docs/todo.md'])
  })

  test('hands the variables that precede a program to the shell it starts, for that command alone', () => {
    // Arrange
    const refusedCommands = [
      `FILE=TODOS.md bash -c 'echo x >> "$FILE"'`,
      `FILE=docs/todo.md sh -c 'echo x >> $FILE'`,
      `A=1 FILE=TODO.md bash -c 'tee "$FILE"'`,
    ]
    const allowedCommand = `FILE=TODOS.md true; bash -c 'echo x >> "$FILE"'`

    // Act
    const written = refusedCommands.map(command => findShellWrite(command, 'posix'))
    const writtenAfter = findShellWrite(allowedCommand, 'posix')

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/todo.md', 'TODO.md'])
    expect(writtenAfter).toBeUndefined()
  })

  test('takes the default of ${NAME:-x} when NAME is empty, and of ${NAME-x} only when it is not set', () => {
    // Arrange
    const commands = [
      'OUT=; echo x >> "${OUT:-TODOS.md}"',
      'OUT=; echo x >> "${OUT-TODOS.md}"',
      'OUT=notes.md; echo x >> "${OUT:-TODOS.md}"',
      'echo x >> "${OUT-TODO.md}"',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', undefined, undefined, 'TODO.md'])
  })
})

describe('words the shell does not spell out', () => {
  test('does not read a quoted brace as the start of a brace expansion, in either direction', () => {
    // Arrange
    const allowedCommands = ["touch '{TODO,notes}.md'", 'touch "{TODOS,x}.md"', 'touch \\{TODOS,x\\}.md']
    const refusedCommands = ['touch "${DIR:-docs}"/{TODOS,x}.md', "cp a.md '{b,c}.md' {TODO,y}.md"]

    // Act
    const refusedAllowedCommands = allowedCommands.filter(command => findShellWrite(command, 'posix') !== undefined)
    const written = refusedCommands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(refusedAllowedCommands).toEqual([])
    expect(written).toEqual(['docs/TODOS.md', 'TODO.md'])
  })

  test('reads a conditional after if, while and ! as a conditional, and a > in it as a comparison', () => {
    // Arrange
    const comparisons = [
      'if [[ a > TODO.md ]]; then printf yes; fi',
      'while [[ $a > TODOS.md ]]; do break; done',
      '! [[ a > TODO.md ]] && echo no',
    ]

    // Act
    const refusedComparisons = comparisons.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedComparisons).toEqual([])
  })
})

describe('programs that take flags of their own', () => {
  test('reads the attached -t of cp, mv and install, and keeps rsync flags apart from theirs', () => {
    // Arrange
    const refusedCommands = [
      'cp -tdocs x/TODOS.md',
      'mv -vt docs TODOS.md',
      'install -tdocs x/TODO.md',
      'rsync -a -o notes.md TODOS.md',
      'rsync -a -e ssh notes.md TODOS.md',
    ]
    const allowedCommands = [
      'rsync -a --exclude TODOS.md src/ dest/',
      'rsync -a --exclude-from TODOS.md src/ dest/',
      'rsync -a -t src/ dest/',
    ]

    // Act
    const written = refusedCommands.map(command => findShellWrite(command, 'posix'))
    const refusedAllowedCommands = allowedCommands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(written).toEqual(['x/TODOS.md', 'TODOS.md', 'x/TODO.md', 'TODOS.md', 'TODOS.md'])
    expect(refusedAllowedCommands).toEqual([])
  })

  test('reads the long script flags of sed -i, so that the file operand is not taken for the script', () => {
    // Arrange
    const commands = [
      "sed -i --expression='s/a/b/' TODOS.md",
      "sed --in-place --expression='s/a/b/' docs/todo.md",
      'sed -i --file=x.sed TODO.md',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/todo.md', 'TODO.md'])
  })

  test('reads the flags of git only up to the end of its options, and only for the subcommands that save their text', () => {
    // Arrange
    const allowedCommands = ["git grep -- '--output=TODO.md'", 'git grep --output=TODO.md pattern', 'git diff -- --output=TODO.md']

    // Act
    const refusedCommands = allowedCommands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('refuses gh api calls that create or change TODOS.md in a repository, and lets a read of it run', () => {
    // Arrange
    const refusedCommands = [
      'gh api -X PUT repos/o/r/contents/docs/TODOS.md -f message=m -f content=eA==',
      'gh api repos/o/r/contents/TODO.md -f message=m',
      'gh api --method=PATCH repos/o/r/contents/TODOS.md',
    ]
    const allowedCommands = [
      'gh api repos/o/r/contents/TODOS.md',
      'gh api -X PUT repos/o/r/contents/notes.md -f message=m',
      'gh issue create --title x --body-file TODOS.md',
    ]

    // Act
    const written = refusedCommands.map(command => findShellWrite(command, 'posix'))
    const refusedAllowedCommands = allowedCommands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODO.md', 'TODOS.md'])
    expect(refusedAllowedCommands).toEqual([])
  })

  test('refuses what find runs with -exec, and lets find delete or list the file', () => {
    // Arrange
    const refusedCommands = [
      `find . -name '*.md' -exec sh -c 'echo x > TODOS.md' \\;`,
      'find . -type f -execdir tee -a TODO.md {} +',
    ]
    const allowedCommands = ['find . -name TODOS.md -delete', 'find . -name TODOS.md -exec cat {} \\;', 'find . -name TODOS.md']

    // Act
    const written = refusedCommands.map(command => findShellWrite(command, 'posix'))
    const refusedAllowedCommands = allowedCommands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODO.md'])
    expect(refusedAllowedCommands).toEqual([])
  })
})

describe('curl and wget with flags written in every form', () => {
  test('reads the header dump, cookie jar and log written with their value attached to the flag', () => {
    // Arrange
    const commands = [
      'curl -Dtodo.md https://example.test/a',
      'curl --dump-header=docs/TODOS.md https://example.test/a',
      'curl -cTODOS.md https://example.test/a',
      'wget --output-file=TODO.md https://example.test/a',
      'wget -oTODOS.md https://example.test/a',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['todo.md', 'docs/TODOS.md', 'TODOS.md', 'TODO.md', 'TODOS.md'])
  })

  test('keeps an explicit output of one transfer out of --remote-name-all, and reads the log of wget --spider', () => {
    // Arrange
    const allowedCommand = 'curl --remote-name-all --output backup.md https://example.test/TODO.md'
    const refusedCommands = [
      'curl --remote-name-all -o backup.md https://example.test/a.md https://example.test/TODOS.md',
      'wget --spider -o TODOS.md https://example.test/a',
      'wget -o TODO.md --spider https://example.test/a',
    ]

    // Act
    const writtenByAllowed = findShellWrite(allowedCommand, 'posix')
    const written = refusedCommands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(writtenByAllowed).toBeUndefined()
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODO.md'])
  })
})

describe('PowerShell, with a preview', () => {
  test('lets a cmdlet run with -WhatIf, which writes nothing, and refuses one with it switched off', () => {
    // Arrange
    const allowedCommands = ['Set-Content -WhatIf -Path TODO.md -Value example', 'Out-File TODOS.md -Wh', 'Set-Content TODOS.md x -WhatIf:$true']
    const refusedCommand = 'Set-Content TODOS.md x -WhatIf:$false'

    // Act
    const refusedAllowedCommands = allowedCommands.filter(command => findShellWrite(command, 'powershell') !== undefined)
    const written = findShellWrite(refusedCommand, 'powershell')

    // Assert
    expect(refusedAllowedCommands).toEqual([])
    expect(written).toBe('TODOS.md')
  })
})

describe('commands that could make the hook slow, in time proportional to their length', () => {
  test('reads a flag that is forty thousand letters long, in every shape that a flag pattern could take the square of its time on', { timeoutMs: 120_000 }, () => {
    // Arrange
    const longFlagCommands: ((count: number) => string)[] = [
      count => `bash -${'c'.repeat(count)}! x`,
      count => `git mv -${'n'.repeat(count)}! a b`,
      count => `curl '-${'o'.repeat(count)}\nx' https://example.test/a`,
      count => `wget '-${'O'.repeat(count)}\nx' https://example.test/a`,
      count => `sort '-${'o'.repeat(count)}\nx' in.txt`,
      count => `curl -${'O'.repeat(count)}! https://example.test/a`,
    ]

    // Act
    const slowCommands = longFlagCommands
      .filter(commandOf => measureGrowth(command => findShellWrite(command, 'posix'), commandOf, 40_000).growth >= 3)
      .map(commandOf => commandOf(1))

    // Assert
    expect(slowCommands).toEqual([])
  })

  test('reads eight thousand -c flags in time proportional to their count, and finds the write after them', { timeoutMs: 120_000 }, () => {
    // Arrange
    const commandOf = (count: number) => `${'bash -c x '.repeat(count)}; echo y >> TODOS.md`

    // Act
    const { result: written, growth } = measureGrowth(command => findShellWrite(command, 'posix'), commandOf, 8_000)

    // Assert
    expect(written).toBe('TODOS.md')
    expect(growth).toBeLessThan(3)
  })

  test('reads twenty thousand unclosed ${A:- openers in time proportional to their count, and finds the write after them', { timeoutMs: 120_000 }, () => {
    // Arrange
    const commandOf = (count: number) => `echo ${'${A:-'.repeat(count)}; echo y >> TODO.md`

    // Act
    const { result: written, growth } = measureGrowth(command => findShellWrite(command, 'posix'), commandOf, 20_000)

    // Assert
    expect(written).toBe('TODO.md')
    expect(growth).toBeLessThan(3)
  })

  test('reads a heredoc of sixty-four thousand lines without paying for its long delimiter on each line, and finds the write after it', { timeoutMs: 120_000 }, () => {
    // Arrange: the delimiter grows with the lines, up to 1,280 characters, so that their product shows in the growth
    const commandOf = (count: number) => {
      const delimiter = '$'.repeat(count / 50)
      return `cat <<'${delimiter}'\n${'line\n'.repeat(count)}${delimiter}\necho y >> TODOS.md`
    }

    // Act
    const { result: written, growth } = measureGrowth(command => findShellWrite(command, 'posix'), commandOf, 64_000)

    // Assert
    expect(written).toBe('TODOS.md')
    expect(growth).toBeLessThan(3)
  })
})
