import { describe, expect, test } from 'claude-code/testing'

import { parseRemoteUrl } from '../hooks/utils/parseRemoteUrl'

describe('parseRemoteUrl', () => {
  test('a password or token in an HTTPS remote never reaches the opened address', () => {
    // Arrange
    const remoteUrl = 'https://someone:example-token@github.example.com/acme/shop.git'

    // Act
    const location = parseRemoteUrl(remoteUrl)

    // Assert
    expect(location).toEqual({
      webProtocol: 'https:',
      host: 'github.example.com',
      repositoryPath: 'acme/shop',
      sshDestination: null,
    })
  })

  test('an HTTPS remote without .git or with a trailing slash opens the same page', () => {
    // Arrange
    const withoutSuffix = 'https://github.com/acme/shop'
    const withTrailingSlash = 'https://github.com/acme/shop.git/'

    // Act
    const locations = [parseRemoteUrl(withoutSuffix), parseRemoteUrl(withTrailingSlash)]

    // Assert
    expect(locations).toEqual([
      { webProtocol: 'https:', host: 'github.com', repositoryPath: 'acme/shop', sshDestination: null },
      { webProtocol: 'https:', host: 'github.com', repositoryPath: 'acme/shop', sshDestination: null },
    ])
  })

  test('a repository whose name has a dot keeps its whole name', () => {
    // Arrange
    const remoteUrl = 'git@github.com:acme/acme.github.io.git'

    // Act
    const location = parseRemoteUrl(remoteUrl)

    // Assert
    expect(location).toEqual({
      webProtocol: 'https:',
      host: 'github.com',
      repositoryPath: 'acme/acme.github.io',
      sshDestination: 'git@github.com',
    })
  })

  test('the port of an ssh:// remote is dropped, the port of a self-hosted HTTP server is kept', () => {
    // Arrange
    const sshRemote = 'ssh://git@github.example.com:2222/acme/shop.git'
    const httpRemote = 'http://localhost:3000/acme/shop.git'

    // Act
    const locations = [parseRemoteUrl(sshRemote), parseRemoteUrl(httpRemote)]

    // Assert
    expect(locations).toEqual([
      { webProtocol: 'https:', host: 'github.example.com', repositoryPath: 'acme/shop', sshDestination: 'git@github.example.com' },
      { webProtocol: 'http:', host: 'localhost:3000', repositoryPath: 'acme/shop', sshDestination: null },
    ])
  })

  test('a remote with no web page (a folder, a file: URL, a bare name) opens nothing', () => {
    // Arrange
    const folder = '/Users/me/backup/app.git'
    const folderWithColon = './backup:old/app.git'
    const fileUrl = 'file:///Users/me/backup/app.git'
    const bareName = 'backup'

    // Act
    const locations = [
      parseRemoteUrl(folder),
      parseRemoteUrl(folderWithColon),
      parseRemoteUrl(fileUrl),
      parseRemoteUrl(bareName),
    ]

    // Assert
    expect(locations).toEqual([null, null, null, null])
  })
})
