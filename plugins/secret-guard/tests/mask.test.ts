import { describe, expect, test } from 'claude-code/testing'

import { describeFound, findLiteralSecret, maskSecrets } from '../hooks/mask'

// Fake credentials, assembled at run time so that secret scanners do not flag this public file.
// Each has the shape of the real thing.
const ANTHROPIC_KEY = ['sk', 'ant', 'api03', 'x'.repeat(32)].join('-')
const OPENAI_KEY = ['sk', 'proj', 'A1b2C3d4'.repeat(5)].join('-')
const GITHUB_TOKEN = ['ghp', 'y'.repeat(36)].join('_')
const SEARCH_KEY = ['tvly', 'dev', 'z'.repeat(32)].join('-')
const OPAQUE = ['k9f3a7c1', 'e5b2d8f6', 'a4c0'].join('')
const SIGNATURE = '0123456789abcdef'.repeat(4)
const BEARER = 'a1b2c3d4'.repeat(4)
const JWT = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'c2lnbmF0dXJlLXBhcnQ'].join('.')
// The first and last line of a private key file, each in two pieces: written whole in this file they
// would themselves be reported as a key by secret scanners
const KEY_BEGIN = ['-----BEGIN OPENSSH PRIVATE', 'KEY-----'].join(' ')
const KEY_END = ['-----END OPENSSH PRIVATE', 'KEY-----'].join(' ')
const PRIVATE_KEY = [KEY_BEGIN, 'b3BlbnNzaC1rZXktdjEAAAAA', 'QyNTUxOQAAACD0', KEY_END].join('\n')
// A long run of text must be read in about the time it takes to read it. A read that goes over the run again
// from every place a match could start takes seconds on these inputs, so the bound is the contract: far
// above what one read takes, far below what the square takes.
const LONG_RUN_REPEATS = 120_000
const MAX_READ_MS = 1500

describe('maskSecrets', () => {
  test('masks a key known by its prefix and keeps the prefix that tells what it was', () => {
    // Arrange
    const output = `OPENAI_API_KEY=${OPENAI_KEY}\nHOME=/home/dev`

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe('OPENAI_API_KEY=sk-proj-•••\nHOME=/home/dev')
    expect([...masked.found]).toEqual([['API key', 1]])
  })

  test('masks a key that a link carries under the service’s own parameter name', () => {
    // Arrange: what a process list shows of a server started with its key in the address
    const output = `npm exec mcp-remote https://mcp.search.test/mcp/?searchApiKey=${OPAQUE}`

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe('npm exec mcp-remote https://mcp.search.test/mcp/?searchApiKey=•••')
    expect([...masked.found]).toEqual([['token in a link', 1]])
  })

  test('masks a machine-made value assigned to a variable whose name says secret', () => {
    // Arrange
    const output = `SESSION_SECRET=${OPAQUE}\nPORT=3000`

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe('SESSION_SECRET=•••\nPORT=3000')
    expect([...masked.found]).toEqual([['secret in an environment variable', 1]])
  })

  test('leaves a local password that is a plain word readable', () => {
    // Arrange: the settings of a development database
    const output = 'POSTGRES_PASSWORD=postgres\nDATABASE_URL=postgres://app:app@localhost:5432/app'

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe('POSTGRES_PASSWORD=postgres\nDATABASE_URL=postgres://app:app@localhost:5432/app')
    expect(masked.found.size).toBe(0)
  })

  test('masks the password of a connection string and keeps the user and the host', () => {
    // Arrange
    const output = `postgres://app:${OPAQUE}@db.example.test:5432/app`

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe('postgres://app:•••@db.example.test:5432/app')
    expect([...masked.found]).toEqual([['password in a connection string', 1]])
  })

  test('masks a secret in a JSON value and leaves the settings beside it', () => {
    // Arrange
    const output = `{ "apiKey": "${OPAQUE}", "max_tokens": 4096, "model": "claude-opus-5-5" }`

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe('{ "apiKey": "•••", "max_tokens": 4096, "model": "claude-opus-5-5" }')
    expect([...masked.found]).toEqual([['secret in a JSON value', 1]])
  })

  test('masks a private key whole', () => {
    // Arrange
    const output = `$ cat ~/.ssh/id_ed25519\n${PRIVATE_KEY}\n`

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe(`$ cat ~/.ssh/id_ed25519\n${KEY_BEGIN}•••${KEY_END}\n`)
    expect([...masked.found]).toEqual([['private key', 1]])
  })

  test('masks a bearer token, a JSON Web Token and a signed link in one output', () => {
    // Arrange
    const output = [
      `> Authorization: Bearer ${BEARER}`,
      `set-cookie: session=${JWT}; HttpOnly`,
      `location: https://app.test/email/verify/1?expires=1795000000&signature=${SIGNATURE}`,
    ].join('\n')

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe(
      [
        '> Authorization: Bearer •••',
        'set-cookie: session=eyJ•••; HttpOnly',
        'location: https://app.test/email/verify/1?expires=1795000000&signature=•••',
      ].join('\n'),
    )
    expect([...masked.found]).toEqual([
      ['bearer token', 1],
      ['JSON Web Token', 1],
      ['token in a link', 1],
    ])
  })

  test('leaves commit hashes, ids, paths and words that only begin like a key unchanged', () => {
    // Arrange
    const output = [
      'commit 85c2a72f1e0b9d3c4a5b6c7d8e9f0a1b2c3d4e5f',
      'request 3f2b8c1e-7a4d-4e9b-9c6f-0d1a2b3c4d5e took 12ms',
      'task-1234567890123456789012 done; sk-learn installed',
      'GET https://app.test/items?page=2&sortkey=created_at&token=$TOKEN',
      'Bearer authentication is required',
    ].join('\n')

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe(output)
    expect(masked.found.size).toBe(0)
  })

  test('masks a text that was already masked no further', () => {
    // Arrange
    const once = maskSecrets(`ANTHROPIC_API_KEY=${ANTHROPIC_KEY} curl -H "Authorization: Bearer ${BEARER}"`).text

    // Act
    const twice = maskSecrets(once)

    // Assert
    expect(twice.text).toBe('ANTHROPIC_API_KEY=sk-ant-••• curl -H "Authorization: Bearer •••"')
    expect(twice.found.size).toBe(0)
  })

  test('leaves the token a listing continues from readable, in JSON, in a link and in a variable', () => {
    // Arrange: one page of an API's answer, the request for the next page, and a script's variable
    const output = [
      `{ "items": [], "nextPageToken": "${OPAQUE}" }`,
      `GET https://api.example.test/v1/items?pageSize=50&pageToken=${OPAQUE}`,
      `NEXT_PAGE_TOKEN=${OPAQUE}`,
    ].join('\n')

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe(output)
    expect(masked.found.size).toBe(0)
  })

  test('leaves code that assigns to a variable named like a secret readable', () => {
    // Arrange: lines of source files, as a read of them returns
    const output = [
      'PASSWORD=hashlib.sha256(seed1).hexdigest()',
      'const pattern = /(?:PAGE|NEXT)_?TOKEN=)([A-Za-z0-9_]*(?:TOKEN|SECRET))=/',
      "const output = 'POSTGRES_PASSWORD=postgres\\nDATABASE_URL=postgres://app:app@localhost:5432/app1'",
      'API_KEY=config.keys[0].value2',
    ].join('\n')

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe(output)
    expect(masked.found.size).toBe(0)
  })

  test('masks a quoted value in a shell assignment up to its closing quote', () => {
    // Arrange
    const output = `export API_TOKEN="${OPAQUE}"; ./deploy.sh`

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe('export API_TOKEN="•••"; ./deploy.sh')
    expect([...masked.found]).toEqual([['secret in an environment variable', 1]])
  })

  test('masks the credential of an Authorization header in any case, with a tab or spaces around the scheme', () => {
    // Arrange: an HTTP trace keeps the header as the client wrote it
    const output = [
      `> authorization: bearer ${BEARER}`,
      `> AUTHORIZATION:\tBASIC\t${BEARER}`,
      `> Authorization:   Basic   ${BEARER}`,
    ].join('\n')

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe(
      ['> authorization: bearer •••', '> AUTHORIZATION:\tBASIC •••', '> Authorization:   Basic •••'].join('\n'),
    )
    expect([...masked.found]).toEqual([['bearer token', 3]])
  })

  test('masks a Basic credential shorter than a token, and leaves prose about Basic authentication readable', () => {
    // Arrange: base64 of a nine-byte user:password is twelve characters, under the sixteen a token needs
    const credential = ['dTpwYXNz', 'd29yZA=='].join('').slice(0, 12)
    const trace = `> GET /me HTTP/1.1\n> Authorization: Basic ${credential}\n`
    const prose = 'Authorization: Basic auth sends base64(user:pass), never Authorization: Basic <credentials>.'

    // Act
    const maskedTrace = maskSecrets(trace)
    const maskedProse = maskSecrets(prose)

    // Assert
    expect(maskedTrace.text).toBe('> GET /me HTTP/1.1\n> Authorization: Basic •••\n')
    expect([...maskedTrace.found]).toEqual([['bearer token', 1]])
    expect(maskedProse.text).toBe(prose)
    expect(maskedProse.found.size).toBe(0)
  })

  test('masks a short padded Basic credential that ends a sentence, and leaves the full stop readable', () => {
    // Arrange: base64 of a short user:password, with its padding
    const credential = ['dTpw', 'YXNzMQ=='].join('')
    const sentence = `Send Authorization: Basic ${credential}. Then reload.`

    // Act
    const masked = maskSecrets(sentence)

    // Assert
    expect(masked.text).toBe('Send Authorization: Basic •••. Then reload.')
    expect([...masked.found]).toEqual([['bearer token', 1]])
  })

  test('masks an unpadded or base64url Basic credential of sixteen characters or more', () => {
    // Arrange: base64 without its padding, and base64url, which has - and _
    const unpadded = ['dXNlcjpwYXNz', 'd29yZDEyMw'].join('')
    const urlSafe = ['dXNlcjpw-YXNz', '_d29yZDEy'].join('')
    const traces = [`> Authorization: Basic ${unpadded}\n`, `> Authorization: Basic ${urlSafe}\n`]

    // Act
    const shown = traces.map(trace => maskSecrets(trace).text)

    // Assert
    expect(shown).toEqual(['> Authorization: Basic •••\n', '> Authorization: Basic •••\n'])
  })

  test('leaves capitalised prose after Basic and camelCase placeholders after Bearer readable', () => {
    // Arrange: the placeholders are assembled at run time, so a scanner reading this file sees no header value
    const githubPlaceholder = ['YourGitHub', 'TokenHere'].join('')
    const accessPlaceholder = ['myPersonal', 'AccessToken'].join('')
    const output = [
      'Set Authorization: Basic Auth only over HTTPS.',
      'Authorization: Basic AuthData',
      `curl -H "Authorization: Bearer ${githubPlaceholder}" https://api.test/me`,
      `Authorization: Bearer ${accessPlaceholder}`,
    ].join('\n')

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe(output)
    expect(masked.found.size).toBe(0)
  })

  test('masks a bearer token of letters alone, and leaves prose about bearer authentication readable', () => {
    // Arrange
    const token = ['AbCdEfGhIj', 'KlMnOpQrSt'].join('')
    const header = `curl -H "Authorization: bearer ${token}" https://api.test/me`
    const prose = 'Bearer authentication sends a token in the header.'

    // Act
    const maskedHeader = maskSecrets(header)
    const maskedProse = maskSecrets(prose)

    // Assert
    expect(maskedHeader.text).toBe('curl -H "Authorization: bearer •••" https://api.test/me')
    expect([...maskedHeader.found]).toEqual([['bearer token', 1]])
    expect(maskedProse.text).toBe(prose)
    expect(maskedProse.found.size).toBe(0)
  })

  test('masks a Basic credential of letters alone when it decodes to user:password, with or without a user name', () => {
    // Arrange: base64 of `b:abga` and of `:iabga` is letters alone, with nothing that looks encoded
    const withUser = btoa('b:abga')
    const withoutUser = btoa(':iabga')
    const trace = [
      `> Authorization: Basic ${withUser}`,
      `> Authorization: Basic ${withoutUser}`,
      'See Authorization: Basic AuthData in the manual.',
    ].join('\n')

    // Act
    const masked = maskSecrets(trace)

    // Assert
    expect(withUser).toMatch(/^[A-Za-z]+$/)
    expect(withoutUser).toMatch(/^[A-Za-z]+$/)
    expect(masked.text).toBe(
      ['> Authorization: Basic •••', '> Authorization: Basic •••', 'See Authorization: Basic AuthData in the manual.'].join('\n'),
    )
    expect([...masked.found]).toEqual([['bearer token', 2]])
  })

  test('leaves the full stop that ends a sentence readable after a long credential', () => {
    // Arrange
    const token = ['abc123', 'x'.repeat(20), 'z9'].join('')
    const text = `Send it as Bearer ${token}. Or as Authorization: Basic ${token}.`

    // Act
    const masked = maskSecrets(text)

    // Assert
    expect(masked.text).toBe('Send it as Bearer •••. Or as Authorization: Basic •••.')
    expect([...masked.found]).toEqual([['bearer token', 2]])
  })

  test('masks a credential of fifteen characters that ends a sentence, its full stop counted towards the sixteen', () => {
    // Arrange
    const token = ['abc123', 'x'.repeat(7), 'z9'].join('')
    const text = `Send it as Bearer ${token}. Or as Authorization: Basic ${token}.`

    // Act
    const masked = maskSecrets(text)

    // Assert
    expect(token).toHaveLength(15)
    expect(masked.text).toBe('Send it as Bearer •••. Or as Authorization: Basic •••.')
    expect([...masked.found]).toEqual([['bearer token', 2]])
  })

  test('masks a signed link whose signature begins with an escaped plus, and leaves format placeholders readable', () => {
    // Arrange: `%2B` is `+` written as a link writes it; `%s` and `%NAME%` stand for a value filled in later
    const signed = `https://cdn.test/v.mp4?Expires=1&Signature=%2B${'0f3a'.repeat(8)}`
    const placeholders = [
      'https://cdn.test/v.mp4?Expires=1&Signature=%s',
      'https://cdn.test/v.mp4?Expires=1&Signature=%SIG_VALUE_1234%',
    ]

    // Act
    const maskedSigned = maskSecrets(signed)
    const maskedPlaceholders = placeholders.map(placeholder => maskSecrets(placeholder).text)

    // Assert
    expect(maskedSigned.text).toBe('https://cdn.test/v.mp4?Expires=1&Signature=•••')
    expect([...maskedSigned.found]).toEqual([['token in a link', 1]])
    expect(maskedPlaceholders).toEqual(placeholders)
  })

  test('masks a prefixed key wherever its first digit comes, and leaves a run of letters and dashes after the prefix readable', () => {
    // Arrange: a digit after 5000 letters, and a run of letters and dashes without any
    const lateDigitKey = ['sk-', 'a'.repeat(5000), '7', 'b'.repeat(20)].join('')
    const prose = `sk-${'learn-'.repeat(50)}guide`
    const text = `key ${lateDigitKey}\nsee ${prose}`

    // Act
    const masked = maskSecrets(text)

    // Assert
    expect(masked.text).toBe(`key sk-•••\nsee sk-${'learn-'.repeat(50)}guide`)
    expect([...masked.found]).toEqual([['API key', 1]])
  })

  test('masks the password of a connection string whose scheme names a driver', () => {
    // Arrange
    const output = `postgresql+psycopg2://app:${OPAQUE}@db.example.test:5432/app`

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe('postgresql+psycopg2://app:•••@db.example.test:5432/app')
    expect([...masked.found]).toEqual([['password in a connection string', 1]])
  })

  test('does not read a word of more than 32 characters in front of :// as a scheme', () => {
    // Arrange: the schemes that carry a password are far shorter than this
    const output = `${'a'.repeat(40)}://app:${OPAQUE}@db.example.test:5432/app`

    // Act
    const masked = maskSecrets(output)

    // Assert
    expect(masked.text).toBe(output)
    expect(masked.found.size).toBe(0)
  })

  test('reads a long run of letters after Bearer in about the time it takes to read it, not its square', () => {
    // Arrange
    const text = `Authorization: Bearer ${'a'.repeat(LONG_RUN_REPEATS)}`
    const startedAt = performance.now()

    // Act
    const masked = maskSecrets(text)
    const kind = findLiteralSecret(text)
    const elapsedMs = performance.now() - startedAt

    // Assert
    expect(masked.found.size).toBe(0)
    expect(kind).toBeUndefined()
    expect(elapsedMs).toBeLessThan(MAX_READ_MS)
  })

  test('reads a long run of sk- once, not again from every sk- inside it, both in output and in a command', () => {
    // Arrange: every third character begins a prefix, and no digit follows any of them
    const run = 'sk-'.repeat(LONG_RUN_REPEATS)
    const startedAt = performance.now()

    // Act
    const masked = maskSecrets(run)
    const kind = findLiteralSecret(run)
    const elapsedMs = performance.now() - startedAt

    // Assert
    expect(masked.found.size).toBe(0)
    expect(kind).toBeUndefined()
    expect(elapsedMs).toBeLessThan(MAX_READ_MS)
  })

  test('reads a long dotted or hyphenated run once, not again from every boundary in front of a possible ://', () => {
    // Arrange: every other character starts a word, and none of them is a scheme
    const runs = ['a-'.repeat(LONG_RUN_REPEATS), 'a.'.repeat(LONG_RUN_REPEATS)]
    const startedAt = performance.now()

    // Act
    const masked = runs.map(run => maskSecrets(run))
    const elapsedMs = performance.now() - startedAt

    // Assert
    expect(masked.map(result => result.found.size)).toEqual([0, 0])
    expect(elapsedMs).toBeLessThan(MAX_READ_MS)
  })
})

describe('findLiteralSecret', () => {
  test('names an API key written into a command', () => {
    // Arrange
    const command = `git remote set-url origin https://${GITHUB_TOKEN}@github.com/acme/app.git`

    // Act
    const kind = findLiteralSecret(command)

    // Assert
    expect(kind).toBe('API key')
  })

  test('names the signature of a signed link written into a command', () => {
    // Arrange
    const command = `open 'https://app.test/email/verify/1/abc?expires=1795000000&signature=${SIGNATURE}'`

    // Act
    const kind = findLiteralSecret(command)

    // Assert
    expect(kind).toBe('token in a link')
  })

  test('names a bearer token written into a curl command', () => {
    // Arrange
    const command = `curl -H 'Authorization: Bearer ${BEARER}' https://api.test/me`

    // Act
    const kind = findLiteralSecret(command)

    // Assert
    expect(kind).toBe('bearer token')
  })

  test('finds nothing in a command that reads its secret from a password manager or a variable', () => {
    // Arrange
    const commands = [
      `K="$(op read 'op://Personal/item/credential')" && curl -H "Authorization: Bearer $K" https://api.test/me`,
      'curl -s "https://api.test/items?page=2&token=$TOKEN"',
      'curl -H "x-api-key: ${ANTHROPIC_API_KEY}" https://api.test/v1/messages',
    ]

    // Act
    const kinds = commands.map(findLiteralSecret)

    // Assert
    expect(kinds).toEqual([undefined, undefined, undefined])
  })

  test('finds nothing in a search for the shape of a key, a commit hash or a local database password', () => {
    // Arrange
    const commands = [
      "grep -rInE '(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,})' skills",
      'git show 85c2a72f1e0b9d3c4a5b6c7d8e9f0a1b2c3d4e5f --stat && php artisan test',
      'PGPASSWORD=app12345secret psql -h localhost -U app -c "select 1"',
      `grep -rl -- "${KEY_BEGIN}" ~/.ssh`,
    ]

    // Act
    const kinds = commands.map(findLiteralSecret)

    // Assert
    expect(kinds).toEqual([undefined, undefined, undefined, undefined])
  })

  test('finds nothing in a request for the next page of a listing, or in code that only looks like a query', () => {
    // Arrange
    const commands = [
      `curl "https://api.example.test/v1/items?pageSize=50&pageToken=${OPAQUE}"`,
      // The source of a pattern: `_?TOKEN=` there is an optional character, not the start of a query
      "sed -E 's/(PAGE|NEXT)_?TOKEN=)([A-Za-z0-9_]*(TOKEN|SECRET))=//' config.txt",
    ]

    // Act
    const kinds = commands.map(findLiteralSecret)

    // Assert
    expect(kinds).toEqual([undefined, undefined])
  })

  test('names a search key whose prefix it knows', () => {
    // Arrange
    const command = `curl "https://api.search.test/search?q=claude" -H "X-Key: ${SEARCH_KEY}"`

    // Act
    const kind = findLiteralSecret(command)

    // Assert
    expect(kind).toBe('API key')
  })

  test('names a bearer token or a Basic credential written into a command in any case, with a tab or spaces around the scheme', () => {
    // Arrange
    const commands = [
      `curl -H 'authorization: bearer ${BEARER}' https://api.test/me`,
      `curl -H 'AUTHORIZATION:\tBASIC\t${BEARER}' https://api.test/me`,
      `curl -H 'Authorization:   Basic   ${BEARER}' https://api.test/me`,
    ]

    // Act
    const kinds = commands.map(findLiteralSecret)

    // Assert
    expect(kinds).toEqual(['bearer token', 'bearer token', 'bearer token'])
  })

  test('lets a command run that spells out a short Basic credential or a token of letters alone, though its output is masked', () => {
    // Arrange: these only look like a credential: base64 of `user:pass` is twelve characters, `b:abga` encodes to
    // letters alone, and a token of random letters has no digit
    const shortBasic = ['dXNlcjpw', 'YXNz'].join('')
    const lettersAloneBasic = btoa('b:abga')
    const lettersAloneBearer = ['AbCdEfGhIj', 'KlMnOpQrSt'].join('')
    const commands = [
      `curl -H "Authorization: Basic ${shortBasic}" https://api.test/me`,
      `curl -H "Authorization: Basic ${lettersAloneBasic}" https://api.test/me`,
      `curl -H "Authorization: Bearer ${lettersAloneBearer}" https://api.test/me`,
    ]

    // Act
    const kinds = commands.map(findLiteralSecret)
    const shown = commands.map(command => maskSecrets(command).text)

    // Assert
    expect(kinds).toEqual([undefined, undefined, undefined])
    expect(shown).toEqual([
      'curl -H "Authorization: Basic •••" https://api.test/me',
      'curl -H "Authorization: Basic •••" https://api.test/me',
      'curl -H "Authorization: Bearer •••" https://api.test/me',
    ])
  })

  test('names the signature of a link written into a command when it begins with an escaped plus', () => {
    // Arrange
    const command = `open 'https://cdn.test/v.mp4?Expires=1&Signature=%2B${'0f3a'.repeat(8)}'`

    // Act
    const kind = findLiteralSecret(command)

    // Assert
    expect(kind).toBe('token in a link')
  })

  test('finds nothing in a command that fills the signature of a link from a format placeholder', () => {
    // Arrange
    const commands = [
      `printf 'https://cdn.test/v.mp4?Expires=1&Signature=%s\\n' "$SIGNATURE"`,
      'curl "https://cdn.test/v.mp4?Expires=1&Signature=%SIG_VALUE_1234%"',
    ]

    // Act
    const kinds = commands.map(findLiteralSecret)

    // Assert
    expect(kinds).toEqual([undefined, undefined])
  })

  test('names a prefixed key whose first digit is far into the key, and finds nothing in a run of letters and dashes after the prefix', () => {
    // Arrange
    const lateDigitKey = ['sk-', 'a'.repeat(5000), '7', 'b'.repeat(20)].join('')
    const commands = [
      `curl -H "x-api-key: ${lateDigitKey}" https://api.test/v1/messages`,
      `grep -rn "sk-${'learn-'.repeat(50)}guide" docs`,
    ]

    // Act
    const kinds = commands.map(findLiteralSecret)

    // Assert
    expect(kinds).toEqual(['API key', undefined])
  })
})

describe('describeFound', () => {
  test('says how many values of each kind were masked, never a value', () => {
    // Arrange
    const found = new Map([
      ['API key', 2],
      ['token in a link', 1],
      ['bearer token', 3],
    ])

    // Act
    const words = describeFound(found)

    // Assert
    expect(words).toBe('2 API keys, 1 token in a link and 3 bearer tokens')
  })
})
