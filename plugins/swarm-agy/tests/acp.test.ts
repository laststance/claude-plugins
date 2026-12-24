import { describe, expect, test } from 'claude-code/testing'
import { createAcpClient, type PermissionCall } from '../hooks/acp'

/** A client whose lines to the child are kept, with a policy that allows what the test says. */
function startClient(isAllowed: (call: PermissionCall) => boolean = () => false) {
  const sent: any[] = []
  const texts: string[] = []
  const steps: string[] = []
  const client = createAcpClient({
    write: async line => void sent.push(JSON.parse(line)),
    isAllowed: (_, call) => isAllowed(call),
    onText: (_, text) => void texts.push(text),
    onStep: (_, title) => void steps.push(title),
  })
  return { client, sent, texts, steps }
}

/** Lets the client's pending promises run. */
const settle = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve()
}

const chunk = (text: string) =>
  `${JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } })}\n`

const permission = (rawInput: object) =>
  `${JSON.stringify({
    jsonrpc: '2.0',
    id: 7,
    method: 'session/request_permission',
    params: {
      sessionId: 's1',
      toolCall: { name: 'run_command', kind: 'execute', title: 'ls', rawInput },
      options: [
        { optionId: 'yes', kind: 'allow_once' },
        { optionId: 'always', kind: 'allow_always' },
        { optionId: 'no', kind: 'reject_once' },
      ],
    },
  })}\n`

describe('what the child prints', () => {
  test('an answer cut in the middle of a line reaches the report whole', () => {
    // Arrange
    const { client, texts } = startClient()
    const line = chunk('found it')

    // Act
    client.receive(line.slice(0, 40))
    client.receive(line.slice(40))

    // Assert
    expect(texts).toEqual(['found it'])
  })

  test('two messages printed at once are both read, and a line that is no message is skipped', () => {
    // Arrange
    const { client, texts } = startClient()

    // Act
    client.receive(`${chunk('one')}update available\n${chunk('two')}`)

    // Assert
    expect(texts).toEqual(['one', 'two'])
  })
})

describe('permission requests', () => {
  test('an allowed action is allowed once, never for the rest of the session', async () => {
    // Arrange
    const { client, sent } = startClient(() => true)

    // Act
    client.receive(permission({ CommandLine: 'ls' }))
    await settle()

    // Assert
    expect(sent).toEqual([{ jsonrpc: '2.0', id: 7, result: { outcome: { outcome: 'selected', optionId: 'yes' } } }])
  })

  test('a refused action gets a no, so the worker does not wait for a person', async () => {
    // Arrange
    const { client, sent } = startClient(() => false)

    // Act
    client.receive(permission({ CommandLine: 'ls' }))
    await settle()

    // Assert
    expect(sent).toEqual([{ jsonrpc: '2.0', id: 7, result: { outcome: { outcome: 'selected', optionId: 'no' } } }])
  })
})

describe('requests to the child', () => {
  test('a worker starts in the mode that asks before every risky action', async () => {
    // Arrange
    const { client, sent } = startClient()

    // Act
    const started = client.startWorker('/work/app', { model: 'gemini-4-neon', level: 'low' })
    for (let answered = 0; answered < 5; answered += 1) {
      await settle()
      const { id, method } = sent[answered]
      client.receive(`${JSON.stringify({ jsonrpc: '2.0', id, result: method === 'session/new' ? { sessionId: 's1' } : {} })}\n`)
    }

    // Assert
    expect(await started).toEqual({ sessionId: 's1' })
    expect(sent.map(message => [message.method, message.params.configId, message.params.value])).toEqual([
      ['initialize', undefined, undefined],
      ['session/new', undefined, undefined],
      ['session/set_config_option', 'model', 'gemini-4-neon'],
      ['session/set_config_option', 'thought_level', 'low'],
      ['session/set_config_option', 'mode', 'default'],
    ])
  })

  test('answers that come in another order reach the worker they belong to', async () => {
    // Arrange
    const { client, sent } = startClient()

    // Act
    const first = client.prompt('s1', 'one')
    const second = client.prompt('s2', 'two')
    await settle()
    client.receive(`${JSON.stringify({ id: sent[1].id, result: { usage: { inputTokens: 20, outputTokens: 2, cachedReadTokens: 900 } } })}\n`)
    client.receive(`${JSON.stringify({ id: sent[0].id, result: { usage: { inputTokens: 10, outputTokens: 1 } } })}\n`)

    // Assert
    expect(await first).toEqual({ tokens: 11 })
    expect(await second).toEqual({ tokens: 22 })
  })

  test('a child that ends answers every open turn with the reason, and later ones at once', async () => {
    // Arrange
    const { client } = startClient()
    const open = client.prompt('s1', 'one')

    // Act
    client.fail('agy ended (exit code 1)')

    // Assert
    expect(await open).toEqual({ error: 'agy ended (exit code 1)' })
    expect(await client.prompt('s1', 'two')).toEqual({ error: 'agy ended (exit code 1)' })
  })
})
