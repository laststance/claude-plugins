import { describe, expect, test } from 'claude-code/testing'

import type { PermissionCall, Rights } from '../hooks/types'
import { isAllowed } from '../hooks/utils/isAllowed'
import { refusalOf } from '../hooks/utils/refusalOf'
import { refusedTitle } from '../hooks/utils/refusedTitle'

/** What each refusal case is called, and the request a worker makes in it. */
type RefusedCase = readonly [name: string, call: PermissionCall]

describe('what every worker may do', () => {
  test('a shell command in the sandbox runs, a slow one too', () => {
    // Arrange
    const quickCommand: PermissionCall = { name: 'run_command', title: 'ls', rawInput: { CommandLine: 'ls', WaitMsBeforeAsync: 5000, toolSummary: 'List files' } }
    const slowCommand: PermissionCall = { name: 'run_command', title: 'sleep 14', rawInput: { CommandLine: 'sleep 14', NotificationTimeoutSeconds: 30 } }

    // Act
    const answers = [isAllowed(quickCommand, {}), isAllowed(slowCommand, {})]

    // Assert
    expect(answers).toEqual([true, true])
  })

  const refusedCases: readonly RefusedCase[] = [
    ['a command outside the sandbox', { name: 'run_command', title: 'ls', rawInput: { CommandLine: 'ls', BypassSandbox: true } }],
    ['a command with a key a later agy adds', { name: 'run_command', title: 'ls', rawInput: { CommandLine: 'ls', Unsandboxed: true } }],
    ['a file change', { name: 'write_file', kind: 'edit', title: 'File a.txt', rawInput: { Path: '/work/a.txt' }, locations: [{ path: '/work/a.txt' }] }],
    ["a tool of the person's own MCP servers", { name: 'call_mcp_tool', title: 'MCP Tool send_mail', rawInput: { ServerName: 'mail', ToolName: 'send_mail' } }],
    ['a kind of action nobody has seen yet', { kind: 'other', title: 'new' }],
  ]
  // One test for each way a worker that only reads could change something
  for (const [name, call] of refusedCases) {
    test(`a worker that only reads does not get ${name}`, () => {
      // Arrange
      const readerRights: Rights = {}

      // Act
      const answer = isAllowed(call, readerRights)

      // Assert
      expect(answer).toBe(false)
    })
  }
})

describe('what a write worker may do', () => {
  const editOf = (path: string, location = path): PermissionCall => ({
    name: 'edit_file',
    kind: 'edit',
    title: 'File',
    rawInput: { Path: path, Target: 'a', Replacement: 'b' },
    locations: [{ path: location }],
  })

  test('it changes a file inside its worktree', () => {
    // Arrange
    const rights: Rights = { worktree: { path: '/work/app/.claude/worktrees/swarm-agy-x', branch: 'swarm-agy/x', links: ['docs/shared'] } }

    // Act
    const answer = isAllowed(editOf('/work/app/.claude/worktrees/swarm-agy-x/src/a.ts'), rights)

    // Assert
    expect(answer).toBe(true)
  })

  const refusedCases: readonly RefusedCase[] = [
    ['in the main working tree', editOf('/work/app/src/a.ts')],
    ['through ".."', editOf('/work/app/.claude/worktrees/swarm-agy-x/../../../src/a.ts')],
    ['in a folder whose name begins like its own', editOf('/work/app/.claude/worktrees/swarm-agy-x-other/a.ts')],
    ["in git's own files", editOf('/work/app/.claude/worktrees/swarm-agy-x/.git')],
    ["in git's own files, written in capitals", editOf('/work/app/.claude/worktrees/swarm-agy-x/.GIT/config')],
    ['through a link that may lead outside', editOf('/work/app/.claude/worktrees/swarm-agy-x/docs/shared/a.md')],
    ['through that link in capitals, which macOS takes for the same', editOf('/work/app/.claude/worktrees/swarm-agy-x/Docs/Shared/a.md')],
    ['through a link whose accent is written as two characters', editOf('/work/app/.claude/worktrees/swarm-agy-x/cafe\u0301/a.md')],
    ['that names two different files', editOf('/work/app/.claude/worktrees/swarm-agy-x/a.ts', '/etc/hosts')],
    ['that names no file', { name: 'edit_file', kind: 'edit', title: 'File', rawInput: {} }],
  ]
  // One test for each way out of the worktree
  for (const [name, call] of refusedCases) {
    test(`it gets no change ${name}`, () => {
      // Arrange
      const rights: Rights = { worktree: { path: '/work/app/.claude/worktrees/swarm-agy-x', branch: 'swarm-agy/x', links: ['docs/shared', 'caf\u00e9'] } }

      // Act
      const answer = isAllowed(call, rights)

      // Assert
      expect(answer).toBe(false)
    })
  }
})

describe('what a browser worker may do', () => {
  const browserCall = (ToolName: string, Arguments: object, ServerName = 'swarm-browser'): PermissionCall => ({
    name: 'call_mcp_tool',
    title: `MCP Tool ${ToolName}`,
    rawInput: { ServerName, ToolName, Arguments },
  })

  test('it opens the address in its brief, looks at it and acts on it', () => {
    // Arrange
    const rights: Rights = { browserBrief: 'Explore http://localhost:3000. Report bugs.' }
    const calls = [
      browserCall('new_page', { url: 'http://localhost:3000/cart?item=1' }),
      browserCall('click', { uid: '4_2' }),
      browserCall('take_screenshot', { fullPage: true }),
      browserCall('navigate_page', { type: 'reload' }),
    ]

    // Act
    const answers = calls.map(call => isAllowed(call, rights))

    // Assert
    expect(answers).toEqual([true, true, true, true])
  })

  const refusedCases: readonly RefusedCase[] = [
    ['an address the brief does not name', browserCall('new_page', { url: 'https://evil.example/' })],
    ['another port of the same host', browserCall('new_page', { url: 'http://localhost:30001/' })],
    ['a file of the machine', browserCall('navigate_page', { url: 'file:///etc/hosts' })],
    ['a screenshot saved to a file', browserCall('take_screenshot', { filePath: '/Users/me/.zshrc' })],
    ['an audit that writes its report into a folder', browserCall('lighthouse_audit', { outputDirPath: '/work/app' })],
    ['a response saved to a file', browserCall('get_network_request', { reqid: 1, responseFilePath: '/work/app/a.ts' })],
    ['a file of the machine as an upload', browserCall('upload_file', { uid: '1', filePaths: ['/Users/me/.ssh/id'] })],
    ['a tool a later version may add', browserCall('write_anything', {})],
    ["the person's own browser server", browserCall('new_page', { url: 'http://localhost:3000' }, 'chrome-devtools')],
  ]
  // One test for each way a page could make the browser do more than the brief
  for (const [name, call] of refusedCases) {
    test(`it does not get ${name}`, () => {
      // Arrange
      const rights: Rights = { browserBrief: 'Explore http://localhost:3000. Report bugs.' }

      // Act
      const answer = isAllowed(call, rights)

      // Assert
      expect(answer).toBe(false)
    })
  }

  test('the report names the address it did not get', () => {
    // Arrange
    const call = browserCall('new_page', { url: 'https://evil.example/' })

    // Act
    const title = refusedTitle(call)

    // Assert
    expect(title).toBe('MCP Tool new_page (https://evil.example/)')
  })

  test('a worker that did not ask for a browser does not get one by naming it', () => {
    // Arrange
    const call = browserCall('new_page', { url: 'http://localhost:3000' })

    // Act
    const answer = isAllowed(call, {})

    // Assert
    expect(answer).toBe(false)
  })
})

describe('which workers start', () => {
  test('a good request starts', () => {
    // Arrange
    const request = { name: 'scout-auth', prompt: 'Find the routes.' }

    // Act
    const refusal = refusalOf(request, [], 6)

    // Assert
    expect(refusal).toBe(undefined)
  })

  const refusedRequests = [
    ['a name that is a path', { name: '../x', prompt: 'Read.' }, 6, 'a name is 1 to 32 of a-z, 0-9 and "-", and starts with a letter'],
    ['the name that means every worker', { name: 'all', prompt: 'Read.' }, 6, '"all" is what stop calls every worker'],
    ['a name in use', { name: 'scout', prompt: 'Read.' }, 6, 'a worker of that name is alive; use send, or stop it first'],
    ['an empty brief', { name: 'reader', prompt: ' ' }, 6, 'the prompt is empty'],
    ['a Claude model, which draws on another quota', { name: 'reader', prompt: 'Read.', model: 'claude-opus-5-5' }, 6, 'only gemini-* models run here'],
    ['one more than there are places', { name: 'reader', prompt: 'Read.' }, 0, 'no free place; stop a worker you no longer need'],
  ] as const
  // One test for each reason Claude can read
  for (const [name, request, freePlaces, reason] of refusedRequests) {
    test(`${name} is refused with the reason`, () => {
      // Arrange
      const takenNames = ['scout']

      // Act
      const refusal = refusalOf(request, takenNames, freePlaces)

      // Assert
      expect(refusal).toBe(reason)
    })
  }
})
