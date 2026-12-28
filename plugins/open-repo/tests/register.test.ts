import { describe, expect, test } from 'claude-code/testing'

describe('register', () => {
  test('the typeahead offers /repo, and it runs without waiting for the turn to end', async ($, on) => {
    // Arrange
    const registeredCommands: { name: string; immediate?: true }[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => {
      registeredCommands.push({ name: e.name, immediate: e.immediate })
      return { value: { command: e.name } }
    })

    // Act
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Assert
    expect(registeredCommands).toEqual([{ name: 'repo', immediate: true }])
  })

  test('/repo opens the GitHub page of an HTTPS clone, says so in a toast and leaves nothing for the model to read', async ($, on) => {
    // Arrange
    const startedArgv: (readonly string[])[] = []
    const toastTexts: string[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('session.root', () => ({ value: '/Users/me/work/app' }))
    on('ui.toast', (_, e) => {
      toastTexts.push(e.text)
      return { value: undefined }
    })
    on('process.run', (_, e) => {
      startedArgv.push(e.argv)
      // Only git's answer is read; `open` prints nothing
      const stdout = e.argv[0] === 'git' ? 'https://github.com/laststance/claude-plugins.git\n' : ''
      return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const result = await $.command.run({
      command: 'repo',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(startedArgv).toEqual([
      ['git', '-C', '/Users/me/work/app', 'remote', 'get-url', 'origin'],
      ['open', 'https://github.com/laststance/claude-plugins'],
    ])
    expect(toastTexts).toEqual(['Opened https://github.com/laststance/claude-plugins'])
    // Either one would put `/repo` in the next request
    expect(result.text).toBeUndefined()
    expect(result.context).toBeUndefined()
  })

  test('/repo opens the GitHub page of an SSH clone', async ($, on) => {
    // Arrange
    const startedArgv: (readonly string[])[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('session.root', () => ({ value: '/Users/me/work/app' }))
    on('process.run', (_, e) => {
      startedArgv.push(e.argv)
      // Only git's answer is read; `open` prints nothing
      const stdout = e.argv[0] === 'git' ? 'git@github.com:laststance/claude-plugins.git\n' : ''
      return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'repo',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(startedArgv).toEqual([
      ['git', '-C', '/Users/me/work/app', 'remote', 'get-url', 'origin'],
      ['open', 'https://github.com/laststance/claude-plugins'],
    ])
  })

  test('/repo opens github.com when the clone uses a host alias from ~/.ssh/config', async ($, on) => {
    // Arrange
    const startedArgv: (readonly string[])[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('session.root', () => ({ value: '/Users/me/work/app' }))
    on('process.run', (_, e) => {
      startedArgv.push(e.argv)
      // git names the remote, ssh the host behind it
      const stdoutOf: Record<string, string> = {
        git: 'git@github-work:acme/shop.git\n',
        ssh: 'host github-work\nuser git\nhostname github.com\nport 22\n',
      }
      const stdout = stdoutOf[e.argv[0] ?? ''] ?? ''
      return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'repo',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(startedArgv).toEqual([
      ['git', '-C', '/Users/me/work/app', 'remote', 'get-url', 'origin'],
      ['ssh', '-G', '--', 'git@github-work'],
      ['open', 'https://github.com/acme/shop'],
    ])
  })

  test('/repo opens github.com when SSH goes through ssh.github.com', async ($, on) => {
    // Arrange
    const openedAddresses: (string | undefined)[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('session.root', () => ({ value: '/Users/me/work/app' }))
    on('process.run', (_, e) => {
      // The address the browser would get
      if (e.argv[0] === 'open') openedAddresses.push(e.argv[1])
      // git names the remote, ssh the host behind it
      const stdoutOf: Record<string, string> = {
        git: 'ssh://git@ssh.github.com:443/acme/shop.git\n',
        ssh: 'host ssh.github.com\nhostname ssh.github.com\nport 22\n',
      }
      const stdout = stdoutOf[e.argv[0] ?? ''] ?? ''
      return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'repo',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(openedAddresses).toEqual(['https://github.com/acme/shop'])
  })

  test('/repo still opens the page of an SSH clone when ssh cannot start', async ($, on) => {
    // Arrange
    const openedAddresses: (string | undefined)[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('session.root', () => ({ value: '/Users/me/work/app' }))
    on('process.run', (_, e) => {
      // A refusal rejects the mod's $.process.run, as a missing program does
      if (e.argv[0] === 'ssh') return { deny: 'ssh: command not found' }
      // The address the browser would get
      if (e.argv[0] === 'open') openedAddresses.push(e.argv[1])
      // Only git's answer is read; `open` prints nothing
      const stdout = e.argv[0] === 'git' ? 'git@github.example.com:acme/shop.git\n' : ''
      return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'repo',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(openedAddresses).toEqual(['https://github.example.com/acme/shop'])
  })

  test('a project with no origin remote shows a toast with the reason and opens no browser', async ($, on) => {
    // Arrange
    const toastTexts: string[] = []
    const startedPrograms: (string | undefined)[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('session.root', () => ({ value: '/Users/me/work/app' }))
    on('process.run', (_, e) => {
      startedPrograms.push(e.argv[0])
      return {
        value: {
          exitCode: 2,
          stdout: '',
          stderr: "error: No such remote 'origin'\n",
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    })
    on('ui.toast', (_, e) => {
      toastTexts.push(e.text)
      return { value: undefined }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    const result = await $.command.run({
      command: 'repo',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(startedPrograms).toEqual(['git'])
    expect(toastTexts).toEqual([
      "Could not open the repository: error: No such remote 'origin'",
    ])
    expect(result.text).toBeUndefined()
    expect(result.context).toBeUndefined()
  })

  test('an origin that is a local folder shows a toast and opens no browser', async ($, on) => {
    // Arrange
    const toastTexts: string[] = []
    const startedPrograms: (string | undefined)[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('session.root', () => ({ value: '/Users/me/work/app' }))
    on('process.run', (_, e) => {
      startedPrograms.push(e.argv[0])
      return {
        value: {
          exitCode: 0,
          stdout: '/Users/me/backup/app.git\n',
          stderr: '',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    })
    on('ui.toast', (_, e) => {
      toastTexts.push(e.text)
      return { value: undefined }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'repo',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(startedPrograms).toEqual(['git'])
    expect(toastTexts).toEqual([
      'Could not open the repository: its origin remote has no web page',
    ])
  })

  test('a browser that does not open shows a toast instead of failing silently', async ($, on) => {
    // Arrange
    const toastTexts: string[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => ({ value: { command: e.name } }))
    on('session.root', () => ({ value: '/Users/me/work/app' }))
    on('process.run', (_, e) => {
      // A refusal rejects the mod's $.process.run, as a launch that never starts does
      if (e.argv[0] === 'open') return { deny: 'open timed out after 15000 ms' }
      return {
        value: {
          exitCode: 0,
          stdout: 'https://github.com/acme/shop.git\n',
          stderr: '',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    })
    on('ui.toast', (_, e) => {
      toastTexts.push(e.text)
      return { value: undefined }
    })
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Act
    await $.command.run({
      command: 'repo',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })

    // Assert
    expect(toastTexts).toEqual([
      'Could not open the repository: open-repo: $.process.run: open timed out after 15000 ms',
    ])
  })
})
