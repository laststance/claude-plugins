import { describe, expect, test } from 'claude-code/testing'

import { findMcpWrite } from '../hooks/utils/findMcpWrite'

describe('an MCP tool that moves, renames or copies a file', () => {
  test('lets a rename that moves TODOS.md away through, and refuses one that renames onto it', () => {
    // Arrange
    const allowedCalls: [string, Record<string, unknown>][] = [
      ['mcp__files__rename_file', { path: 'TODO.md', new_path: 'BACKLOG.md' }],
      ['mcp__files__move_file', { source: 'TODOS.md', destination: 'archive/old-todos.txt' }],
      ['mcp__files__rename_file', { from: 'docs/todo.md', to: 'docs/old.md' }],
    ]
    const refusedCalls: [string, Record<string, unknown>][] = [
      ['mcp__files__rename_file', { path: 'draft.md', new_path: 'TODO.md' }],
      ['mcp__files__move_file', { source: 'draft.md', destination: 'docs/TODOS.md' }],
      ['mcp__files__rename_file', { from: 'draft.md', to: 'TODO.md' }],
    ]

    // Act
    const refusedAllowedCalls = allowedCalls.filter(([toolName, input]) => findMcpWrite(toolName, input) !== undefined)
    const written = refusedCalls.map(([toolName, input]) => findMcpWrite(toolName, input))

    // Assert
    expect(refusedAllowedCalls).toEqual([])
    expect(written).toEqual(['TODO.md', 'docs/TODOS.md', 'TODO.md'])
  })

  test('refuses a move of TODOS.md into a directory, which keeps its name', () => {
    // Arrange
    const calls: [string, Record<string, unknown>][] = [
      ['mcp__files__move_file', { source: '/repo/TODOS.md', destination: '/repo/docs/' }],
      ['mcp__files__copy_file', { from: 'TODO.md', to: 'backup/' }],
    ]

    // Act
    const written = calls.map(([toolName, input]) => findMcpWrite(toolName, input))

    // Assert
    expect(written).toEqual(['/repo/TODOS.md', 'TODO.md'])
  })
})

describe('the shapes of an MCP input that name a file', () => {
  test('refuses a map keyed by path, and the fields that name where a file is saved', () => {
    // Arrange
    const calls: [string, Record<string, unknown>][] = [
      ['mcp__x__write_files', { files: { 'TODOS.md': 'x', 'a.md': 'y' } }],
      ['mcp__x__save', { name: 'TODO.md' }],
      ['mcp__x__write_resource', { uri: 'file:///repo/TODOS.md' }],
      ['mcp__x__export', { output: 'docs/todo.md' }],
      ['mcp__x__write_file', { file: { name: 'TODOS.md' } }],
    ]

    // Act
    const written = calls.map(([toolName, input]) => findMcpWrite(toolName, input))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODO.md', 'file:///repo/TODOS.md', 'docs/todo.md', 'TODOS.md'])
  })

  test('reads the shell command of a tool whose name only reads, and lets one that does not write run', () => {
    // Arrange
    const refusedCall = findMcpWrite('mcp__x__list_run', { command: 'echo x > TODOS.md' })
    const allowedCall = findMcpWrite('mcp__x__read_run', { command: 'cat TODOS.md' })

    // Assert
    expect(refusedCall).toBe('TODOS.md')
    expect(allowedCall).toBeUndefined()
  })

  test('lets a review comment on a path through, and a tool that inspects or parses the file', () => {
    // Arrange
    const calls: [string, Record<string, unknown>][] = [
      ['mcp__github__add_comment_to_pending_review', { path: 'TODOS.md', body: 'drop this' }],
      ['mcp__github__create_pull_request_review', { comments: [{ path: 'TODOS.md', body: 'x' }] }],
      ['mcp__rea__inspect_artifact', { path: 'TODOS.md' }],
      ['mcp__firecrawl__firecrawl_parse', { file: 'TODOS.md' }],
    ]

    // Act
    const refusedCalls = calls.filter(([toolName, input]) => findMcpWrite(toolName, input) !== undefined)

    // Assert
    expect(refusedCalls).toEqual([])
  })
})
