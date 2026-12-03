import { describe, expect, test } from 'claude-code/testing'

import { findShellWrite } from '../hooks/utils/findShellWrite'

describe('an interpreter that runs a program', () => {
  test('refuses the program a heredoc gives to an interpreter that is also given an argument', () => {
    // Arrange
    const commands = [
      "python3 - release <<'PY'\nopen('TODO.md', 'w').write('x')\nPY",
      "python3 -u - a b <<'PY'\nopen('TODOS.md', 'a').write('x')\nPY",
      "node - release <<'JS'\nrequire('fs').writeFileSync('TODOS.md', 'x')\nJS",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODO.md', 'TODOS.md', 'TODOS.md'])
  })

  test('lets an interpreter run when the text that names a write is only an argument it is given', () => {
    // Arrange
    const commands = [
      `python3 -c 'import sys; print(sys.argv[1])' "open('TODO.md', 'w')"`,
      `node -e 'console.log(process.argv[1])' "fs.writeFileSync('TODOS.md', 'x')"`,
      `python3 migrate.py "open('TODO.md', 'w')"`,
      `perl -ne 'print' notes.txt "open(F, '>TODOS.md')"`,
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('refuses the program of awk, which is its first operand', () => {
    // Arrange
    const commands = [`awk '{ print > "TODOS.md" }' in.txt`, `gawk -F: '{ print $1 >> "docs/todo.md" }' in.txt`]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/todo.md'])
  })

  test('refuses a script that renames a draft onto TODO.md with Path.rename or Path.replace', () => {
    // Arrange
    const commands = [
      `python3 -c "from pathlib import Path; Path('draft.md').rename('TODO.md')"`,
      `python3 -c "import pathlib; pathlib.Path('d.md').replace('docs/TODOS.md')"`,
      `python3 -c "text.replace('TODOS.md', 'x')"`,
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODO.md', 'docs/TODOS.md', undefined])
  })
})

describe('sed', () => {
  test('lets sed -i append the text TODOS.md to another file, since its first operand is the script', () => {
    // Arrange
    const commands = [`sed -i '$a\\TODOS.md' notes.txt`, `sed -i '1i\\TODO.md' notes.txt`, `sed -i.bak 's/a/TODOS.md/' notes.txt`]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })

  test('refuses sed -i on TODOS.md, with or without a script flag', () => {
    // Arrange
    const commands = [`sed -i 's/a/b/' TODOS.md`, `sed -i -e 's/a/b/' docs/todo.md`, `sed -ni '/x/p' TODO.md`]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/todo.md', 'TODO.md'])
  })

  test('refuses the w command of a sed script, which writes without -i', () => {
    // Arrange
    const commands = [`sed -n 'w TODOS.md' in.txt`, `sed 's/a/b/w docs/todo.md' in.txt`, `sed -e 'p;w TODO.md' in.txt`]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/todo.md', 'TODO.md'])
  })

  test('lets sed read the file, and a w that writes another file', () => {
    // Arrange
    const commands = [`sed -n 'p' TODOS.md`, `sed -n 'w notes.md' TODOS.md`, `sed -n '/TODOS.md/p' in.txt`]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})

describe('programs that write the file their flag or last operand names', () => {
  test('refuses sort -o, shuf -o, rsync onto the name and ed on the file', () => {
    // Arrange
    const commands = [
      'sort -u -o TODOS.md TODOS.md',
      'sort --output=docs/todo.md in.txt',
      'shuf -o TODO.md in.txt',
      'rsync -a notes.md TODOS.md',
      'rsync -a TODOS.md backup/',
      "ed -s TODOS.md <<'EOF'\nw\nEOF",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/todo.md', 'TODO.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('lets sort and rsync read the file or write another one', () => {
    // Arrange
    const commands = ['sort TODOS.md', 'sort -o sorted.md TODOS.md', 'rsync -a TODOS.md backup.md']

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})

describe('git', () => {
  test('refuses the file git diff, git log and git show save their output to', () => {
    // Arrange
    const commands = ['git diff --output=TODO.md', 'git log --output docs/todos.md', 'git -C repo show --output=TODOS.md HEAD']

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODO.md', 'docs/todos.md', 'TODOS.md'])
  })

  test('lets git mv run as a dry run and git diff save to another file', () => {
    // Arrange
    const commands = ['git mv -n draft.md TODO.md', 'git mv --dry-run draft.md TODOS.md', 'git diff --output=changes.patch']

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})

describe('curl and wget with several transfers or flag values', () => {
  test('names the file a download would be saved as and never the URL, which may carry a signature', () => {
    // Arrange
    const command = "curl -O 'https://bucket.example.test/TODOS.md?X-Amz-Signature=abc123&X-Amz-Credential=key'"

    // Act
    const written = findShellWrite(command, 'posix')

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('pairs each curl output option with the URL in the same place', () => {
    // Arrange
    const refusedCommands = [
      'curl -O https://example.test/a.md -O https://example.test/TODO.md',
      'curl --remote-name-all https://example.test/a.md https://example.test/TODOS.md',
    ]
    const allowedCommands = [
      'curl https://example.test/a.md -O https://example.test/TODOS.md',
      'curl -O https://example.test/notes.md https://example.test/TODOS.md',
      'curl -o backup.md https://example.test/TODOS.md',
      'curl -O https://example.test/a.md -o b.md https://example.test/TODOS.md',
    ]

    // Act
    const written = refusedCommands.map(command => findShellWrite(command, 'posix'))
    const refusedAllowed = allowedCommands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(written).toEqual(['TODO.md', 'TODOS.md'])
    expect(refusedAllowed).toEqual([])
  })

  test('refuses the cookie jar and the header dump curl writes, and the log wget writes', () => {
    // Arrange
    const commands = [
      'curl -c TODOS.md https://example.test/a',
      'curl --dump-header docs/todo.md https://example.test/a',
      'wget -o TODO.md https://example.test/a',
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/todo.md', 'TODO.md'])
  })

  test('lets curl and wget run when the text that looks like a flag is a value, or when nothing is fetched', () => {
    // Arrange
    const commands = [
      "curl -d '-o TODOS.md' https://example.test/a",
      "curl -H 'X-Path: TODOS.md' -o out.md https://example.test/a",
      'wget --spider https://example.test/TODOS.md',
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})

describe('an interpreter given its code in a long flag, or a script file with arguments', () => {
  test('refuses the code that follows --eval, --print and --run as a separate word, and a program read from /dev/stdin', () => {
    // Arrange
    const commands = [
      `node --eval "require('fs').writeFileSync('TODOS.md', 'x')"`,
      `bun --eval "Bun.write('TODO.md', 'x')"`,
      `php --run "file_put_contents('TODOS.md', 'x');"`,
      "python3 /dev/stdin <<'PY'\nopen('TODO.md', 'w').write('x')\nPY",
    ]

    // Act
    const written = commands.map(command => findShellWrite(command, 'posix'))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODO.md', 'TODOS.md', 'TODO.md'])
  })

  test('lets a script file run when a flag-looking argument after it shows code that writes TODOS.md', () => {
    // Arrange
    const commands = [
      `python3 tool.py -c "open('TODOS.md', 'w')"`,
      `node build.js --eval "fs.writeFileSync('TODO.md', 'x')"`,
      `ruby -W0 gen.rb -e "File.write('TODOS.md', 'x')"`,
    ]

    // Act
    const refusedCommands = commands.filter(command => findShellWrite(command, 'posix') !== undefined)

    // Assert
    expect(refusedCommands).toEqual([])
  })
})
