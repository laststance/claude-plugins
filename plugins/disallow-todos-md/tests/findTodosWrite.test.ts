import { describe, expect, test } from 'claude-code/testing'

import { findTodosWrite } from '../hooks/utils/findTodosWrite'

describe('a file tool', () => {
  test('refuses a Write of TODOS.md', () => {
    // Arrange
    const call = { tool: 'Write', file_path: '/repo/TODOS.md', content: '- [ ] retry the upload' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBe('/repo/TODOS.md')
  })

  test('refuses an Edit of TODOS.md', () => {
    // Arrange
    const call = { tool: 'Edit', file_path: '/repo/TODOS.md', old_string: '- [ ] a', new_string: '- [x] a' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBe('/repo/TODOS.md')
  })

  test('refuses a MultiEdit of TODOS.md', () => {
    // Arrange
    const call = {
      tool: 'MultiEdit',
      file_path: '/repo/TODOS.md',
      edits: [{ old_string: '- [ ] a', new_string: '- [x] a' }],
    }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBe('/repo/TODOS.md')
  })

  test('refuses a NotebookEdit whose notebook path is TODOS.md', () => {
    // Arrange
    const call = { tool: 'NotebookEdit', notebook_path: '/repo/TODOS.md', new_source: 'x' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBe('/repo/TODOS.md')
  })

  test('refuses TODO.md as well as TODOS.md', () => {
    // Arrange
    const call = { tool: 'Write', file_path: '/repo/TODO.md', content: 'x' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBe('/repo/TODO.md')
  })

  test('refuses the name in any letter case', () => {
    // Arrange
    const paths = ['/repo/todos.md', '/repo/Todos.Md', '/repo/TODOS.MD', '/repo/todo.MD']

    // Act
    const written = paths.map(path => findTodosWrite({ tool: 'Write', file_path: path, content: 'x' }))

    // Assert
    expect(written).toEqual(['/repo/todos.md', '/repo/Todos.Md', '/repo/TODOS.MD', '/repo/todo.MD'])
  })

  test('refuses the name in any directory, however the path is written', () => {
    // Arrange
    const paths = ['TODOS.md', './TODOS.md', 'docs/notes/TODO.md', '../TODOS.md', '~/work/TODOS.md', 'C:\\repo\\TODOS.md']

    // Act
    const written = paths.map(path => findTodosWrite({ tool: 'Write', file_path: path, content: 'x' }))

    // Assert
    expect(written).toEqual(['TODOS.md', './TODOS.md', 'docs/notes/TODO.md', '../TODOS.md', '~/work/TODOS.md', 'C:\\repo\\TODOS.md'])
  })

  test('lets a file through whose name only contains the name inside another word', () => {
    // Arrange
    const paths = [
      '/repo/MY_TODOS.md.bak',
      '/repo/MY_TODOS.md',
      '/repo/TODOS.md.bak',
      '/repo/TODOS.mdx',
      '/repo/.TODOS.md',
      '/repo/todos.json',
      '/repo/TODO',
      '/repo/TODOS',
      '/repo/src/todo.ts',
      '/repo/README.md',
    ]

    // Act
    const refusedPaths = paths.filter(path => findTodosWrite({ tool: 'Write', file_path: path, content: 'x' }) !== undefined)

    // Assert
    expect(refusedPaths).toEqual([])
  })

  test('lets a file through that is inside a directory named TODOS.md', () => {
    // Arrange
    const call = { tool: 'Write', file_path: '/repo/docs/TODOS.md/notes.txt', content: 'x' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBeUndefined()
  })

  test('lets a notebook through that has another name', () => {
    // Arrange
    const call = { tool: 'NotebookEdit', notebook_path: '/repo/analysis.ipynb', new_source: 'x' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBeUndefined()
  })
})

describe('a tool that does not write the file', () => {
  test('lets Claude read TODOS.md with Read', () => {
    // Arrange
    const call = { tool: 'Read', file_path: '/repo/TODOS.md' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBeUndefined()
  })

  test('lets Claude search for TODOS.md with Grep and Glob', () => {
    // Arrange
    const calls = [
      { tool: 'Grep', pattern: 'TODO', path: '/repo/TODOS.md' },
      { tool: 'Glob', pattern: '**/TODOS.md' },
    ]

    // Act
    const written = calls.map(call => findTodosWrite(call))

    // Assert
    expect(written).toEqual([undefined, undefined])
  })

  test('does not look at the arguments of a tool that is no file tool, no shell tool and no MCP tool', () => {
    // Arrange
    const call = { tool: 'CustomWriter', path: 'TODOS.md', content: 'x' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBeUndefined()
  })
})

describe('an MCP tool', () => {
  test('refuses a Serena create_text_file of TODOS.md', () => {
    // Arrange
    const call = { tool: 'mcp__serena__create_text_file', relative_path: 'TODOS.md', content: '- [ ] retry the upload' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('refuses a Serena create_text_file of TODO.md', () => {
    // Arrange
    const call = { tool: 'mcp__serena__create_text_file', relative_path: 'docs/TODO.md', content: 'x' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBe('docs/TODO.md')
  })

  test('lets an MCP tool through that reads TODOS.md', () => {
    // Arrange
    const call = { tool: 'mcp__github__get_file_contents', path: 'TODOS.md' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBeUndefined()
  })
})

describe('a call whose input is not in the shape of its tool', () => {
  test('lets a Write without a path, and one whose path is not text, through', () => {
    // Arrange
    const calls = [
      { tool: 'Write', content: 'x' },
      { tool: 'Write', file_path: 42, content: 'x' },
      { tool: 'Edit', file_path: null },
    ]

    // Act
    const written = calls.map(call => findTodosWrite(call))

    // Assert
    expect(written).toEqual([undefined, undefined, undefined])
  })

  test('lets a Bash call without a command, and one whose command is not text, through', () => {
    // Arrange
    const calls = [{ tool: 'Bash' }, { tool: 'Bash', command: 42 }, { tool: 'PowerShell', command: ['Set-Content', 'TODOS.md'] }]

    // Act
    const written = calls.map(call => findTodosWrite(call))

    // Assert
    expect(written).toEqual([undefined, undefined, undefined])
  })
})

describe('the shell tools', () => {
  test('reads the command of a Bash call as a POSIX shell command', () => {
    // Arrange
    const call = { tool: 'Bash', command: "cat >> TODOS.md <<'EOF'\n- [ ] retry the upload\nEOF" }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('reads the command of a PowerShell call as a PowerShell command, where a backslash is part of a path', () => {
    // Arrange
    const call = { tool: 'PowerShell', command: "Add-Content -Path C:\\repo\\TODOS.md -Value '- [ ] retry the upload'" }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBe('C:\\repo\\TODOS.md')
  })

  test('reads the command of a Monitor call as a POSIX shell command', () => {
    // Arrange
    const call = { tool: 'Monitor', command: 'tail -f build.log | tee -a TODOS.md', description: 'watch the build' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBe('TODOS.md')
  })

  test('refuses a Write that only gives its path in the path field', () => {
    // Arrange
    const call = { tool: 'Write', path: '/repo/TODO.md', content: 'x' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBe('/repo/TODO.md')
  })

  test('shows a dollar sign in the path that a command wrote as the $ it was spelled with', () => {
    // Arrange
    const call = { tool: 'Bash', command: 'echo x > "$HOME/TODOS.md"' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBe('$HOME/TODOS.md')
  })

  test('lets a Bash command that reads TODOS.md through', () => {
    // Arrange
    const call = { tool: 'Bash', command: 'cat TODOS.md' }

    // Act
    const written = findTodosWrite(call)

    // Assert
    expect(written).toBeUndefined()
  })
})
