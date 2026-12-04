import { describe, expect, mock, test } from 'claude-code/testing'

import { maskSecrets, type MaskedValue } from '../hooks/mask'

// Fake credentials, assembled at run time so that secret scanners do not flag this public file.
// Each test has its own: a value kept in one test is not met again in another.
const UPLOAD_TOKEN = 'f0e1d2c3'.repeat(4)
const SEND_TOKEN = 'e1d2c3b4'.repeat(4)
const PRINTED_TOKEN = 'd2c3b4a5'.repeat(4)
const UNKEPT_TOKEN = 'c3b4a596'.repeat(4)
const HEADER_TOKEN = 'b4a59687'.repeat(4)
const PREFIXED_KEY = ['sk', 'ant', 'api03', 'z'.repeat(32)].join('-')
const ANTHROPIC_KEY = ['sk', 'ant', 'api03', 'y'.repeat(32)].join('-')

/** The file a reminder points to: the path inside the first `$(cat '…')` of a text. */
const keptPath = (text: string): string => /\$\(cat '([^']+)'\)/.exec(text)?.[1] ?? ''

/** What the engine answers for a shell command that printed this. */
const printed = (stdout: string) => ({ result: { stdout, stderr: '', interrupted: false, isImage: false } })

/** What `process.run` answers for a program that ended with this code and printed this. */
const exited = (exitCode: number, stdout = '') => ({
  value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

/** Reads a text out of a `process.run` event by the names that lead to it; empty when it is not there. */
function textAt(event: unknown, names: readonly string[]): string {
  let part = event
  for (const name of names) {
    if (typeof part !== 'object' || part === null) return ''
    part = (part as Record<string, unknown>)[name]
  }
  return typeof part === 'string' ? part : ''
}

/**
 * A machine for `process.run` that gives a program an environment and has files, and nothing else: it runs
 * the three programs secret-guard starts and fails any other.
 */
function fakeMachine() {
  const files = new Map<string, string>()
  const programs: string[][] = []
  const run = (e: unknown) => {
    const { argv } = e as { argv: string[] }
    const given = textAt(e, ['init', 'env', 'SG_KEPT_VALUE'])
    const [, , script = '', , path = ''] = argv
    programs.push([...argv])
    if (script === 'printf %s "$SG_KEPT_VALUE"') return given === '' ? exited(1) : exited(0, given)
    if (script.includes('mktemp -d')) return exited(0, '/tmp/secret-guard-Ab12Cd\n')
    if (script === 'umask 077; printf %s "$SG_KEPT_VALUE" > "$1" && [ -s "$1" ]' && given !== '') {
      files.set(path, given)
      return exited(0)
    }
    return exited(1)
  }
  return { files, programs, run }
}

describe('a value masked in a tool’s result', () => {
  test('is kept in a private file, and Claude is told the path in place of the value', async ($, on) => {
    // Arrange
    const machine = fakeMachine()
    on('process.run', (_, e) => machine.run(e))
    on('tool.call', () => printed(`authorization: Bearer ${UPLOAD_TOKEN}`))

    // Act
    const answered = JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'curl -si https://api.test/upload-url' }))

    // Assert
    const path = keptPath(answered)
    expect(path.startsWith('/tmp/secret-guard-Ab12Cd/')).toEqual(true)
    expect(machine.files.get(path)).toEqual(UPLOAD_TOKEN)
    expect(answered.includes(UPLOAD_TOKEN)).toEqual(false)
    expect(answered.includes('replace ••• with')).toEqual(true)
  })

  test('reaches the file in a program’s environment, never in its arguments', async ($, on) => {
    // Arrange
    const machine = fakeMachine()
    on('process.run', (_, e) => machine.run(e))
    on('tool.call', () => printed(`authorization: Bearer ${HEADER_TOKEN}`))

    // Act
    const path = keptPath(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'curl -si https://api.test/upload-url' })))

    // Assert
    expect(machine.programs[machine.programs.length - 1]).toEqual(['/bin/sh', '-c', 'umask 077; printf %s "$SG_KEPT_VALUE" > "$1" && [ -s "$1" ]', 'sh', path])
    expect(JSON.stringify(machine.programs).includes(HEADER_TOKEN)).toEqual(false)
  })

  test('can be used by the next command, which reads the file where the value belongs', async ($, on) => {
    // Arrange
    const machine = fakeMachine()
    on('process.run', (_, e) => machine.run(e))
    const ranCommands: unknown[] = []
    on('tool.call', (_, e) => {
      ranCommands.push((e as { command?: unknown }).command)
      return printed(`authorization: Bearer ${SEND_TOKEN}`)
    })
    const path = keptPath(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'curl -si https://api.test/upload-url' })))
    const upload = `curl -H "Authorization: Bearer $(cat '${path}')" -F file=@diagram.html https://api.test/send`

    // Act
    await $.tool.call({ tool: 'Bash', command: upload })

    // Assert
    expect(machine.files.get(path)).toEqual(SEND_TOKEN)
    expect(ranCommands).toEqual(['curl -si https://api.test/upload-url', upload])
  })

  test('is masked again when a later command prints the kept value with nothing around it', async ($, on) => {
    // Arrange
    const machine = fakeMachine()
    on('process.run', (_, e) => machine.run(e))
    on('tool.call', (_, e) =>
      printed(
        (e as { command?: unknown }).command === 'curl -si https://api.test/upload-url' ? `authorization: Bearer ${PRINTED_TOKEN}` : PRINTED_TOKEN,
      ),
    )
    const path = keptPath(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'curl -si https://api.test/upload-url' })))

    // Act
    const answered = await $.tool.call({ tool: 'Bash', command: `cat '${path}'` })

    // Assert
    expect(answered).toEqual({
      result: { stdout: '•••', stderr: '', interrupted: false, isImage: false },
      context: [
        'secret-guard masked 1 kept value in this result as ••• before you or the transcript received it. ' +
          'The real value is unchanged where it lives. Never write ••• back as a value; to use the secret, refer to ' +
          'it without printing it (an environment variable, a file, a password manager).',
      ],
    })
  })

  test('starts no program and names no file when keeping values is turned off', { options: { keepValues: false } }, async ($, on) => {
    // Arrange
    const machine = fakeMachine()
    on('process.run', (_, e) => machine.run(e))
    on('tool.call', () => printed(`authorization: Bearer ${UNKEPT_TOKEN}`))

    // Act
    const answered = JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'curl -si https://api.test/upload-url' }))

    // Assert
    expect(machine.programs).toEqual([])
    expect(keptPath(answered)).toEqual('')
    expect(answered.includes('to use the secret, refer to it without printing it')).toEqual(true)
  })
})

describe('a value masked in a row the conversation stores', () => {
  test('is kept for a command when it came in another tool’s result', async ($, on) => {
    // Arrange: a tool this mod knows nothing about answers with a key in its text
    const machine = fakeMachine()
    on('process.run', (_, e) => machine.run(e))
    const logged: string[] = []
    on('ui.log', (_, e) => {
      logged.push(e.text)
      return { value: undefined }
    })
    const session = mock.session(on)

    // Act
    await $.session.append({
      message: {
        type: 'user',
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: `token: ${ANTHROPIC_KEY}` }],
      },
      door: 'tool-result',
      origin: { kind: 'tool', tool: 'mcp__notes__read' },
      uuid: 'row-1',
    })

    // Assert
    const seenParts = new WeakSet<object>()
    const allStored = JSON.stringify([session.appended().map(row => row.message.content), logged, (session as unknown as { mock?: { calls?: unknown } }).mock?.calls], (_, part: unknown) => {
      if (typeof part !== 'object' || part === null) return part
      if (seenParts.has(part)) return undefined
      seenParts.add(part)
      return part
    })
    const keptFile = keptPath(allStored)
    expect(keptFile.startsWith('/tmp/secret-guard-Ab12Cd/')).toEqual(true)
    expect(ANTHROPIC_KEY.endsWith(machine.files.get(keptFile) ?? 'nothing was kept')).toEqual(true)
    expect(allStored.includes(ANTHROPIC_KEY)).toEqual(false)
  })
})

describe('what maskSecrets hands over for keeping', () => {
  test('is the token alone when a name stays readable in front of the mask', async () => {
    // Arrange
    const values: MaskedValue[] = []

    // Act
    maskSecrets(`authorization: Bearer ${HEADER_TOKEN}`, values)

    // Assert
    expect({ kind: values[0]?.kind, value: values[0]?.value }).toEqual({ kind: 'bearer token', value: HEADER_TOKEN })
  })

  test('gives the whole key back when it is put where ••• stands, for a key whose prefix stays readable', async () => {
    // Arrange
    const values: MaskedValue[] = []

    // Act
    maskSecrets(`ANTHROPIC_API_KEY=${PREFIXED_KEY}`, values)

    // Assert
    const [first] = values
    expect(first?.kind).toEqual('API key')
    expect(first?.shown.replace('•••', first.value).endsWith(PREFIXED_KEY)).toEqual(true)
    expect(first?.value.endsWith('z'.repeat(32))).toEqual(true)
  })
})
