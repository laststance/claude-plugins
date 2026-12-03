import { describe, expect, test } from 'claude-code/testing'

import { findMcpWrite } from '../hooks/utils/findMcpWrite'

describe('an MCP tool that writes a file', () => {
  test('refuses the Serena tools that create or change a file named TODOS.md', () => {
    // Arrange
    const calls: [string, Record<string, unknown>][] = [
      ['mcp__serena__create_text_file', { relative_path: 'TODOS.md', content: '- [ ] retry the upload' }],
      ['mcp__serena__replace_content', { relative_path: 'docs/TODOS.md', needle: 'a', repl: 'b', mode: 'literal' }],
      ['mcp__serena__replace_in_files', { needle: 'a', repl: 'b', mode: 'literal', relative_path: 'TODOS.md' }],
      ['mcp__serena__insert_after_symbol', { name_path: 'x', relative_path: 'TODOS.md', body: 'y' }],
    ]

    // Act
    const written = calls.map(([toolName, input]) => findMcpWrite(toolName, input))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/TODOS.md', 'TODOS.md', 'TODOS.md'])
  })

  test('refuses the GitHub tools that create or change a file named TODOS.md', () => {
    // Arrange
    const calls: [string, Record<string, unknown>][] = [
      [
        'mcp__github__create_or_update_file',
        { owner: 'laststance', repo: 'app', path: 'TODOS.md', content: 'x', message: 'm', branch: 'main' },
      ],
      [
        'mcp__github__push_files',
        {
          owner: 'laststance',
          repo: 'app',
          branch: 'main',
          message: 'm',
          files: [
            { path: 'README.md', content: 'a' },
            { path: 'docs/TODOS.md', content: 'b' },
          ],
        },
      ],
    ]

    // Act
    const written = calls.map(([toolName, input]) => findMcpWrite(toolName, input))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/TODOS.md'])
  })

  test('refuses the Obsidian tools that put, append to or patch a note named TODOS.md', () => {
    // Arrange
    const calls: [string, Record<string, unknown>][] = [
      ['mcp__obsidian__obsidian_put_content', { filepath: 'TODOS.md', content: 'x' }],
      ['mcp__obsidian__obsidian_append_content', { filepath: 'notes/TODOS.md', content: 'x' }],
      ['mcp__obsidian__obsidian_patch_content', { filepath: 'TODOS.md', operation: 'append', content: 'x' }],
    ]

    // Act
    const written = calls.map(([toolName, input]) => findMcpWrite(toolName, input))

    // Assert
    expect(written).toEqual(['TODOS.md', 'notes/TODOS.md', 'TODOS.md'])
  })

  test('reads the shell command line of a tool that runs one for Claude', () => {
    // Arrange
    const calls: [string, Record<string, unknown>][] = [
      ['mcp__cua__space_bash', { command: 'echo x >> TODOS.md' }],
      ['mcp__shellwright__shell_send', { cmd: 'tee -a docs/todo.md' }],
      ['mcp__runner__execute', { script: "python3 -c \"open('TODO.md', 'a')\"" }],
    ]

    // Act
    const written = calls.map(([toolName, input]) => findMcpWrite(toolName, input))

    // Assert
    expect(written).toEqual(['TODOS.md', 'docs/todo.md', 'TODO.md'])
  })

  test('lets a tool that runs a shell command line through when the line does not write the file', () => {
    // Arrange
    const calls: [string, Record<string, unknown>][] = [
      ['mcp__cua__space_bash', { command: 'cat TODOS.md' }],
      ['mcp__runner__execute', { script: 'git rm TODOS.md' }],
    ]

    // Act
    const refusedCalls = calls.filter(([toolName, input]) => findMcpWrite(toolName, input) !== undefined)

    // Assert
    expect(refusedCalls).toEqual([])
  })

  test('refuses TODO.md as well as TODOS.md, in any letter case', () => {
    // Arrange
    const calls: [string, Record<string, unknown>][] = [
      ['mcp__serena__create_text_file', { relative_path: 'TODO.md', content: 'x' }],
      ['mcp__github__create_or_update_file', { path: 'docs/todo.md', content: 'x' }],
      ['mcp__obsidian__obsidian_put_content', { filepath: 'Todos.MD', content: 'x' }],
      [
        'mcp__github__push_files',
        { files: [{ path: 'src/index.ts', content: 'a' }, { path: 'ToDo.Md', content: 'b' }] },
      ],
    ]

    // Act
    const written = calls.map(([toolName, input]) => findMcpWrite(toolName, input))

    // Assert
    expect(written).toEqual(['TODO.md', 'docs/todo.md', 'Todos.MD', 'ToDo.Md'])
  })

  test('reads each spelling of a path field, and a list of paths under a plural field', () => {
    // Arrange
    const inputs: Record<string, unknown>[] = [
      { file_path: 'TODOS.md' },
      { filePath: 'TODOS.md' },
      { 'file-path': 'TODOS.md' },
      { filepath: 'TODOS.md' },
      { relativePath: 'TODOS.md' },
      { filename: 'TODOS.md' },
      { fileName: 'TODOS.md' },
      { target: 'TODOS.md' },
      { destination: 'TODOS.md' },
      { paths: ['README.md', 'TODOS.md'] },
      { options: { nested: { path: 'TODOS.md' } } },
    ]

    // Act
    const written = inputs.map(input => findMcpWrite('mcp__files__write_file', input))

    // Assert
    expect(written).toEqual([
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
      'TODOS.md',
    ])
  })

  test('refuses a tool whose name says nothing about reading, or whose server name has such a word', () => {
    // Arrange
    const calls: [string, Record<string, unknown>][] = [
      ['mcp__files__write', { path: 'TODOS.md' }],
      ['mcp__search__write_file', { path: 'TODOS.md' }],
      ['mcp__get_things__save', { path: 'TODOS.md' }],
    ]

    // Act
    const written = calls.map(([toolName, input]) => findMcpWrite(toolName, input))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', 'TODOS.md'])
  })
})

describe('an MCP tool that does not write a protected file', () => {
  test('lets the tools that read, list, search, find, view, show, describe or query a file through', () => {
    // Arrange
    const toolNames = [
      'mcp__github__get_file_contents',
      'mcp__serena__read_file',
      'mcp__serena__list_dir',
      'mcp__serena__find_file',
      'mcp__serena__search_for_pattern',
      'mcp__obsidian__obsidian_get_file_contents',
      'mcp__obsidian__obsidian_list_files_in_dir',
      'mcp__obsidian__obsidian_simple_search',
      'mcp__files__view_file',
      'mcp__files__show_file',
      'mcp__files__describe_file',
      'mcp__files__queryFile',
      'mcp__files__readFile',
    ]

    // Act
    const refusedToolNames = toolNames.filter(toolName => findMcpWrite(toolName, { path: 'TODOS.md' }) !== undefined)

    // Assert
    expect(refusedToolNames).toEqual([])
  })

  test('lets the tools that delete a file through, which is how an existing TODOS.md is migrated away', () => {
    // Arrange
    const toolNames = ['mcp__obsidian__obsidian_delete_file', 'mcp__files__remove_file', 'mcp__files__deleteFile']

    // Act
    const refusedToolNames = toolNames.filter(toolName => findMcpWrite(toolName, { filepath: 'TODOS.md', path: 'TODOS.md' }) !== undefined)

    // Assert
    expect(refusedToolNames).toEqual([])
  })

  test('lets a write of a file that only contains the name inside another word through', () => {
    // Arrange
    const calls: [string, Record<string, unknown>][] = [
      ['mcp__serena__create_text_file', { relative_path: 'MY_TODOS.md.bak', content: 'x' }],
      ['mcp__github__create_or_update_file', { path: 'TODOS.md.bak', content: 'x' }],
      ['mcp__github__push_files', { files: [{ path: 'docs/TODOS.mdx', content: 'x' }] }],
      ['mcp__serena__create_text_file', { relative_path: 'docs/TODOS.md/notes.txt', content: 'x' }],
      ['mcp__serena__create_text_file', { relative_path: 'README.md', content: 'x' }],
    ]

    // Act
    const refusedCalls = calls.filter(([toolName, input]) => findMcpWrite(toolName, input) !== undefined)

    // Assert
    expect(refusedCalls).toEqual([])
  })

  test('lets a write through that only has the name in a field that is not a path', () => {
    // Arrange
    const calls: [string, Record<string, unknown>][] = [
      ['mcp__serena__create_text_file', { relative_path: 'notes.md', content: 'Move TODOS.md to issues' }],
      ['mcp__github__create_or_update_file', { path: 'notes.md', message: 'Delete TODOS.md', content: 'TODOS.md' }],
      ['mcp__github__create_issue', { title: 'TODOS.md', body: 'Move TODOS.md items here' }],
      ['mcp__github__push_files', { message: 'TODOS.md', files: [{ path: 'notes.md', content: 'TODOS.md' }] }],
    ]

    // Act
    const refusedCalls = calls.filter(([toolName, input]) => findMcpWrite(toolName, input) !== undefined)

    // Assert
    expect(refusedCalls).toEqual([])
  })

  test('lets a call with no path field, or whose path is not text, through', () => {
    // Arrange
    const inputs: Record<string, unknown>[] = [
      {},
      { path: 42 },
      { path: null },
      { path: { size: 'TODOS.md' } },
      { files: [{ content: 'TODOS.md' }] },
    ]

    // Act
    const written = inputs.map(input => findMcpWrite('mcp__files__write_file', input))

    // Assert
    expect(written).toEqual([undefined, undefined, undefined, undefined, undefined])
  })

  test('does not read an input nested deeper than the limit, and does not fail on one', () => {
    // Arrange
    const input = { a: { b: { c: { d: { e: { f: { g: { h: { i: { j: { k: { l: { m: { n: { o: { p: { q: { path: 'TODOS.md' } } } } } } } } } } } } } } } } } }

    // Act
    const written = findMcpWrite('mcp__files__write_file', input)

    // Assert
    expect(written).toBeUndefined()
  })
})
