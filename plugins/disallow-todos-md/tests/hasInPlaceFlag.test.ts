import { describe, expect, test } from 'claude-code/testing'

import { hasInPlaceFlag } from '../hooks/utils/hasInPlaceFlag'

describe('hasInPlaceFlag', () => {
  test('finds the in-place flag of sed in each spelling', () => {
    // Arrange
    const argumentLists = [
      ['-i', 's/a/b/', 'f'],
      ['-i', '', 's/a/b/', 'f'],
      ['-i.bak', 's/a/b/', 'f'],
      ['-ni', '1d', 'f'],
      ['-E', '-i', 's/a/b/', 'f'],
      ['--in-place', 's/a/b/', 'f'],
      ['--in-place=.bak', 's/a/b/', 'f'],
      ['-s', '-i', 's/a/b/', 'f'],
    ]

    // Act
    const results = argumentLists.map(argumentWords => hasInPlaceFlag('sed', argumentWords))

    // Assert
    expect(results).toEqual([true, true, true, true, true, true, true, true])
  })

  test('does not find it in a sed that only prints, even when the script has an i in it', () => {
    // Arrange
    const argumentLists = [
      ['-n', '1,5p', 'f'],
      ['s/i/x/', 'f'],
      ['-e', 's/i/x/', 'f'],
      ['-ne', 's/i/x/p', 'f'],
      ['-E', 's/(a|i)/x/', 'f'],
      ['--expression=s/i/x/', 'f'],
    ]

    // Act
    const results = argumentLists.map(argumentWords => hasInPlaceFlag('sed', argumentWords))

    // Assert
    expect(results).toEqual([false, false, false, false, false, false])
  })

  test('finds the in-place flag of perl and ruby, alone or in a cluster', () => {
    // Arrange
    const argumentLists = [
      ['-pi', '-e', 's/a/b/', 'f'],
      ['-i', '-pe', 's/a/b/', 'f'],
      ['-i.bak', '-pe', 's/a/b/', 'f'],
      ['-pi.bak', '-e', 's/a/b/', 'f'],
      ['-0pi', '-e', 's/a/b/', 'f'],
      ['-lpi', '-e', 's/a/b/', 'f'],
    ]

    // Act
    const perlResults = argumentLists.map(argumentWords => hasInPlaceFlag('perl', argumentWords))
    const rubyResults = argumentLists.map(argumentWords => hasInPlaceFlag('ruby', argumentWords))

    // Assert
    expect(perlResults).toEqual([true, true, true, true, true, true])
    expect(rubyResults).toEqual([true, true, true, true, true, true])
  })

  test('does not read the i of a module name or of the code as the in-place flag', () => {
    // Arrange
    const argumentLists = [
      ['-Mstrict', '-e', '1'],
      ['-MList::Util=sum', '-e', '1'],
      ['-ne', 'print', 'f'],
      ['-e', 'print "i"', 'f'],
      ['-I/usr/lib/ruby', '-e', '1'],
    ]

    // Act
    const results = argumentLists.map(argumentWords => hasInPlaceFlag('perl', argumentWords))

    // Assert
    expect(results).toEqual([false, false, false, false, false])
  })

  test('finds awk in-place editing by -i inplace, and nothing else', () => {
    // Arrange
    const argumentLists = [
      ['-i', 'inplace', '{ print }', 'f'],
      ['-iinplace', '{ print }', 'f'],
      ['--include=inplace', '{ print }', 'f'],
      ['--include', 'inplace', '{ print }', 'f'],
      ['{ print }', 'f'],
      ['-i', 'other', '{ print }', 'f'],
    ]

    // Act
    const awkResults = argumentLists.map(argumentWords => hasInPlaceFlag('awk', argumentWords))
    const gawkResults = argumentLists.map(argumentWords => hasInPlaceFlag('gawk', argumentWords))

    // Assert
    expect(awkResults).toEqual([true, true, true, true, false, false])
    expect(gawkResults).toEqual([true, true, true, true, false, false])
  })

  test('stops reading flags at --', () => {
    // Arrange
    const argumentWords = ['--', '-i', 'f']

    // Act
    const result = hasInPlaceFlag('sed', argumentWords)

    // Assert
    expect(result).toBe(false)
  })

  test('finds nothing for a program that has no in-place flag', () => {
    // Arrange
    const argumentWords = ['-i', 'f']

    // Act
    const result = hasInPlaceFlag('grep', argumentWords)

    // Assert
    expect(result).toBe(false)
  })
})
