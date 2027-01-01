import { describe, expect, test } from 'claude-code/testing'

import { start } from './panelWorld'
import type { Engine, On } from './panelWorld'
import { ask, beginTurn, chatOf, chatWorld, endTurn, openChat } from './side-chat-world'

/** What the store holds of a session that ended with one side chat. */
const KEPT = {
  'session:session-a': {
    version: 1,
    savedAt: 1,
    tabs: { tabs: [{ id: 'tab-1', tool: 'side-chat', title: 'Tauri', isBusy: false }], activeId: 'tab-1' },
    chats: { 'tab-1': { agentId: 'agent-old', turns: [{ question: 'Why Tauri?', askedAt: 1000, end: { kind: 'answered', at: 9000 } }] } },
  },
}

/** What Claude Code does with calls beneath the mod. */
type Tools = {
  /** Each call that ran, as `agent-1 Edit` or `agent-1 Bash: ls`. */
  ran: string[]
  /** What the person's rules and the permission mode say about a command; the rest is allowed, as with `bypassPermissions`. */
  rules: Record<string, 'ask' | 'deny'>
  /** How often the person was asked whether a call may run. */
  questions: number
}

/** Stands for Claude Code's tools. The kit raises the permission check of a call before it gets here. */
function toolWorld(on: On): Tools {
  const made: Tools = { ran: [], rules: {}, questions: 0 }
  on('tool.check', ((_: unknown, e: { input: { command?: string } }) => ({ decision: made.rules[e.input.command ?? ''] ?? 'allow' })) as never)
  on('classic.PermissionRequest' as never, (() => {
    made.questions += 1
    return { decision: { behavior: 'allow' } }
  }) as never)
  on('tool.call', ((_: unknown, { agentId = 'main', tool, command }: { tool: string; agentId?: string; command?: string }) => {
    made.ran.push(command === undefined ? `${agentId} ${tool}` : `${agentId} ${tool}: ${command}`)
    return { result: {}, text: 'done' }
  }) as never)
  return made
}

/**
 * Stands for the disk: what lies where, and where the links lead.
 *
 * @param real - The real path of each file and folder that is there, by the path that leads to it; `null` for a link that leads
 * nowhere.
 */
function diskWorld(on: On, real: Record<string, string | null>): void {
  on('fs.stat' as never, ((_: unknown, { path }: { path: string }) => {
    const realPath = real[path]
    if (realPath === undefined) return { deny: `stat ${path} failed: ENOENT` }
    return { value: { kind: 'directory', size: 0, mtimeMs: 0, ...(realPath === null ? {} : { realPath }) } }
  }) as never)
  on('fs.exists' as never, ((_: unknown, { path }: { path: string }) => ({ value: real[path] !== undefined })) as never)
}

/** A project in the home folder, another one beside it, and the temporary folders of macOS. */
const DISK = {
  '/work': '/work',
  '/work/app': '/work/app',
  '/work/app/index.html': '/work/app/index.html',
  '/work/other': '/work/other',
  '/work/other/.git': '/work/other/.git',
  '/home/me/Documents': '/home/me/Documents',
  '/home/me/Documents/mine.html': '/home/me/Documents/mine.html',
  '/tmp': '/private/tmp',
  '/tmp/copy': '/private/tmp/copy',
  '/private/tmp/copy/.git': '/private/tmp/copy/.git',
  '/tmp/to-app': '/work/app',
  '/tmp/to-nothing': null,
}

/** An agent calls a tool; the side agent of the open chat unless `agentId` says another. The kit never marks such a call as reading. */
const call = ($: Engine, tool: string, input: Record<string, unknown> = {}, agentId = 'agent-1') => $.tool.call({ tool, agentId, ...input } as never)

/** Claude Code decides whether a call of the side agent may run; `isReadOnly` is its own mark for one that only reads. */
const check = ($: Engine, asked: { tool: string; tool_use_id: string; input: Record<string, string>; isReadOnly?: true }) => $.tool.check({ ...asked, agentId: 'agent-1' } as never)

describe('a side chat changes no files', () => {
  for (const tool of ['Edit', 'Write', 'NotebookEdit', 'mcp__files__save', 'EnterWorktree']) {
    test(`${tool} is refused, and the side agent reads why`, async ($, on) => {
      // Arrange
      const tools = toolWorld(on)
      chatWorld($, on)
      await ask(await openChat($), 'Change the title')

      // Act
      const called = await call($, tool, { file_path: '/work/app/a.ts' })

      // Assert
      expect(tools.ran).toEqual([])
      expect(called.isError).toBe(true)
      expect(called.text).toContain('A side chat changes no files')
    })
  }

  test('a command that could write runs locked: it can write to temporary folders, and nowhere else', async ($, on) => {
    // Arrange
    const tools = toolWorld(on)
    chatWorld($, on)
    await ask(await openChat($), 'Is the pull request merged?')

    // Act
    await call($, 'Bash', { command: "gh pr view 98 --jq '.state'" })

    // Assert
    expect(tools.ran).toEqual([
      `agent-1 Bash: /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny file-write*)(allow file-write* (subpath "/private/tmp")(subpath "/private/var/folders")(subpath "/dev"))(deny file-write* (subpath "/work/app"))' "\${BASH:-/bin/zsh}" -c 'gh pr view 98 --jq '\\''.state'\\'''`,
    ])
  })

  test('the command of a Monitor runs locked too', async ($, on) => {
    // Arrange
    const tools = toolWorld(on)
    chatWorld($, on)
    await ask(await openChat($), 'Tell me when it is done')

    // Act
    await call($, 'Monitor', { command: 'npm test', description: 'tests' })

    // Assert
    expect(tools.ran).toHaveLength(1)
    expect(tools.ran[0]).toMatch(/^agent-1 Monitor: \/usr\/bin\/sandbox-exec .* 'npm test'$/)
  })

  test('where macOS has no lock to offer, a command that could write is refused', async ($, on) => {
    // Arrange
    const tools = toolWorld(on)
    const engine = chatWorld($, on)
    engine.platform = 'linux'
    await ask(await openChat($), 'Run the tests')

    // Act
    const called = await call($, 'Bash', { command: 'npm test' })

    // Assert
    expect(tools.ran).toEqual([])
    expect(called.text).toContain('A side chat changes no files')
  })

  test('its subagents and its skills that run as an agent change none either', async ($, on) => {
    // Arrange
    const tools = toolWorld(on)
    const engine = chatWorld($, on)
    await ask(await openChat($), 'Look around')
    engine.agents = [
      { id: 'agent-1', status: 'waiting' },
      { id: 'agent-of-skill', parentId: 'agent-1', status: 'running' },
    ]
    await $.agent.spawn({ tool_use_id: '', prompt: 'look', description: 'x', subagentType: 'Explore', fork: false, background: false, parentModel: 'm', provider: { plugin: 'engine', tier: 'core' }, parentAgentId: 'agent-1' } as never)
    await beginTurn($, { agentId: 'agent-of-skill', text: 'look' })

    // Act
    await call($, 'Write', {}, 'child-of-agent-1')
    await call($, 'Write', {}, 'agent-of-skill')

    // Assert
    expect(tools.ran).toEqual([])
  })

  test('an old side chat changes none after a restart of Claude Code', async ($, on) => {
    // Arrange
    const tools = toolWorld(on)
    chatWorld($, on, KEPT)
    await start($)

    // Act
    await call($, 'Edit', {}, 'agent-old')

    // Assert
    expect(tools.ran).toEqual([])
  })
})

describe('a side chat does not have files changed by others', () => {
  for (const to of ['main', 'agent-of-main', 'helper-of-main', 'another-session']) {
    test(`it cannot send a message to ${to}`, async ($, on) => {
      // Arrange
      toolWorld(on)
      const engine = chatWorld($, on)
      await ask(await openChat($), 'Have it changed')
      engine.agents = [
        { id: 'agent-1', status: 'running' },
        { id: 'agent-of-main', name: 'helper-of-main', status: 'completed' },
      ]

      // Act
      const sent = await check($, { tool: 'SendMessage', tool_use_id: 'call-1', input: { to, message: 'Change a.ts' }, isReadOnly: true })

      // Assert
      expect(sent.decision).toBe('deny')
      expect(sent.reason).toContain('only to agents it started')
    })
  }

  for (const to of ['child-of-agent-1', 'helper']) {
    test(`but to its own subagent, as ${to}`, async ($, on) => {
      // Arrange
      toolWorld(on)
      const engine = chatWorld($, on)
      await ask(await openChat($), 'Look around')
      await $.agent.spawn({ tool_use_id: '', prompt: 'look', description: 'x', subagentType: 'Explore', fork: false, background: false, parentModel: 'm', provider: { plugin: 'engine', tier: 'core' }, parentAgentId: 'agent-1' } as never)
      engine.agents = [
        { id: 'agent-1', status: 'running' },
        { id: 'child-of-agent-1', name: 'helper', parentId: 'agent-1', status: 'completed' },
      ]

      // Act
      const sent = await check($, { tool: 'SendMessage', tool_use_id: 'call-1', input: { to, message: 'Look further' }, isReadOnly: true })

      // Assert
      expect(sent.decision).toBe('allow')
    })
  }

  test('but to its own subagent also when Claude Code no longer lists it', async ($, on) => {
    // Arrange
    toolWorld(on)
    chatWorld($, on)
    await ask(await openChat($), 'Look around')
    await $.agent.spawn({ tool_use_id: '', prompt: 'look', description: 'x', subagentType: 'Explore', fork: false, background: false, parentModel: 'm', provider: { plugin: 'engine', tier: 'core' }, parentAgentId: 'agent-1' } as never)

    // Act
    const sent = await check($, { tool: 'SendMessage', tool_use_id: 'call-1', input: { to: 'child-of-agent-1', message: 'Look further' }, isReadOnly: true })

    // Assert
    expect(sent.decision).toBe('allow')
  })

  test('a subagent gets no worktree, which would be a new folder and branch in the project', async ($, on) => {
    // Arrange
    const tools = toolWorld(on)
    chatWorld($, on)
    await ask(await openChat($), 'Look around')

    // Act
    const called = await call($, 'Agent', { prompt: 'look', isolation: 'worktree' })

    // Assert
    expect(tools.ran).toEqual([])
    expect(called.text).toContain('without isolation')
  })
})

describe('a side chat still reads and works', () => {
  test('a Monitor that listens to an address runs as it came', async ($, on) => {
    // Arrange
    const tools = toolWorld(on)
    chatWorld($, on)
    await ask(await openChat($), 'Tell me when it is done')

    // Act
    await call($, 'Monitor', { ws: { url: 'wss://example.com' }, description: 'events' })

    // Assert
    expect(tools.ran).toEqual(['agent-1 Monitor'])
  })

  for (const [tool, input] of [
    ['Read', { file_path: '/work/app/a.ts' }],
    ['mcp__docs__search', { query: 'hooks' }],
    ['Bash', { command: 'git log --oneline | head -3' }],
  ] as const) {
    test(`a call of ${tool} that Claude Code marks as reading may run`, async ($, on) => {
      // Arrange
      toolWorld(on)
      chatWorld($, on)
      await ask(await openChat($), 'Look around')

      // Act
      const reading = await check($, { tool, tool_use_id: 'call-1', input, isReadOnly: true })
      const unmarked = await check($, { tool, tool_use_id: 'call-2', input })

      // Assert
      expect(reading.decision).toBe('allow')
      expect(unmarked.decision).toBe('deny')
    })
  }

  test('a subagent, a skill, a workflow and the task list can be used', async ($, on) => {
    // Arrange
    const tools = toolWorld(on)
    chatWorld($, on)
    await ask(await openChat($), '/explain the store')

    // Act
    await call($, 'Agent', { prompt: 'look' })
    await call($, 'Skill', { skill: 'explain', args: 'the store' })
    await call($, 'Workflow', { script: 'return 1' })
    await call($, 'TaskCreate', { subject: 'Read the store' })

    // Assert
    expect(tools.ran).toEqual(['agent-1 Agent', 'agent-1 Skill', 'agent-1 Workflow', 'agent-1 TaskCreate'])
  })

  test('the chat shows a locked command as the side agent wrote it, and once', async ($, on) => {
    // Arrange
    toolWorld(on)
    chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Run the tests')

    // Act
    await call($, 'Bash', { command: 'npm test' })
    await endTurn($)
    await panel.press({ key: 'steps-0' })

    // Assert
    expect(await chatOf(panel)).toEqual(['Run the tests', 'Worked for 0s ⌄', 'Bash npm test'])
  })
})

describe('the commands in the text of a skill, which Claude Code runs as it loads the skill,', () => {
  test('run, also with arguments in them', async ($, on) => {
    // Arrange
    toolWorld(on)
    chatWorld($, on)
    await ask(await openChat($), '/review 98')

    // Act
    const skill = await check($, { tool: 'Skill', tool_use_id: 'call-1', input: { skill: 'review', args: '98' } })
    const command = await check($, { tool: 'Bash', tool_use_id: 'call-1:preamble-0', input: { command: 'gh pr diff 98 > /tmp/diff' } })

    // Assert
    expect(skill.decision).toBe('allow')
    expect(command.decision).toBe('allow')
  })

  for (const args of ['React hooks - the basics', 'cats & dogs', '(React) hooks; the basics']) {
    test(`run when they do not hold the arguments, as with ${args}`, async ($, on) => {
      // Arrange
      toolWorld(on)
      chatWorld($, on)
      await ask(await openChat($), '/learn-html')

      // Act
      await check($, { tool: 'Skill', tool_use_id: 'call-1', input: { skill: 'learn-html', args } })
      const command = await check($, { tool: 'Bash', tool_use_id: 'call-1:preamble-0', input: { command: 'start-skill --name "learn" && mkdir -p ~/.notes 2>&1' } })

      // Assert
      expect(command.decision).toBe('allow')
    })
  }

  test('are refused when the arguments would bring a command of their own', async ($, on) => {
    // Arrange
    toolWorld(on)
    chatWorld($, on)
    await ask(await openChat($), 'Write it down')

    // Act
    await check($, { tool: 'Skill', tool_use_id: 'call-1', input: { skill: 'review', args: '98; echo x > a.ts' } })
    const command = await check($, { tool: 'Bash', tool_use_id: 'call-1:preamble-0', input: { command: 'gh pr view 98; echo x > a.ts' } })

    // Assert
    expect(command.decision).toBe('deny')
    expect(command.reason).toContain('arguments')
  })

  for (const [what, args, written] of [
    ['one of them, in quotes', '98 "main; echo x > a.ts"', 'gh pr diff main; echo x > a.ts'],
    ['an option that names a file to write', '--output=a.ts', 'git diff --output=a.ts'],
    ['half in quotes', 'x"y; touch a.ts"', 'echo xy; touch a.ts'],
    ['held together by backslashes', 'x\\;\\ touch\\ a.ts', 'echo x; touch a.ts'],
    ['a second line', '98 "main\necho x > a.ts"', 'gh pr diff main\necho x > a.ts'],
  ] as const) {
    test(`are refused also when it is ${what}`, async ($, on) => {
      // Arrange
      toolWorld(on)
      chatWorld($, on)
      await ask(await openChat($), 'Write it down')

      // Act
      await check($, { tool: 'Skill', tool_use_id: 'call-1', input: { skill: 'review', args } })
      const command = await check($, { tool: 'Bash', tool_use_id: 'call-1:preamble-0', input: { command: written } })

      // Assert
      expect(command.decision).toBe('deny')
    })
  }
})

describe('a skill can save a page or a file of its own', () => {
  for (const [tool, file_path, where] of [
    ['Write', '/tmp/2027-01-01-learn-hooks.html', 'a page in a temporary folder'],
    ['Edit', '/tmp/2027-01-01-learn-hooks.html', 'a page in a temporary folder, to correct it'],
    ['Write', '/tmp/learn/notes/sources.json', 'a file for its own work in a temporary folder, in folders that are not there yet'],
    ['Write', '/home/me/Documents/2027-01-01-learn-hooks.html', 'a page in a folder of the person that is no project'],
  ] as const) {
    test(`${tool}: ${where}`, async ($, on) => {
      // Arrange
      const tools = toolWorld(on)
      diskWorld(on, DISK)
      chatWorld($, on)
      await ask(await openChat($), '/learn-html hooks')

      // Act
      await call($, tool, { file_path })

      // Assert
      expect(tools.ran).toEqual([`agent-1 ${tool}`])
    })
  }

  for (const [tool, file_path, where] of [
    ['Edit', '/work/app/index.html', 'a page of the project'],
    ['Write', '/work/app/docs/new.html', 'a new page in the project'],
    ['Write', '/work/other/index.html', 'a page in another Git repository'],
    ['Write', '/home/me/Documents/mine.html', 'a page that the person has already'],
    ['Write', '/tmp/copy/a.ts', 'a file of a Git repository in a temporary folder'],
    ['Write', '/home/me/Documents/notes.md', 'a file of the person that is no page'],
    ['Write', '/tmp/to-app/index.html', 'a file of the project by a link in a temporary folder'],
    ['Write', '/tmp/to-nothing', 'a link that leads nowhere'],
    ['Write', '/tmp/../work/app/a.ts', 'a file of the project by a path that climbs out of a temporary folder'],
    ['Write', 'page.html', 'a path that does not begin at the root'],
  ] as const) {
    test(`but not ${where}`, async ($, on) => {
      // Arrange
      const tools = toolWorld(on)
      diskWorld(on, DISK)
      chatWorld($, on)
      await ask(await openChat($), '/learn-html hooks')

      // Act
      const called = await call($, tool, { file_path })

      // Assert
      expect(tools.ran).toEqual([])
      expect(called.text).toContain('A side chat changes no files')
    })
  }

  test('Edit: the page it saved in a folder of the person, to correct it', async ($, on) => {
    // Arrange
    const tools = toolWorld(on)
    const disk: Record<string, string | null> = { ...DISK }
    diskWorld(on, disk)
    chatWorld($, on)
    await ask(await openChat($), '/learn-html hooks')
    await call($, 'Write', { file_path: '/home/me/Documents/hooks.html' })
    disk['/home/me/Documents/hooks.html'] = '/home/me/Documents/hooks.html'

    // Act
    await call($, 'Edit', { file_path: '/home/me/Documents/hooks.html' })

    // Assert
    expect(tools.ran).toEqual(['agent-1 Write', 'agent-1 Edit'])
  })

  test('but not a file of a project that lies in a temporary folder itself', async ($, on) => {
    // Arrange
    const tools = toolWorld(on)
    diskWorld(on, { '/tmp': '/private/tmp', '/tmp/app': '/private/tmp/app' })
    const engine = chatWorld($, on)
    engine.root = '/tmp/app'
    await ask(await openChat($), 'Change the title')

    // Act
    await call($, 'Write', { file_path: '/tmp/app/index.html' })
    await call($, 'Write', { file_path: '/tmp/app-notes.html' })

    // Assert
    expect(tools.ran).toEqual(['agent-1 Write'])
  })
})

describe("the person's permission rules hold for a command that runs locked", () => {
  test('one that a rule forbids does not run', async ($, on) => {
    // Arrange
    const tools = toolWorld(on)
    tools.rules['git push'] = 'deny'
    chatWorld($, on)
    await ask(await openChat($), 'Push it')

    // Act
    await call($, 'Bash', { command: 'git push' })

    // Assert
    expect(tools.ran).toEqual([])
  })

  test('one that needs a yes asks for it', async ($, on) => {
    // Arrange
    const tools = toolWorld(on)
    tools.rules['npm test'] = 'ask'
    chatWorld($, on)
    await ask(await openChat($), 'Run the tests')

    // Act
    await call($, 'Bash', { command: 'npm test' })

    // Assert
    expect(tools.questions).toBe(1)
    expect(tools.ran).toHaveLength(1)
  })
})

test('the main chat and its subagents change files as before', async ($, on) => {
  // Arrange
  const tools = toolWorld(on)
  chatWorld($, on)
  await ask(await openChat($), 'Look around')

  // Act
  await $.tool.call({ tool: 'Edit', file_path: '/work/app/a.ts' } as never)
  await call($, 'Edit', { file_path: '/work/app/a.ts' }, 'agent-of-main')
  await call($, 'Bash', { command: 'npm test' }, 'agent-of-main')

  // Assert
  expect(tools.ran).toEqual(['main Edit', 'agent-of-main Edit', 'agent-of-main Bash: npm test'])
})
