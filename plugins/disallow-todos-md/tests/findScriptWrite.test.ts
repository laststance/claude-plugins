import { describe, expect, test } from 'claude-code/testing'

import { findScriptWrite } from '../hooks/utils/findScriptWrite'

describe('findScriptWrite: a script that opens a protected file for writing', () => {
  test('refuses Python that opens TODOS.md with a writing mode', () => {
    // Arrange
    const scripts = [
      "open('TODOS.md', 'a').write('- [ ] x')",
      'open("TODOS.md","w").write("x")',
      "open('./TODOS.md', mode='a')",
      "open('docs/todo.md', 'r+')",
      "with open('TODOS.md', 'x') as handle: pass",
      "io.open('TODOS.md', 'ab')",
    ]

    // Act
    const written = scripts.map(script => findScriptWrite(script))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', './TODOS.md', 'docs/todo.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses Python that writes through a pathlib path', () => {
    // Arrange
    const scripts = [
      "Path('TODOS.md').write_text('x')",
      "pathlib.Path(r'TODOS.md').write_bytes(b'x')",
      "Path('TODOS.md').open('a').write('x')",
      "Path('TODOS.md').touch()",
      "p = Path('TODOS.md'); p.write_text(p.read_text() + 'x')",
    ]

    // Act
    const written = scripts.map(script => findScriptWrite(script))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses Python that copies, moves or links a file onto TODOS.md', () => {
    // Arrange
    const scripts = [
      "shutil.copy('notes.md', 'TODOS.md')",
      "shutil.move('notes.md', 'TODOS.md')",
      "os.rename('notes.md', 'TODOS.md')",
      "os.replace('notes.md', 'TODOS.md')",
      "os.symlink('notes.md', 'TODOS.md')",
    ]

    // Act
    const written = scripts.map(script => findScriptWrite(script))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses Node, Deno and Bun that write TODOS.md', () => {
    // Arrange
    const scripts = [
      "fs.writeFileSync('TODOS.md', 'x')",
      "require('fs').appendFileSync('TODOS.md', 'x')",
      "await fs.promises.writeFile('./TODOS.md', 'x')",
      "fs.createWriteStream('TODOS.md')",
      "fs.renameSync('notes.md', 'TODOS.md')",
      "fs.copyFileSync('notes.md', 'TODOS.md')",
      "Deno.writeTextFileSync('TODOS.md', 'x')",
      "await Bun.write('TODOS.md', 'x')",
    ]

    // Act
    const written = scripts.map(script => findScriptWrite(script))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', './TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses Ruby, PHP and Perl that write TODOS.md', () => {
    // Arrange
    const scripts = [
      "File.write('TODOS.md', 'x')",
      "File.open('TODOS.md', 'a') { |file| file.puts 'x' }",
      "FileUtils.cp('notes.md', 'TODOS.md')",
      "file_put_contents('TODOS.md', 'x', FILE_APPEND);",
      "fopen('TODOS.md', 'a');",
      'open(my $handle, ">>", "TODOS.md");',
      'open(HANDLE, ">TODOS.md");',
    ]

    // Act
    const written = scripts.map(script => findScriptWrite(script))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses awk that prints into TODOS.md', () => {
    // Arrange
    const scripts = ['BEGIN { print "x" >> "TODOS.md" }', '{ print > "TODOS.md" }', '{ printf "%s\\n", $0 > "docs/TODO.md" }']

    // Act
    const written = scripts.map(script => findScriptWrite(script))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'docs/TODO.md'])
  })

  test('refuses PowerShell .NET calls that write TODOS.md', () => {
    // Arrange
    const scripts = [
      "[System.IO.File]::WriteAllText('TODOS.md', 'x')",
      "[IO.File]::AppendAllText('TODOS.md', 'x')",
      "[System.IO.File]::WriteAllLines('TODOS.md', $lines)",
    ]

    // Act
    const written = scripts.map(script => findScriptWrite(script))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses a shell command inside the script that redirects into TODOS.md', () => {
    // Arrange
    const scripts = ["os.system('echo x >> TODOS.md')", "execSync('echo x > ./TODOS.md')", "system(\"echo x >> TODOS.md\")"]

    // Act
    const written = scripts.map(script => findScriptWrite(script))

    // Assert
    expect(written).toEqual(['TODOS.md', './TODOS.md', 'TODOS.md'])
  })

  test('follows a variable that was given the path', () => {
    // Arrange
    const scripts = [
      "path = 'TODOS.md'\nopen(path, 'a').write('x')",
      "const file = 'docs/todo.md'; fs.appendFileSync(file, 'x')",
      "p = Path('TODOS.md'); p.write_text('x')",
      "const target = path.join(__dirname, 'TODOS.md'); fs.writeFileSync(target, 'x')",
      "$file = 'TODOS.md'; file_put_contents($file, 'x');",
    ]

    // Act
    const written = scripts.map(script => findScriptWrite(script))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/todo.md', 'TODOS.md', 'TODOS.md', 'TODOS.md'])
  })
})

describe('findScriptWrite: a script that does not write a protected file', () => {
  test('lets a script read TODOS.md', () => {
    // Arrange
    const scripts = [
      "print(open('TODOS.md').read())",
      "open('TODOS.md', 'r').read()",
      "open('TODOS.md', 'rb').read()",
      "open('TODOS.md', encoding='utf-8').read()",
      "Path('TODOS.md').read_text()",
      "console.log(fs.readFileSync('TODOS.md', 'utf8'))",
      "File.read('TODOS.md')",
      "file_get_contents('TODOS.md')",
      "[System.IO.File]::ReadAllText('TODOS.md')",
    ]

    // Act
    const writtenScripts = scripts.filter(script => findScriptWrite(script) !== undefined)

    // Assert
    expect(writtenScripts).toEqual([])
  })

  test('lets a script move or copy TODOS.md away from the name', () => {
    // Arrange
    const scripts = [
      "os.rename('TODOS.md', 'old.md')",
      "shutil.copy('TODOS.md', 'backup.md')",
      "fs.copyFileSync('TODOS.md', 'backup.md')",
      "fs.renameSync('TODOS.md', 'BACKLOG.md')",
    ]

    // Act
    const writtenScripts = scripts.filter(script => findScriptWrite(script) !== undefined)

    // Assert
    expect(writtenScripts).toEqual([])
  })

  test('lets a script read TODOS.md and write what it read into another file', () => {
    // Arrange
    const scripts = [
      "text = open('TODOS.md').read(); open('out.md', 'w').write(text)",
      "fs.writeFileSync('out.md', fs.readFileSync('TODOS.md'))",
      "Path('out.md').write_text(Path('TODOS.md').read_text())",
    ]

    // Act
    const writtenScripts = scripts.filter(script => findScriptWrite(script) !== undefined)

    // Assert
    expect(writtenScripts).toEqual([])
  })

  test('lets a script write a file whose name only contains the name inside another word', () => {
    // Arrange
    const scripts = [
      "open('MY_TODOS.md.bak', 'w').write('x')",
      "open('TODOS.md.bak', 'a')",
      "fs.writeFileSync('MY_TODOS.md', 'x')",
      "Path('docs/TODOS.mdx').write_text('x')",
    ]

    // Act
    const writtenScripts = scripts.filter(script => findScriptWrite(script) !== undefined)

    // Assert
    expect(writtenScripts).toEqual([])
  })

  test('lets a script through that never names a protected file', () => {
    // Arrange
    const script = "open('notes.md', 'w').write('x')"

    // Act
    const written = findScriptWrite(script)

    // Assert
    expect(written).toBeUndefined()
  })

  test('lets a variable that holds the content of TODOS.md be written elsewhere', () => {
    // Arrange
    const script = "content = open('TODOS.md').read()\nopen('out.md', 'w').write(content)\nshutil.copy('a.md', content)"

    // Act
    const written = findScriptWrite(script)

    // Assert
    expect(written).toBeUndefined()
  })

  test('lets a comparison or an arrow function that returns the name through', () => {
    // Arrange
    const scripts = ["files.filter(file => file === 'TODOS.md')", "const name = () => 'TODOS.md'", "if size >= 'TODOS.md': pass"]

    // Act
    const writtenScripts = scripts.filter(script => findScriptWrite(script) !== undefined)

    // Assert
    expect(writtenScripts).toEqual([])
  })

  test('reads a > in front of the name as a write only when it is asked to', () => {
    // Arrange
    const script = "Write-Host 'echo x > TODOS.md'"

    // Act
    const writtenWhenReadingRedirects = findScriptWrite(script, true)
    const writtenWhenNotReadingRedirects = findScriptWrite(script, false)

    // Assert
    expect(writtenWhenReadingRedirects).toBe('TODOS.md')
    expect(writtenWhenNotReadingRedirects).toBeUndefined()
  })
})

describe('findScriptWrite: a path built by a call or a division', () => {
  test('refuses a write whose path is joined from the directory and the name', () => {
    // Arrange
    const scripts = [
      'open(os.path.join(root, "TODOS.md"), "a")',
      "fs.writeFileSync(path.join('docs', 'TODO.md'), 'x')",
      "fs.appendFileSync(path.resolve(__dirname, 'TODOS.md'), 'x')",
    ]

    // Act
    const written = scripts.map(script => findScriptWrite(script))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODO.md', 'TODOS.md'])
  })

  test('refuses a write through a variable that holds a path divided from a directory', () => {
    // Arrange
    const scripts = [
      "p = Path('docs') / 'TODOS.md'\np.write_text('x')",
      "p = Path.cwd() / 'TODO.md'; p.write_text('x')",
      "p = pathlib.Path(root) / \"TODOS.md\"\nwith p.open('a') as handle: pass",
    ]

    // Act
    const written = scripts.map(script => findScriptWrite(script))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODO.md', 'TODOS.md'])
  })

  test('lets a script read a path that is joined from the directory and the name', () => {
    // Arrange
    const scripts = [
      'print(open(os.path.join(root, "TODOS.md")).read())',
      "fs.readFileSync(path.join('docs', 'TODO.md'), 'utf8')",
      "p = Path('docs') / 'TODOS.md'\nprint(p.read_text())",
    ]

    // Act
    const writtenScripts = scripts.filter(script => findScriptWrite(script) !== undefined)

    // Assert
    expect(writtenScripts).toEqual([])
  })
})

describe('findScriptWrite: what it names and what it takes for a redirection', () => {
  test('names the path that is written, not the one that is read first', () => {
    // Arrange
    const script = "text = open('archive/TODO.md').read()\nopen('release/TODOS.md', 'w').write(text)"

    // Act
    const written = findScriptWrite(script)

    // Assert
    expect(written).toBe('release/TODOS.md')
  })

  test('lets a > in front of a directory that is named TODOS.md, or of markup, through', () => {
    // Arrange
    const scripts = [
      '{ print > "docs/TODO.md/notes.txt" }',
      "print('<code>TODOS.md</code>')",
      "console.log('<li>TODO.md</li>')",
      '{ print > "TODOS.md/notes.txt" }',
    ]

    // Act
    const writtenScripts = scripts.filter(script => findScriptWrite(script) !== undefined)

    // Assert
    expect(writtenScripts).toEqual([])
  })

  test('still reads a > in front of the name as a redirection when a quote follows it', () => {
    // Arrange
    const scripts = ['{ print > "TODOS.md" }', "{ print >> 'docs/TODO.md' }", '{ print > TODOS.md }']

    // Act
    const written = scripts.map(script => findScriptWrite(script))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/TODO.md', 'TODOS.md'])
  })
})
