import { describe, expect, test } from 'claude-code/testing'

import { commandIndexOf } from '../hooks/utils/commandIndexOf'

describe('commandIndexOf', () => {
  test('finds the program when nothing leads up to it', () => {
    // Arrange
    const words = ['tee', '-a', 'TODOS.md']

    // Act
    const index = commandIndexOf(words)

    // Assert
    expect(index).toBe(0)
  })

  test('skips assignments and keywords in front of the program', () => {
    // Arrange
    const wordLists = [
      ['FOO=1', 'BAR=2', 'tee', 'x'],
      ['then', 'tee', 'x'],
      ['!', 'tee', 'x'],
      ['do', 'FOO=1', 'tee', 'x'],
      ['{', 'tee', 'x'],
    ]

    // Act
    const indexes = wordLists.map(words => commandIndexOf(words))

    // Assert
    expect(indexes).toEqual([2, 1, 1, 2, 1])
  })

  test('skips a wrapper with its flags, the values of its flags and its assignments', () => {
    // Arrange
    const wordLists = [
      ['sudo', 'tee', 'x'],
      ['sudo', '-u', 'root', 'tee', 'x'],
      ['sudo', '-E', '--', 'tee', 'x'],
      ['env', '-i', 'FOO=1', 'tee', 'x'],
      ['env', '-u', 'HOME', 'tee', 'x'],
      ['nohup', 'tee', 'x'],
      ['nice', '-n', '5', 'tee', 'x'],
      ['xargs', '-I', '{}', '-P', '4', 'tee', 'x'],
      ['xargs', '-I{}', 'tee', 'x'],
      ['/usr/bin/sudo', 'tee', 'x'],
    ]

    // Act
    const indexes = wordLists.map(words => commandIndexOf(words))

    // Assert
    expect(indexes).toEqual([1, 3, 3, 3, 3, 1, 3, 5, 2, 1])
  })

  test('skips the duration that timeout is given', () => {
    // Arrange
    const wordLists = [
      ['timeout', '5', 'tee', 'x'],
      ['timeout', '-s', 'KILL', '1.5m', 'tee', 'x'],
      ['timeout', '--', '10s', 'tee', 'x'],
    ]

    // Act
    const indexes = wordLists.map(words => commandIndexOf(words))

    // Assert
    expect(indexes).toEqual([2, 4, 3])
  })

  test('follows a wrapper that runs another wrapper', () => {
    // Arrange
    const words = ['sudo', 'env', 'FOO=1', 'timeout', '5', 'nohup', 'tee', 'x']

    // Act
    const index = commandIndexOf(words)

    // Assert
    expect(index).toBe(6)
  })

  test('finds no program in a command that is only assignments or keywords', () => {
    // Arrange
    const wordLists = [['FOO=1'], ['then'], ['sudo'], ['sudo', '-u', 'root'], []]

    // Act
    const indexes = wordLists.map(words => commandIndexOf(words))

    // Assert
    expect(indexes).toEqual([-1, -1, -1, -1, -1])
  })
})
