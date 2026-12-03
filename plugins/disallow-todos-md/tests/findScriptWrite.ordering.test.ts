import { describe, expect, test } from 'claude-code/testing'

import { findScriptWrite } from '../hooks/utils/findScriptWrite'

describe('a variable that is given the path and later another value', () => {
  test('lets a script write the file the variable names when it is written, after it read TODOS.md through it', () => {
    // Arrange
    const code = "path = 'TODOS.md'\ntext = open(path).read()\npath = 'out.md'\nopen(path, 'w').write(text)"

    // Act
    const written = findScriptWrite(code)

    // Assert
    expect(written).toBeUndefined()
  })

  test('refuses a script that writes through the variable while it still holds TODOS.md, or after it holds it again', () => {
    // Arrange
    const writtenBeforeReassignment = "path = 'TODOS.md'\nopen(path, 'w').write('x')\npath = 'out.md'"
    const writtenAfterBeingSetAgain = "path = 'out.md'\npath = 'docs/todo.md'\nopen(path, 'a').write('x')"

    // Act
    const writtenFirst = findScriptWrite(writtenBeforeReassignment)
    const writtenSecond = findScriptWrite(writtenAfterBeingSetAgain)

    // Assert
    expect(writtenFirst).toBe('TODOS.md')
    expect(writtenSecond).toBe('docs/todo.md')
  })

  test('refuses a literal destination whatever the variables hold', () => {
    // Arrange
    const code = "p = 'TODOS.md'\np = 'x.md'\nshutil.copy(p, 'TODO.md')"

    // Act
    const written = findScriptWrite(code)

    // Assert
    expect(written).toBe('TODO.md')
  })
})

describe('the destination of a write that continues past the protected name', () => {
  test('lets a script write a backup whose name is built from the protected name', () => {
    // Arrange
    const codes = [
      "fs.writeFileSync('TODOS.md' + '.bak', text)",
      "fs.writeFileSync('TODO.md' + suffix, text)",
      "shutil.copy(src, 'TODOS.md' + '.bak')",
    ]

    // Act
    const refusedCodes = codes.filter(code => findScriptWrite(code) !== undefined)

    // Assert
    expect(refusedCodes).toEqual([])
  })

  test('refuses a write whose destination is the protected name and nothing more', () => {
    // Arrange
    const codes = ["fs.writeFileSync('TODOS.md', text)", "fs.writeFileSync('docs/TODO.md' , text)", "shutil.copy(src, 'TODOS.md')"]

    // Act
    const written = codes.map(code => findScriptWrite(code))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/TODO.md', 'TODOS.md'])
  })
})

describe('Path.rename and Path.replace, which take the destination as their only argument', () => {
  test('refuses a draft renamed or replaced onto the protected name, and lets a string replace of the name run', () => {
    // Arrange
    const refusedCodes = ["Path('draft.md').rename('TODO.md')", "p.replace('docs/TODOS.md')", "Path('a.md').rename(target='TODO.md')"]
    const allowedCodes = ["text.replace('TODOS.md', 'x')", "name.replace('TODO.md', '')"]

    // Act
    const written = refusedCodes.map(code => findScriptWrite(code))
    const refusedAllowedCodes = allowedCodes.filter(code => findScriptWrite(code) !== undefined)

    // Assert
    expect(written).toEqual(['TODO.md', 'docs/TODOS.md', 'TODO.md'])
    expect(refusedAllowedCodes).toEqual([])
  })
})

describe('PowerShell, whose method names ignore letter case', () => {
  test('refuses a .NET write spelled in any letter case, and keeps C-style code case-sensitive elsewhere', () => {
    // Arrange
    const code = "[io.file]::writealltext('TODOS.md', 'x')"

    // Act
    const writtenInPowershell = findScriptWrite(code, false, true)
    const writtenInAnotherLanguage = findScriptWrite(code)

    // Assert
    expect(writtenInPowershell).toBe('TODOS.md')
    expect(writtenInAnotherLanguage).toBeUndefined()
  })
})

describe('a script that reassigns a path variable many times', () => {
  test('reads forty thousand writes through a variable that holds another file by then, in time proportional to its length', () => {
    // Arrange
    const code = `p = 'TODOS.md'; ${"p = 'x.md'; open(p, 'w'); ".repeat(40_000)}`

    // Act
    // gstack-timing-ok: a binary search for each write; the bound below is the contract
    const startedAt = performance.now()
    const written = findScriptWrite(code)
    const elapsedMs = performance.now() - startedAt

    // Assert
    expect(written).toBeUndefined()
    expect(elapsedMs).toBeLessThan(3000)
  })
})

describe('a path built with a call inside a call', () => {
  test('refuses a write to the path of os.path.join(os.getcwd(), "TODOS.md") and of path.join(process.cwd(), "TODO.md")', () => {
    // Arrange
    const codes = [
      "open(os.path.join(os.getcwd(), 'TODOS.md'), 'a')",
      "fs.appendFileSync(path.join(process.cwd(), 'TODO.md'), 'x')",
      "p = os.path.join(os.getcwd(), 'docs', 'todo.md')\nopen(p, 'w')",
    ]

    // Act
    const written = codes.map(code => findScriptWrite(code))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODO.md', 'todo.md'])
  })
})

describe('the file a refusal names when the script writes through a variable', () => {
  test('names the path the variable was given, never a URL the script only reads', () => {
    // Arrange
    const code = "src = 'https://user:secret@example.invalid/other/TODO.md'\ndst = 'local/TODOS.md'\nopen(dst, 'w').write(fetch(src))"

    // Act
    const written = findScriptWrite(code)

    // Assert
    expect(written).toBe('local/TODOS.md')
  })
})
