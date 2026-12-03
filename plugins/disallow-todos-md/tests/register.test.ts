import { describe, expect, test } from 'claude-code/testing'

describe('a file tool aimed at TODOS.md', () => {
  test('refuses a Write and tells Claude to file an issue instead, with the file never written', async ($, on) => {
    // Arrange
    const ranTools: string[] = []
    on('tool.call', (_, e) => {
      ranTools.push(e.tool)
      return { result: { type: 'create' } }
    })

    // Act
    const answered = await $.tool.call({ tool: 'Write', file_path: '/repo/TODOS.md', content: '- [ ] retry the upload' })

    // Assert
    expect(answered).toEqual({
      deny:
        "disallow-todos-md: refusing to write /repo/TODOS.md. Follow-up work is tracked in the project's issue tracker, " +
        'never in a TODOS.md or TODO.md file. File each item as an issue instead (on GitHub: ' +
        '`gh issue create --title "..." --body "..."`) and link the pull request to it. ' +
        'If the repository already has a TODOS.md, move its open items to issues and delete the file (`git rm`); ' +
        'reading, searching, deleting and renaming it away (`mv TODOS.md old.md`, with an extension: a plain word may be a directory) are still allowed.',
    })
    expect(ranTools).toEqual([])
  })

  test('refuses an Edit of a TODO.md in a subdirectory, in any letter case', async ($, on) => {
    // Arrange
    const ranTools: string[] = []
    on('tool.call', (_, e) => {
      ranTools.push(e.tool)
      return { result: { type: 'update' } }
    })

    // Act
    const answered = await $.tool.call({
      tool: 'Edit',
      file_path: '/repo/docs/Todo.MD',
      old_string: '- [ ] a',
      new_string: '- [x] a',
    })

    // Assert
    expect(answered.deny).toStartWith('disallow-todos-md: refusing to write /repo/docs/Todo.MD.')
    expect(ranTools).toEqual([])
  })

  test('refuses a NotebookEdit whose notebook path is TODO.md', async ($, on) => {
    // Arrange
    const ranTools: string[] = []
    on('tool.call', (_, e) => {
      ranTools.push(e.tool)
      return { result: { type: 'update' } }
    })

    // Act
    const answered = await $.tool.call({ tool: 'NotebookEdit', notebook_path: '/repo/TODO.md', new_source: 'x' })

    // Assert
    expect(answered.deny).toStartWith('disallow-todos-md: refusing to write /repo/TODO.md.')
    expect(ranTools).toEqual([])
  })

  test('lets a Write of a file that only contains the name in another word go through', async ($, on) => {
    // Arrange
    const ranPaths: unknown[] = []
    on('tool.call', (_, e) => {
      if ('file_path' in e) ranPaths.push(e.file_path)
      return { result: { type: 'create' } }
    })

    // Act
    const answered = await $.tool.call({ tool: 'Write', file_path: '/repo/MY_TODOS.md.bak', content: 'x' })

    // Assert
    expect(answered).toEqual({ result: { type: 'create' } })
    expect(ranPaths).toEqual(['/repo/MY_TODOS.md.bak'])
  })

  test('lets Claude read TODOS.md', async ($, on) => {
    // Arrange
    on('tool.call', () => ({
      result: { type: 'text', file: { filePath: '/repo/TODOS.md', content: '- [ ] a', numLines: 1, startLine: 1, totalLines: 1 } },
    }))

    // Act
    const answered = await $.tool.call({ tool: 'Read', file_path: '/repo/TODOS.md' })

    // Assert
    expect(answered).toEqual({
      result: { type: 'text', file: { filePath: '/repo/TODOS.md', content: '- [ ] a', numLines: 1, startLine: 1, totalLines: 1 } },
    })
  })
})

describe('a shell command', () => {
  test('refuses a heredoc that appends to TODOS.md, naming the file in the refusal', async ($, on) => {
    // Arrange
    const ranCommands: unknown[] = []
    on('tool.call', (_, e) => {
      if ('command' in e) ranCommands.push(e.command)
      return { result: { stdout: '', stderr: '', interrupted: false } }
    })

    // Act
    const answered = await $.tool.call({ tool: 'Bash', command: 'cat >> TODOS.md <<\'EOF\'\n- [ ] retry the upload\nEOF' })

    // Assert
    expect(answered.deny).toStartWith('disallow-todos-md: refusing to write TODOS.md.')
    expect(ranCommands).toEqual([])
  })

  test('runs when it only reads TODOS.md', async ($, on) => {
    // Arrange
    const ranCommands: unknown[] = []
    on('tool.call', (_, e) => {
      if ('command' in e) ranCommands.push(e.command)
      return { result: { stdout: '- [ ] a', stderr: '', interrupted: false } }
    })

    // Act
    const answered = await $.tool.call({ tool: 'Bash', command: 'grep -n "\\[ \\]" TODOS.md' })

    // Assert
    expect(answered).toEqual({ result: { stdout: '- [ ] a', stderr: '', interrupted: false } })
    expect(ranCommands).toEqual(['grep -n "\\[ \\]" TODOS.md'])
  })

  test('runs when it deletes TODOS.md with git rm, which is how an existing file is migrated away', async ($, on) => {
    // Arrange
    const ranCommands: unknown[] = []
    on('tool.call', (_, e) => {
      if ('command' in e) ranCommands.push(e.command)
      return { result: { stdout: "rm 'TODOS.md'", stderr: '', interrupted: false } }
    })

    // Act
    const answered = await $.tool.call({ tool: 'Bash', command: 'git rm TODOS.md' })

    // Assert
    expect(answered).toEqual({ result: { stdout: "rm 'TODOS.md'", stderr: '', interrupted: false } })
    expect(ranCommands).toEqual(['git rm TODOS.md'])
  })

  test('runs when it only mentions TODOS.md in the text of a commit message', async ($, on) => {
    // Arrange
    const ranCommands: unknown[] = []
    on('tool.call', (_, e) => {
      if ('command' in e) ranCommands.push(e.command)
      return { result: { stdout: '', stderr: '', interrupted: false } }
    })

    // Act
    await $.tool.call({ tool: 'Bash', command: 'git commit -m "Move the TODOS.md items to issues > #12"' })

    // Assert
    expect(ranCommands).toEqual(['git commit -m "Move the TODOS.md items to issues > #12"'])
  })
})

describe('an MCP tool', () => {
  test('refuses a Serena create_text_file of TODOS.md, with the tool never run', async ($, on) => {
    // Arrange
    const ranTools: string[] = []
    on('tool.call', (_, e) => {
      ranTools.push(e.tool)
      return { result: { content: [{ type: 'text', text: 'ok' }] } }
    })

    // Act
    const answered = await $.tool.call({
      tool: 'mcp__serena__create_text_file',
      relative_path: 'TODOS.md',
      content: '- [ ] retry the upload',
    })

    // Assert
    expect(answered.deny).toStartWith('disallow-todos-md: refusing to write TODOS.md.')
    expect(ranTools).toEqual([])
  })

  test('refuses a GitHub push_files that has a TODO.md among its files', async ($, on) => {
    // Arrange
    const ranTools: string[] = []
    on('tool.call', (_, e) => {
      ranTools.push(e.tool)
      return { result: { content: [{ type: 'text', text: 'ok' }] } }
    })

    // Act
    const answered = await $.tool.call({
      tool: 'mcp__github__push_files',
      files: [
        { path: 'src/index.ts', content: 'a' },
        { path: 'TODO.md', content: 'b' },
      ],
    })

    // Assert
    expect(answered.deny).toStartWith('disallow-todos-md: refusing to write TODO.md.')
    expect(ranTools).toEqual([])
  })

  test('lets a GitHub get_file_contents of TODOS.md go through', async ($, on) => {
    // Arrange
    const ranTools: string[] = []
    on('tool.call', (_, e) => {
      ranTools.push(e.tool)
      return { result: { content: [{ type: 'text', text: '- [ ] a' }] } }
    })

    // Act
    const answered = await $.tool.call({ tool: 'mcp__github__get_file_contents', path: 'TODOS.md' })

    // Assert
    expect(answered).toEqual({ result: { content: [{ type: 'text', text: '- [ ] a' }] } })
    expect(ranTools).toEqual(['mcp__github__get_file_contents'])
  })
})
