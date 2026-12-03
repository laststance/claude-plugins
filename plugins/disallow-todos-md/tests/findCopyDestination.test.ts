import { describe, expect, test } from 'claude-code/testing'

import { findCopyDestination } from '../hooks/utils/findCopyDestination'

describe('findCopyDestination', () => {
  test('refuses a file copied, moved or linked onto the name', () => {
    // Arrange
    const calls: [string, string[]][] = [
      ['cp', ['notes.md', 'TODOS.md']],
      ['mv', ['notes.md', './TODOS.md']],
      ['ln', ['-s', 'notes.md', 'TODOS.md']],
      ['install', ['-m', '644', 'notes.md', 'docs/todo.md']],
    ]

    // Act
    const written = calls.map(([commandName, argumentWords]) => findCopyDestination(commandName, argumentWords))

    // Assert
    expect(written).toEqual(['TODOS.md', './TODOS.md', 'TODOS.md', 'docs/todo.md'])
  })

  test('lets a file move away from the name, or be copied to another name', () => {
    // Arrange
    const calls: [string, string[]][] = [
      ['mv', ['TODOS.md', 'old-todos.md']],
      ['mv', ['TODOS.md', 'docs/backlog.md']],
      ['cp', ['TODOS.md', 'TODOS.md.bak']],
      ['cp', ['-p', 'TODOS.md', '/tmp/backup.md']],
    ]

    // Act
    const written = calls.map(([commandName, argumentWords]) => findCopyDestination(commandName, argumentWords))

    // Assert
    expect(written).toEqual([undefined, undefined, undefined, undefined])
  })

  test('names the source when a destination spelled as a directory gives the file its name', () => {
    // Arrange
    const calls: [string, string[]][] = [
      ['cp', ['/tmp/TODOS.md', '.']],
      ['cp', ['/tmp/TODOS.md', '..']],
      ['cp', ['/tmp/TODOS.md', 'docs/']],
      ['mv', ['TODOS.md', 'docs\\']],
    ]

    // Act
    const written = calls.map(([commandName, argumentWords]) => findCopyDestination(commandName, argumentWords))

    // Assert
    expect(written).toEqual(['/tmp/TODOS.md', '/tmp/TODOS.md', '/tmp/TODOS.md', 'TODOS.md'])
  })

  test('names the source when the sources land in a target directory given by flag', () => {
    // Arrange
    const calls: [string, string[]][] = [
      ['cp', ['-t', 'docs', '/tmp/TODOS.md']],
      ['cp', ['--target-directory=docs', '/tmp/TODOS.md']],
      ['mv', ['--target-directory', 'docs', 'a.md', 'TODO.md']],
    ]

    // Act
    const written = calls.map(([commandName, argumentWords]) => findCopyDestination(commandName, argumentWords))

    // Assert
    expect(written).toEqual(['/tmp/TODOS.md', '/tmp/TODOS.md', 'TODO.md'])
  })

  test('judges several sources by their own names, since the destination is a directory', () => {
    // Arrange
    const calls: [string, string[]][] = [
      ['cp', ['a.md', 'TODOS.md', 'b.md', 'docs']],
      ['cp', ['a.md', 'b.md', 'TODOS.md']],
    ]

    // Act
    const written = calls.map(([commandName, argumentWords]) => findCopyDestination(commandName, argumentWords))

    // Assert
    expect(written).toEqual(['TODOS.md', undefined])
  })

  test('links a single operand into the working directory under its own name', () => {
    // Arrange
    const calls: [string, string[]][] = [
      ['ln', ['-s', '../TODOS.md']],
      ['ln', ['-s', '../README.md']],
    ]

    // Act
    const written = calls.map(([commandName, argumentWords]) => findCopyDestination(commandName, argumentWords))

    // Assert
    expect(written).toEqual(['../TODOS.md', undefined])
  })

  test('lets a link point at the file, and install -d make a directory', () => {
    // Arrange
    const calls: [string, string[]][] = [
      ['ln', ['-s', 'TODOS.md', 'latest.md']],
      ['install', ['-d', 'docs/TODOS.md']],
    ]

    // Act
    const written = calls.map(([commandName, argumentWords]) => findCopyDestination(commandName, argumentWords))

    // Assert
    expect(written).toEqual([undefined, undefined])
  })

  test('does not read the value of a flag as the destination', () => {
    // Arrange
    const calls: [string, string[]][] = [
      ['cp', ['-S', 'TODOS.md', 'a.md', 'b.md']],
      ['install', ['-o', 'TODOS.md', 'a.md', 'b.md']],
    ]

    // Act
    const written = calls.map(([commandName, argumentWords]) => findCopyDestination(commandName, argumentWords))

    // Assert
    expect(written).toEqual([undefined, undefined])
  })

  test('reads the PowerShell parameters that name the destination', () => {
    // Arrange
    const calls: [string, string[]][] = [
      ['move-item', ['-Path', 'notes.md', '-Destination', 'TODOS.md']],
      ['rename-item', ['-Path', 'notes.md', '-NewName', 'TODOS.md']],
      ['rename-item', ['-Path', 'TODOS.md', '-NewName', 'BACKLOG.md']],
      ['copy-item', ['-Path', 'TODOS.md', '-Destination', 'docs\\']],
    ]

    // Act
    const written = calls.map(([commandName, argumentWords]) => findCopyDestination(commandName, argumentWords))

    // Assert
    expect(written).toEqual(['TODOS.md', 'TODOS.md', undefined, 'TODOS.md'])
  })

  test('returns nothing when there is no destination', () => {
    // Arrange
    const calls: [string, string[]][] = [
      ['cp', []],
      ['cp', ['TODOS.md']],
      ['mv', ['-f']],
    ]

    // Act
    const written = calls.map(([commandName, argumentWords]) => findCopyDestination(commandName, argumentWords))

    // Assert
    expect(written).toEqual([undefined, undefined, undefined])
  })
})
