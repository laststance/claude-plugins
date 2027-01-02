import { describe, expect, test } from 'claude-code/testing'

import { readTurns } from '../hooks/side-chat/readTurns'
import { mountPanel, start, typeCommand } from './panelWorld'
import type { Engine, On } from './panelWorld'
import { answer, ask, beginTurn, chatOf, chatWorld, compact, endTurn, fieldOf, openChat, stream, typeText } from './side-chat-world'
import type { RecordedMessage } from './side-chat-world'

const TABS = { tabs: [{ id: 'tab-1', tool: 'side-chat', title: 'Tauri', isBusy: false }], activeId: 'tab-1' }

const said = (text: string) => ({ type: 'text', text })
/** A later question, as Claude Code puts it into the agent's record. */
const coordinator = (text: string) => said(`The coordinator sent a message while you were working:\n${text}\n\nAddress this before completing your current task.`)

/** How the record of a side agent begins: the call that started it, and the first question under Claude Code's rules for forks. */
const opening = (question: string): RecordedMessage[] => [
  { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_0', name: 'Agent', input: { subagent_type: 'fork' } }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_0', content: '' }, said(`<fork-boilerplate>\nYou are a worker fork.\n</fork-boilerplate>\n\nYour directive: The rules above …\n\n${question}`)] },
]

/** Comes back to a session whose side chat was kept with these questions, and opens the panel. */
const comeBack = async ($: Engine, on: On, turns: unknown, record?: RecordedMessage[]) => {
  const engine = chatWorld($, on, { 'session:session-a': { version: 1, savedAt: 1, tabs: TABS, chats: { 'tab-1': { agentId: 'agent-old', turns } } } })
  if (record !== undefined) engine.records.set('agent-old', record)
  await start($)
  await typeCommand($)
  return { engine, panel: await mountPanel($) }
}

describe('a side chat after a restart of Claude Code', () => {
  test('shows its questions, answers and steps, and none of the words Claude Code says to the agent', async ($, on) => {
    // Arrange
    const kept = [
      { question: 'Why Tauri?', askedAt: 1000, end: { kind: 'answered', at: 9000 } },
      { question: 'Run the tests\nin both folders', askedAt: 10_000, end: { kind: 'answered', at: 78_000 } },
      { question: null, askedAt: 80_000, end: { kind: 'answered', at: 81_000 } },
    ]
    const record: RecordedMessage[] = [
      ...opening('Why Tauri?'),
      { role: 'assistant', content: [said('It is small.')] },
      { role: 'user', content: [said('<system-reminder>\nYou can use skills.\n</system-reminder>'), coordinator('Run the tests\nin both folders')] },
      { role: 'assistant', content: [said('They start.'), { type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'pnpm test' } }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'running' }] },
      { role: 'assistant', content: [said('They run.')] },
      { role: 'user', content: [said('<system-reminder>\n[SYSTEM NOTIFICATION - NOT USER INPUT]\n<task-notification>\n<status>completed</status>\n</task-notification>\n</system-reminder>')] },
      { role: 'assistant', content: [said('They are green.')] },
    ]

    // Act
    const { panel } = await comeBack($, on, kept, record)

    // Assert
    expect(await chatOf(panel)).toEqual([
      'Why Tauri?',
      'Worked for 8s',
      'It is small.',
      'Copy',
      'Run the tests\nin both folders',
      'Worked for 1m 8s ›',
      'They start.\n\nThey run.',
      'Copy',
      'They are green.',
      'Copy',
    ])
  })

  test('shows a failure as it was, and the answer that Retry brought', async ($, on) => {
    // Arrange
    const kept = [
      { question: 'first', askedAt: 0, end: { kind: 'answered', at: 1000 } },
      { question: 'never sent', askedAt: 2000, end: { kind: 'failed', at: 2000, reason: 'No agent by that name.', isAsked: false } },
      { question: 'third', askedAt: 3000, end: { kind: 'failed', at: 4000, reason: 'API Error: 529 overloaded', isAsked: true } },
    ]
    const record: RecordedMessage[] = [
      ...opening('first'),
      { role: 'assistant', content: [said('API Error: 500 broken')] },
      { role: 'user', content: [coordinator('Answer my last question.')] },
      { role: 'assistant', content: [said('The answer.')] },
      { role: 'user', content: [coordinator('third')] },
      { role: 'assistant', content: [said('API Error: 529 overloaded')] },
    ]

    // Act
    const { engine, panel } = await comeBack($, on, kept, record)

    // Assert
    expect(await chatOf(panel)).toEqual([
      'first',
      'Worked for 1s',
      'The answer.',
      'Copy',
      'never sent',
      'Worked for 0s',
      'Failed: No agent by that name.',
      'third',
      'Worked for 1s',
      'Failed: API Error: 529 overloaded',
      'Retry',
    ])
    await panel.press({ key: 'retry-2' })
    expect(engine.sent).toEqual(['agent-old: Answer my last question.'])
  })

  for (const [name, between, replies] of [
    ['a command that ended after the failure', [['The command has ended.']], ['The command has ended.']],
    ['a command that ended after each of two failures', [['The first has ended.'], ['The second has ended.']], ['The first has ended.', 'The second has ended.']],
    ['a command that ended during the answer that failed, and one after it', [['Half an answer.', 'The command has ended.']], ['The command has ended.']],
  ] as const) {
    test(`shows the text about ${name}, which stands before the question since Retry moved that`, async ($, on) => {
      // Arrange: each failure is followed by notices with a text each, and then by Retry
      const notice: RecordedMessage = { role: 'user', content: [said('<system-reminder>\n<task-notification>\n<status>completed</status>\n</task-notification>\n</system-reminder>')] }
      const kept = [
        { question: 'first', askedAt: 0, end: { kind: 'answered', at: 1000 } },
        ...replies.map(() => ({ question: null, askedAt: 2000, end: { kind: 'answered', at: 3000 } })),
        { question: 'second', askedAt: 4000, end: { kind: 'answered', at: 5000 } },
      ]
      const record: RecordedMessage[] = [
        ...opening('first'),
        { role: 'assistant', content: [said('One.')] },
        { role: 'user', content: [coordinator('second')] },
        ...between.flatMap((texts): RecordedMessage[] => [
          { role: 'assistant', content: [said('API Error: 529 overloaded')] },
          ...texts.flatMap((text): RecordedMessage[] => [notice, { role: 'assistant', content: [said(text)] }]),
          { role: 'user', content: [coordinator('Answer my last question.')] },
        ]),
        { role: 'assistant', content: [said('Two.')] },
        notice,
        { role: 'assistant', content: [said('And a word on a command that ended meanwhile.')] },
      ]

      // Act
      const { panel } = await comeBack($, on, kept, record)

      // Assert
      expect(await chatOf(panel)).toEqual([
        ...['first', 'Worked for 1s', 'One.', 'Copy'],
        ...replies.flatMap(text => [text, 'Copy']),
        ...['second', 'Worked for 1s', 'Two.\n\nAnd a word on a command that ended meanwhile.', 'Copy'],
      ])
    })
  }

  test('tells the text of a command that ended before Retry from that of one that ended after the answer', () => {
    // Arrange: Retry moved the question behind the first of the two
    const end = { kind: 'answered', at: 1000 }
    const ended = { question: null, askedAt: 0, end }
    const notice = { role: 'user', content: [said('<task-notification>\n<status>completed</status>\n</task-notification>')] }
    const wrote = (text: string) => ({ role: 'assistant', content: [said(text)] })
    const record = [
      ...opening('first'),
      wrote('API Error: 529 overloaded'),
      notice,
      wrote('One command has ended.'),
      { role: 'user', content: [coordinator('Answer my last question.')] },
      wrote('The answer.'),
      notice,
      wrote('Another one has ended.'),
    ]

    // Act
    const turns = readTurns(record as never, [ended, { question: 'first', askedAt: 0, end }, ended] as never)

    // Assert
    expect(turns.map(({ answer: text }) => text)).toEqual(['One command has ended.', 'The answer.', 'Another one has ended.'])
  })

  test('leaves the text about a command that ended before the question, when two more ended until Retry', async ($, on) => {
    // Arrange
    const notice: RecordedMessage = { role: 'user', content: [said('<task-notification>\n<status>completed</status>\n</task-notification>')] }
    const assistant = (text: string): RecordedMessage => ({ role: 'assistant', content: [said(text)] })
    const answered = { kind: 'answered', at: 1000 }
    const kept = [
      { question: 'first', askedAt: 0, end: answered },
      { question: null, askedAt: 0, end: answered },
      { question: null, askedAt: 0, end: answered },
      { question: 'second', askedAt: 0, end: answered },
    ]
    const record: RecordedMessage[] = [
      ...[...opening('first'), assistant('One.'), notice, assistant('Ended before the question.'), { role: 'user' as const, content: [coordinator('second')] }],
      ...[notice, assistant('Ended during the answer that failed.'), notice, assistant('Ended after the failure.')],
      ...[{ role: 'user' as const, content: [coordinator('Answer my last question.')] }, assistant('Two.')],
    ]

    // Act
    const { panel } = await comeBack($, on, kept, record)

    // Assert
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 1s', 'One.', 'Copy', 'Ended before the question.', 'Copy', 'Ended after the failure.', 'Copy', 'second', 'Worked for 1s', 'Two.', 'Copy'])
  })

  test('gives the answer to the question that was asked, not to the same one that never reached the agent before', async ($, on) => {
    // Arrange
    const kept = [
      { question: 'first', askedAt: 0, end: { kind: 'answered', at: 1000 } },
      { question: 'Since when?', askedAt: 2000, end: { kind: 'failed', at: 2000, reason: 'No agent by that name.', isAsked: false } },
      { question: 'Since when?', askedAt: 3000, end: { kind: 'answered', at: 4000 } },
    ]
    const record: RecordedMessage[] = [
      ...opening('first'),
      { role: 'assistant', content: [said('One.')] },
      { role: 'user', content: [coordinator('Since when?')] },
      { role: 'assistant', content: [said('Since 2022.')] },
    ]

    // Act
    const { panel } = await comeBack($, on, kept, record)

    // Assert
    expect(await chatOf(panel)).toEqual([
      'first',
      'Worked for 1s',
      'One.',
      'Copy',
      'Since when?',
      'Worked for 0s',
      'Failed: No agent by that name.',
      'Since when?',
      'Worked for 1s',
      'Since 2022.',
      'Copy',
    ])
  })

  test('shows Stopped for a question that Claude Code was left during, and the next question goes to the same agent', async ($, on) => {
    // Arrange
    const kept = [{ question: 'Why Tauri?', askedAt: 1000, end: { kind: 'running', isStopping: false, isAsked: false } }]

    // Act
    const { engine, panel } = await comeBack($, on, kept, [...opening('Why Tauri?'), { role: 'assistant', content: [said('It is')] }])

    // Assert
    expect(await chatOf(panel)).toEqual(['Why Tauri?', 'Worked', 'It is', 'Stopped'])
    await ask(panel, 'Go on')
    expect(engine.sent).toEqual(['agent-old: Go on'])
    expect(engine.spawned).toEqual([])
  })

  test('says so when the agent cannot be read, and its field starts a new chat', async ($, on) => {
    // Arrange
    const { engine, panel } = await comeBack($, on, [{ question: 'Why Tauri?', askedAt: 1000, end: { kind: 'answered', at: 9000 } }])
    expect(await chatOf(panel)).toEqual(['This chat could not be read.'])

    // Act
    await ask(panel, 'Why Rust?')
    await answer($, 'It is fast.')

    // Assert
    expect(engine.spawned).toHaveLength(1)
    expect(await chatOf(panel)).toEqual(['Why Rust?', 'Worked for 0s', 'It is fast.', 'Copy'])
  })

  for (const [name, chats] of [
    ['nothing', undefined],
    ['a list', []],
    ['an agent that is a number', { 'tab-1': { agentId: 7, turns: [] } }],
    ['questions that are no list', { 'tab-1': { agentId: 'agent-old', turns: 'x' } }],
  ] as const) {
    test(`works when the store holds ${name} for its chats`, async ($, on) => {
      // Arrange
      chatWorld($, on, { 'session:session-a': { version: 1, savedAt: 1, tabs: TABS, chats } })
      await start($)
      await typeCommand($)

      // Act
      const panel = await mountPanel($)

      // Assert
      expect(await panel.find({ type: 'Text', text: 'Ask a follow-up here without interrupting the main chat' })).toBeDefined()
    })
  }

  test('leaves out a kept question of the wrong shape and shows the others', async ($, on) => {
    // Arrange
    const kept = [{ question: 7, askedAt: 0 }, null, { question: 'Why Tauri?', askedAt: 1000, end: { kind: 'answered', at: 9000 } }]

    // Act
    const { panel } = await comeBack($, on, kept, [...opening('Why Tauri?'), { role: 'assistant', content: [said('It is small.')] }])

    // Assert
    expect(await chatOf(panel)).toEqual(['Why Tauri?', 'Worked for 8s', 'It is small.', 'Copy'])
  })
})

describe('the field of a side chat after a restart of Claude Code', () => {
  for (const [name, kept, shown] of [
    ['what was typed', { draft: 'half a question' }, 'half a question'],
    ['nothing when the version before kept no draft', {}, ''],
    ['nothing when the kept draft is no text', { draft: 7 }, ''],
  ] as const) {
    test(`holds ${name}`, async ($, on) => {
      // Arrange
      const engine = chatWorld($, on, {
        'session:session-a': { version: 1, savedAt: 1, tabs: TABS, chats: { 'tab-1': { agentId: 'agent-old', turns: [{ question: 'Why Tauri?', askedAt: 1000, end: { kind: 'answered', at: 9000 } }], ...kept } } },
      })
      engine.records.set('agent-old', [...opening('Why Tauri?'), { role: 'assistant', content: [said('It is small.')] }])
      await start($)
      await typeCommand($)

      // Act
      const panel = await mountPanel($)

      // Assert
      expect((await fieldOf(panel)).text).toBe(shown)
      expect(await chatOf(panel)).toEqual(['Why Tauri?', 'Worked for 8s', 'It is small.', 'Copy'])
    })
  }
})

describe('what is kept of a side chat', () => {
  test('the questions, when they were asked and how each ended, but no answer: the agent has those', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    await engine.clock.advance(8000)
    await answer($, 'It is small.')
    await ask(panel, 'Since when?')
    await beginTurn($)
    await endTurn($, 'error')

    // Act
    await engine.clock.advance(1000)

    // Assert
    expect((engine.store.get('session:session-a') as { chats: unknown }).chats).toEqual({
      'tab-1': {
        agentId: 'agent-1',
        turns: [
          { question: 'Why Tauri?', askedAt: 1_800_000_000_000, end: { kind: 'answered', at: 1_800_000_008_000 } },
          { question: 'Since when?', askedAt: 1_800_000_008_000, end: { kind: 'failed', at: 1_800_000_008_000, reason: 'The request failed.', isAsked: true } },
        ],
        draft: '',
      },
    })
  })

  test('/clear keeps the chats of the old session, its running answer as stopped, and /resume brings them back', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'Why Tauri?')
    await engine.clock.advance(3000)
    engine.records.set('agent-1', [...opening('Why Tauri?'), { role: 'assistant', content: [said('It is')] }])

    // Act
    await engine.swap('clear', 'session-b')
    expect(engine.chats()).toEqual({})
    await engine.swap('resume', 'session-a')
    await panel.redraw()

    // Assert
    expect(await chatOf(panel)).toEqual(['Why Tauri?', 'Worked for 3s', 'It is', 'Stopped'])
  })

  /** Asks a question, lets a second and a third wait for its answer, and types on. */
  const typeAhead = async ($: Engine, on: On) => {
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    await ask(panel, 'second')
    await ask(panel, 'third')
    await typeText(panel, 'half a fourth')
    return { engine, panel }
  }

  test('the questions that wait, when Claude Code is left, as text for the field: in a later session none goes out by itself', async ($, on) => {
    // Arrange
    const { engine } = await typeAhead($, on)

    // Act
    await $.session.end({ reason: 'prompt_input_exit', sessionId: 'session-a', resume: {} } as never)

    // Assert
    expect((engine.store.get('session:session-a') as { chats: unknown }).chats).toMatchObject({
      'tab-1': { turns: [{ question: 'first' }], draft: 'second\nthird\nhalf a fourth' },
    })
  })

  test('/clear keeps the questions that wait and the text in the field, and after /resume all stand in the field, oldest first', async ($, on) => {
    // Arrange
    const { engine, panel } = await typeAhead($, on)
    engine.records.set('agent-1', opening('first'))

    // Act
    await engine.swap('clear', 'session-b')
    await engine.swap('resume', 'session-a')
    await panel.redraw()

    // Assert
    expect((await fieldOf(panel)).text).toBe('second\nthird\nhalf a fourth')
    expect(engine.sent).toEqual([])
    await panel.press({ key: 'send' })
    expect(engine.sent).toEqual(['agent-1: second\nthird\nhalf a fourth'])
  })

  test('a text typed in a chat without a question stands in its field again', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await typeText(panel, 'Why Tau')

    // Act
    await engine.swap('clear', 'session-b')
    await engine.swap('resume', 'session-a')
    await panel.redraw()

    // Assert
    expect((await fieldOf(panel)).text).toBe('Why Tau')
  })
})

describe('a side chat whose agent was compacted, after /clear and /resume', () => {
  /** How the record of a side agent begins after a compaction. */
  const SUMMARY: RecordedMessage = { role: 'user', content: [said('This session is being continued from a previous conversation that ran out of context.')] }
  const NOTICE: RecordedMessage = { role: 'user', content: [said('<task-notification>\n<status>completed</status>\n</task-notification>')] }

  /** Asks a question, and the side agent answers it. */
  const askAndAnswer = async ($: Engine, panel: Awaited<ReturnType<typeof openChat>>, question: string, text: string) => {
    await ask(panel, question)
    await beginTurn($)
    await answer($, text)
  }

  /** Goes to another session and comes back, where the agent is read from its record. */
  const clearAndResume = async (engine: ReturnType<typeof chatWorld>, panel: Awaited<ReturnType<typeof openChat>>, record: RecordedMessage[]) => {
    engine.records.set('agent-1', record)
    await engine.swap('clear', 'session-b')
    await engine.swap('resume', 'session-a')
    await panel.redraw()
  }

  test('shows the answers from before the compaction too, and those after it from the record', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await askAndAnswer($, panel, 'first', 'One.')
    await askAndAnswer($, panel, 'second', 'Two.')
    await ask(panel, 'third')
    await beginTurn($)
    await compact($)
    await answer($, 'Three.')

    // Act
    await clearAndResume(engine, panel, [SUMMARY, { role: 'assistant', content: [said('Two.')] }, { role: 'user', content: [coordinator('third')] }, { role: 'assistant', content: [said('Three, as the record has it.')] }])

    // Assert
    expect(await chatOf(panel)).toEqual([
      ...['first', 'Worked for 0s', 'One.', 'Copy'],
      ...['second', 'Worked for 0s', 'Two.', 'Copy'],
      ...['third', 'Worked for 0s', 'Three, as the record has it.', 'Copy'],
    ])
  })

  test('shows an answer whole during which the agent was compacted, and the text of a command that ended after it', async ($, on) => {
    // Arrange: the record begins within the answer, without its question
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await askAndAnswer($, panel, 'first', 'One.')
    await ask(panel, 'second')
    await beginTurn($)
    await stream($, ['I look first.'])
    await compact($)
    await answer($, 'It is two.')
    await beginTurn($, { text: '<task-notification>' })
    await answer($, 'The command has ended.')

    // Act
    await clearAndResume(engine, panel, [SUMMARY, { role: 'assistant', content: [said('It is two.')] }, NOTICE, { role: 'assistant', content: [said('The command has ended.')] }])

    // Assert
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'One.', 'Copy', 'second', 'Worked for 0s', 'I look first.\n\nIt is two.', 'Copy', 'The command has ended.', 'Copy'])
  })

  test('shows what an answer had when Claude Code was left during it, after a compaction in its middle', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await ask(panel, 'first')
    await beginTurn($)
    await stream($, ['I look first.'])
    await compact($)
    await stream($, ['Then I read.'])

    // Act
    await $.session.end({ reason: 'prompt_input_exit', sessionId: 'session-a', resume: {} } as never)
    const { chats } = engine.store.get('session:session-a') as { chats: Record<string, { turns: unknown }> }

    // Assert
    expect(chats['tab-1']?.turns).toMatchObject([{ question: 'first', answer: 'I look first.\n\nThen I read.' }])
  })

  test('gives each answer to its own question when the same words were asked before the compaction and after it', async ($, on) => {
    // Arrange: the record still has the end of what came before the compaction
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await askAndAnswer($, panel, 'go on', 'One.')
    await compact($)
    await askAndAnswer($, panel, 'go on', 'Two.')
    await askAndAnswer($, panel, 'go on', 'Three.')
    const exchange = (text: string): RecordedMessage[] => [
      { role: 'user', content: [coordinator('go on')] },
      { role: 'assistant', content: [said(text)] },
    ]

    // Act: the notice of a command that printed the same words asks nothing
    const notice: RecordedMessage = { role: 'user', content: [said('<task-notification>\n<summary>\ngo on\n</summary>\n</task-notification>')] }
    await clearAndResume(engine, panel, [SUMMARY, ...exchange('One.'), ...exchange('Two.'), ...exchange('Three.'), notice])

    // Assert
    expect(await chatOf(panel)).toEqual(['One.', 'Two.', 'Three.'].flatMap(text => ['go on', 'Worked for 0s', text, 'Copy']))
  })

  test('still shows them after a second /clear and /resume', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await askAndAnswer($, panel, 'first', 'One.')
    await compact($)

    // Act
    await clearAndResume(engine, panel, [SUMMARY])
    await clearAndResume(engine, panel, [SUMMARY])

    // Assert
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'One.', 'Copy'])
  })

  test('shows the answer that Retry brought when the question itself is no longer in the record', async ($, on) => {
    // Arrange: a compaction before the request that Retry sends
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await askAndAnswer($, panel, 'first', 'One.')
    await ask(panel, 'second')
    await beginTurn($)
    await endTurn($, 'error')
    await panel.press({ key: 'retry-1' })
    await beginTurn($)
    await compact($)
    await answer($, 'Two.')

    // Act
    await clearAndResume(engine, panel, [SUMMARY, { role: 'assistant', content: [said('One.')] }, { role: 'user', content: [coordinator('Answer my last question.')] }, { role: 'assistant', content: [said('Two.')] }])

    // Assert
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 0s', 'One.', 'Copy', 'second', 'Worked for 0s', 'Two.', 'Copy'])
  })

  test('tells a Retry of a question that is no longer in the record from one of a text without a question', async ($, on) => {
    // Arrange: first was answered before the compaction; a command that ended brought the turn after it
    const answered = { kind: 'answered', at: 1000 }
    const first = { question: 'first', askedAt: 0, end: answered, answer: 'One.' }
    const ended = { question: null, askedAt: 0, end: answered }
    const assistant = (text: string): RecordedMessage => ({ role: 'assistant', content: [said(text)] })
    const coordinated = (text: string): RecordedMessage => ({ role: 'user', content: [coordinator(text)] })
    const RETRY = coordinated('Answer my last question.')

    // Act
    const ofTheQuestion = readTurns([SUMMARY, NOTICE, assistant('The command has ended.'), RETRY, assistant('Two.')] as never, [first, ended, { question: 'second', askedAt: 0, end: answered }] as never)
    const ofTheText = readTurns([SUMMARY, NOTICE, RETRY, assistant('The command has ended.'), coordinated('second'), assistant('Two.')] as never, [first, ended, { question: 'second', askedAt: 0, end: answered }] as never)
    const whileAnotherIsAsked = readTurns([...opening('first'), RETRY, assistant('One.')] as never, [{ question: 'first', askedAt: 0, end: answered }, { question: 'second', askedAt: 0, end: { kind: 'running', isStopping: false, isAsked: false } }] as never)

    const undelivered = { question: 'never sent', askedAt: 0, end: { kind: 'failed', at: 0, reason: 'No agent by that name.', isAsked: false } }
    const beforeOneThatNeverArrived = readTurns([SUMMARY, NOTICE, RETRY, assistant('The command has ended.')] as never, [first, ended, undelivered] as never)

    const ofTheFirst = readTurns([SUMMARY, RETRY, assistant('One.')] as never, [{ question: 'first', askedAt: 0, end: answered }] as never)

    const withTheSameAskedAgain = readTurns([SUMMARY, RETRY, assistant('Two.'), coordinated('second'), assistant('Two again.')] as never, [first, { question: 'second', askedAt: 0, end: answered }, { question: 'second', askedAt: 0, end: answered }] as never)

    const afterAnotherReport = readTurns([SUMMARY, NOTICE, assistant('An old report.'), NOTICE, assistant('The command has ended.')] as never, [first, { ...ended, answer: 'An old report.' }, ended] as never)

    const whileItWrites = readTurns([SUMMARY, NOTICE, assistant('The command has ended.'), NOTICE, assistant('So has the other one.')] as never, [first, ended] as never)

    const looked: RecordedMessage[] = [
      { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'Read', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok' }] },
    ]
    const afterALook = readTurns([SUMMARY, NOTICE, ...looked, assistant('An old report.'), NOTICE, assistant('The command has ended.')] as never, [first, { ...ended, answer: 'An old report.' }, ended] as never)
    const inTheSameWords = readTurns([SUMMARY, NOTICE, assistant('Done.')] as never, [first, { ...ended, answer: 'Done.' }, ended] as never)

    // Assert
    expect(afterALook.map(({ answer: text, steps }) => `${text} ${steps.length}`)).toEqual(['One. 0', 'An old report. 0', 'The command has ended. 0'])
    expect(inTheSameWords.map(({ answer: text }) => text)).toEqual(['One.', 'Done.', 'Done.'])
    expect(whileItWrites.map(({ answer: text }) => text)).toEqual(['One.', 'The command has ended.\n\nSo has the other one.'])
    expect(afterAnotherReport.map(({ answer: text }) => text)).toEqual(['One.', 'An old report.', 'The command has ended.'])
    expect(withTheSameAskedAgain.map(({ answer: text }) => text)).toEqual(['One.', 'Two.', 'Two again.'])
    expect(ofTheFirst.map(({ answer: text }) => text)).toEqual(['One.'])
    expect(beforeOneThatNeverArrived.map(({ answer: text }) => text)).toEqual(['One.', 'The command has ended.', ''])
    expect(ofTheQuestion.map(({ answer: text }) => text)).toEqual(['One.', 'The command has ended.', 'Two.'])
    expect(ofTheText.map(({ answer: text }) => text)).toEqual(['One.', 'The command has ended.', 'Two.'])
    expect(whileAnotherIsAsked.map(({ answer: text }) => text)).toEqual(['One.', ''])
  })

  for (const [name, options] of [
    ['was only prepared', { trigger: 'precompute' }],
    ['was refused', { isRefused: true }],
  ] as const) {
    test(`keeps no answer when the compaction ${name}, since the record has them all`, async ($, on) => {
      // Arrange
      const engine = chatWorld($, on)
      const panel = await openChat($)
      await askAndAnswer($, panel, 'first', 'One.')

      // Act
      await compact($, options)
      await engine.clock.advance(1000)

      // Assert
      expect(JSON.stringify(engine.store.get('session:session-a'))).not.toContain('One.')
    })
  }

  test('keeps 1 MiB of answers in all, and lets the oldest go: each would fit, the three do not', async ($, on) => {
    // Arrange
    const engine = chatWorld($, on)
    const panel = await openChat($)
    await askAndAnswer($, panel, 'first', `One. ${'あ'.repeat(150 * 1024)}`)
    await engine.clock.advance(1000)
    await askAndAnswer($, panel, 'second', `Two. ${'あ'.repeat(150 * 1024)}`)
    await engine.clock.advance(1000)
    await askAndAnswer($, panel, 'third', `Three. ${'あ'.repeat(150 * 1024)}`)

    // Act
    await compact($)
    await engine.clock.advance(1000)

    // Assert
    const { chats } = engine.store.get('session:session-a') as { chats: Record<string, { turns: { question: string; answer?: string }[] }> }
    expect(chats['tab-1']?.turns.map(({ question, answer: kept }) => `${question}: ${kept?.slice(0, 6)}`)).toEqual(['first: ', 'second: Two. あ', 'third: Three.'])
  })

  test('shows a question without its answer when what the store holds for the answer is no text', async ($, on) => {
    // Act
    const { panel } = await comeBack($, on, [{ question: 'first', askedAt: 1000, end: { kind: 'answered', at: 9000 }, answer: 7 }], [SUMMARY])

    // Assert
    expect(await chatOf(panel)).toEqual(['first', 'Worked for 8s'])
  })
})

describe('what one does in a side chat while /resume still reads its answers', () => {
  /** Comes from a new session to one with a side chat, whose agent takes 50 ms to read. */
  const resume = async ($: Engine, on: On) => {
    const engine = chatWorld($, on, {
      'session:session-b': { version: 1, savedAt: 1, tabs: TABS, chats: { 'tab-1': { agentId: 'agent-old', turns: [{ question: 'Why Tauri?', askedAt: 1000, end: { kind: 'answered', at: 9000 } }], draft: '' } } },
    })
    engine.records.set('agent-old', [...opening('Why Tauri?'), { role: 'assistant', content: [said('It is small.')] }])
    engine.readMs = 50
    await start($)
    await typeCommand($)
    const panel = await mountPanel($)
    const swapped = engine.swap('resume', 'session-b')
    // The tab is there before the answers are
    while ((await panel.find({ type: 'Input' })) === undefined) await panel.redraw()
    return { engine, panel, swapped }
  }

  test('a typed text stays', async ($, on) => {
    // Arrange
    const { engine, panel, swapped } = await resume($, on)

    // Act
    await typeText(panel, 'Since wh')
    await engine.clock.advance(50)
    await swapped

    // Assert
    expect(engine.chats()['tab-1']?.draft).toBe('Since wh')
    expect(await chatOf(panel)).toEqual(['Why Tauri?', 'Worked for 8s', 'It is small.', 'Copy'])
  })

  test('a question goes to the same agent, and it stays with its answer, under the answers of before', async ($, on) => {
    // Arrange
    const { engine, panel, swapped } = await resume($, on)

    // Act
    await ask(panel, 'Since when?')
    await beginTurn($, { agentId: 'agent-old' })
    await answer($, 'Since 2022.', { agentId: 'agent-old' })
    await engine.clock.advance(50)
    await swapped

    // Assert
    expect(engine.spawned).toEqual([])
    expect(engine.sent).toEqual(['agent-old: Since when?'])
    expect(await chatOf(panel)).toEqual(['Why Tauri?', 'Worked for 8s', 'It is small.', 'Copy', 'Since when?', 'Worked for 0s', 'Since 2022.', 'Copy'])
  })

  test('a chat that × closed does not come back', async ($, on) => {
    // Arrange
    const { engine, panel, swapped } = await resume($, on)

    // Act
    await panel.press({ key: 'close-tab-1' })
    await engine.clock.advance(50)
    await swapped

    // Assert
    expect(engine.chats()).toEqual({})
  })
})

test('a session of 3 MiB is still kept when older ones have to go for it', async ($, on) => {
  // Arrange: a question with a whole file in it, and an older session beside it that fills the store
  const session = (question: string, savedAt: number) => ({
    version: 1,
    savedAt,
    tabs: { tabs: [{ id: 'tab-1', tool: 'side-chat', title: 'T', isBusy: false }], activeId: 'tab-1', nextNumber: 2 },
    changes: {},
    chats: { 'tab-1': { agentId: null, turns: [{ question, askedAt: 1, end: { kind: 'stopped', at: 1 } }], draft: '' } },
  })
  const engine = chatWorld($, on, { 'session:session-a': session('x'.repeat(3_040 * 1024), 9), 'session:old': session('x'.repeat(1_200 * 1024), 1) })
  await start($)

  // Act
  await typeCommand($)
  await (await mountPanel($)).press({ key: 'add' })
  await engine.clock.advance(1000)

  // Assert
  expect(engine.store.get('session:session-a')).toMatchObject({ tabs: { activeId: 'tab-2' } })
})

test('a side chat of a thousand steps shows the newest ones, so that its field is not pushed off the panel', async ($, on) => {
  // Arrange: Claude Code draws 100,000 characters in a pane, and each step can have 200
  const engine = chatWorld($, on, {
    'session:session-a': {
      version: 1,
      savedAt: 1,
      tabs: { tabs: [{ id: 'tab-1', tool: 'side-chat', title: 'T', isBusy: false }], activeId: 'tab-1', nextNumber: 2 },
      changes: {},
      chats: { 'tab-1': { agentId: 'agent-1', turns: [{ question: 'Fix it', askedAt: 1, end: { kind: 'answered', at: 2 } }], draft: '' } },
    },
  })
  const steps = Array.from({ length: 1000 }, (_, index) => ({ type: 'tool_use', id: `t${index}`, name: 'Bash', input: { command: `echo ${index} ${'x'.repeat(180)}` } }))
  engine.records.set('agent-1', [
    { role: 'user', content: [{ type: 'text', text: 'Fix it' }] },
    { role: 'assistant', content: [...steps, { type: 'text', text: 'Done.' }] },
  ])
  await start($)
  await typeCommand($)
  const panel = await mountPanel($)

  // Act
  await panel.press({ key: 'steps-0' })

  // Assert
  const texts = (await panel.findAll({ type: 'Text' })).map(({ text }) => text)
  expect(texts.join('').length).toBeLessThan(60_000)
  expect(texts).toContain('850 earlier steps')
  expect(texts.some(text => text.startsWith('Bash echo 999 '))).toBe(true)
})
