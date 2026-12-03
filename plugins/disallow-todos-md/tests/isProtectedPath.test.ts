import { describe, expect, test } from 'claude-code/testing'

import { isProtectedPath } from '../hooks/utils/isProtectedPath'

describe('isProtectedPath', () => {
  test('protects TODOS.md and TODO.md', () => {
    // Arrange
    const paths = ['TODOS.md', 'TODO.md']

    // Act
    const results = paths.map(path => isProtectedPath(path))

    // Assert
    expect(results).toEqual([true, true])
  })

  test('protects the name in any letter case', () => {
    // Arrange
    const paths = ['todos.md', 'Todos.Md', 'TODOS.MD', 'todo.md', 'ToDo.mD']

    // Act
    const results = paths.map(path => isProtectedPath(path))

    // Assert
    expect(results).toEqual([true, true, true, true, true])
  })

  test('protects the name in any directory, with / or \\ as the separator', () => {
    // Arrange
    const paths = ['./TODOS.md', '/repo/docs/TODO.md', '../../todos.md', '~/work/TODOS.md', 'C:\\repo\\TODOS.md', 'docs\\todo.md']

    // Act
    const results = paths.map(path => isProtectedPath(path))

    // Assert
    expect(results).toEqual([true, true, true, true, true, true])
  })

  test('ignores the blanks around a path', () => {
    // Arrange
    const path = '  TODOS.md\n'

    // Act
    const result = isProtectedPath(path)

    // Assert
    expect(result).toBe(true)
  })

  test('does not protect a name that only contains it inside another word', () => {
    // Arrange
    const paths = [
      'MY_TODOS.md.bak',
      'MY_TODOS.md',
      'my-todo.md',
      'TODOS.md.bak',
      'TODOS.md~',
      'TODOS.mdx',
      'TODOS.markdown',
      '.TODOS.md',
      'TODOS',
      'TODO',
      'TODOS.txt',
      'TODOS.md.swp',
    ]

    // Act
    const protectedPaths = paths.filter(path => isProtectedPath(path))

    // Assert
    expect(protectedPaths).toEqual([])
  })

  test('does not protect a directory path, or an empty one', () => {
    // Arrange
    const paths = ['docs/TODOS.md/', 'TODOS.md\\', '', '/']

    // Act
    const protectedPaths = paths.filter(path => isProtectedPath(path))

    // Assert
    expect(protectedPaths).toEqual([])
  })

  test('protects the spellings of the name that Windows treats as the same file', () => {
    // Arrange
    const paths = ['/repo/TODOS.md.', '/repo/TODOS.md. .', 'C:\\repo\\TODO.md::$DATA', 'docs/todo.md::$data.', 'TODOS.md ']

    // Act
    const protectedPaths = paths.filter(path => isProtectedPath(path))

    // Assert
    expect(protectedPaths).toEqual(paths)
  })

  test('reads a name that is a million dots in time proportional to its length', () => {
    // Arrange
    const path = `docs/TODOS.md${'.'.repeat(1_000_000)}x`

    // Act
    // gstack-timing-ok: a single pass over the name; the bound below is the contract
    const startedAt = performance.now()
    const isProtected = isProtectedPath(path)
    const elapsedMs = performance.now() - startedAt

    // Assert
    expect(isProtected).toBe(false)
    expect(elapsedMs).toBeLessThan(1000)
  })
})
