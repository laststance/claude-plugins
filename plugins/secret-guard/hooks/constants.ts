/** What a masked value is replaced with. A prefix or a name that says what it was stays in front of it. */
export const MASK = '•••'

/** The shell tools: their `command` is checked before it runs. */
export const SHELL_TOOLS: ReadonlySet<string> = new Set(['Bash', 'PowerShell'])

/**
 * The rows of the conversation that are left as they are: what the person typed, and the queue's
 * record of it. Someone who writes a key into their own prompt means Claude to have it.
 */
export const UNTOUCHED_DOORS: ReadonlySet<string> = new Set(['prompt', 'queue'])

/** Text longer than this is passed on unread: it is a file's bytes, not something a person reads. */
export const MAX_SCANNED_CHARS = 5_000_000

/** The longest a program that keeps a value may run before it is given up on. */
export const KEPT_RUN_TIMEOUT_MS = 3_000

/** A value longer than this is not kept: it would not fit in a program's environment. */
export const MAX_KEPT_CHARS = 100_000

/**
 * The shortest kept value that is masked again by its own text wherever it is printed. A shorter one
 * (`1`, `true`) would mask ordinary text.
 */
export const MIN_REMASKED_CHARS = 8

/** What a value masked by its own text, and not by a shape, is counted as. */
export const KEPT_KIND = 'kept value'

/** The most characters of a masked text that a reminder quotes to tell one kept value from another. */
export const MAX_SHOWN_CHARS = 48

/** A value that stands for a secret without being one: a variable, a command substitution, a placeholder. */
const REFERENCE = '(?![$`{<%])'

/**
 * A name that ends in `token` and is no secret: the place to continue a listing from
 * (`nextPageToken`, `continuation_token`, `sync-token`). Masked, a listing could not be followed.
 */
const NOT_A_PAGE_TOKEN = '(?![A-Za-z0-9_.-]*(?:page|next|continuation|cursor|sync)[_-]?token\\b)'

/** The characters a value takes in a link's query. Anything else (a bracket, a pipe) is code, not a link. */
const URL_VALUE = '[A-Za-z0-9._~%+/=-]'

/**
 * The characters of a value that only its variable's name gives away. A bracket, a dot or a backslash
 * means the text is code (`PASSWORD=hashlib.sha256(seed)`, the source of a pattern), which a person
 * and Claude have to read as it is.
 */
const NAMED_VALUE = '[A-Za-z0-9_+/=~@%!^#*-]'

/** A value that looks made by a machine: it has a letter and a digit. Words such as `postgres` or `changeme` do not. */
const mixed = (chars: string) => `(?=${chars}*\\d)(?=${chars}*[A-Za-z])`

/**
 * Like {@link REFERENCE}, for a value in a link's query: a `%` followed by two hexadecimal digits is an
 * escaped character of the value itself (`%2B` is `+`, which a signature may begin with), and any other
 * `%` starts a placeholder (`%s`, `%TOKEN%`).
 */
const URL_REFERENCE = '(?![$`{<]|%(?![0-9A-Fa-f]{2}))'

/**
 * The longest scheme name read in front of `://`. The schemes that carry a password are far shorter
 * (`postgresql+psycopg2`, `mongodb+srv`), and every character more is read again at each boundary of a
 * long dotted run.
 */
const MAX_SCHEME_CHARS = 32

/** The characters of an `Authorization` header's credential. */
const CREDENTIAL = '[A-Za-z0-9._~+/=-]'

/** The characters a credential ends on: its own but the full stop, which may end the sentence around it. */
const CREDENTIAL_LAST = '[A-Za-z0-9_~+/=-]'

/**
 * A credential of sixteen characters or more, taken up to its last character that is no full stop: a
 * full stop after it ends the sentence, and stays readable. The sixteen are counted with that full stop,
 * so a token of fifteen characters that ends a sentence is still a credential.
 */
const LONG_CREDENTIAL = `(?=${CREDENTIAL}{16})${CREDENTIAL}*${CREDENTIAL_LAST}`

/**
 * A credential that looks made by a machine: it has a digit, or, letters alone, two capitals at most
 * one small letter apart beside small letters (random letters, `AbCd`, `dXNl`). A word of prose after
 * `Bearer` has neither, and neither has a camelCase placeholder (`YourGitHubTokenHere`), whose capitals
 * each start a word. Each look reads the credential once from where it starts, so a long run of letters
 * costs as much as reading it, never its square.
 */
const MACHINE_MADE_CREDENTIAL = `(?:(?=${CREDENTIAL}*\\d)|(?=${CREDENTIAL}*?[A-Z][a-z]?[A-Z])(?=[A-Z0-9._~+/=-]*[a-z]))`

/**
 * The most groups of four characters of a Basic credential that are read as base64: a kilobyte of it, far
 * more than a `user:password` takes. A longer credential is read as a {@link LONG_CREDENTIAL} instead.
 */
const MAX_BASIC_GROUPS = 256

/** Whole groups of four base64 characters, with their padding. */
const BASE64_GROUPS = `(?:[A-Za-z0-9+/]{4}){1,${MAX_BASIC_GROUPS}}(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?`

/** Not followed by more of a word: a full stop that ends the sentence may follow. */
const END_OF_CREDENTIAL = `(?!${CREDENTIAL_LAST}|\\.${CREDENTIAL})`

/**
 * The credential of an explicit `Authorization: Basic` header, at any length: base64 of `user:password`,
 * whole groups of four with their padding. `a:b` encodes to four characters, so no length floor applies.
 * It must look encoded (a digit, `+`, `/` or `=`, or, letters alone, two capitals at most one small
 * letter apart beside small letters): a word of prose (`Basic auth`, `Basic Auth`, `Basic AuthData`) does not.
 */
const BASIC_CREDENTIAL =
  `(?:(?=[A-Za-z]*[0-9+/=])|(?=[A-Za-z0-9+/]*?[A-Z][a-z]?[A-Z])(?=[A-Z0-9+/=]*[a-z]))${BASE64_GROUPS}${END_OF_CREDENTIAL}`

/**
 * A word as a pattern that matches it in any case.
 *
 * Why it exists: HTTP header names and schemes are case-insensitive, so a client may send
 * `authorization: bearer …`. Used to build the patterns of {@link SECRET_RULES} for `Authorization` headers.
 *
 * @param word - Letters alone.
 * @returns A pattern source in which each letter is a class of both its cases.
 *
 * @example
 * anyCase('Basic') // '[Bb][Aa][Ss][Ii][Cc]'
 */
const anyCase = (word: string) =>
  word.replace(/[A-Za-z]/g, letter => `[${letter.toUpperCase()}${letter.toLowerCase()}]`)

/** The scheme of a bearer token's header, in any case. */
const BEARER_SCHEME = anyCase('Bearer')

/** The header and scheme of a basic credential, in any case, with a tab or spaces after the colon. */
const BASIC_SCHEME = `${anyCase('Authorization')}:[ \\t]*${anyCase('Basic')}`

/**
 * Whether the credential of an `Authorization: Basic` header is base64 of `user:password`: printable
 * characters with a colon among them.
 *
 * Why it exists: a Basic credential of letters alone, with nothing that looks encoded (`YjphYmdh`), is
 * still one, and no pattern can tell it from a word of prose; decoding it can. Either side of the colon
 * may be empty: a token is sent as `:token` or as `token:` where there is no user name or no password.
 * Called through {@link SecretRule.accepts} of the rule that goes by what a credential decodes to.
 *
 * @param credential - The header's credential: whole groups of four base64 characters, padded or not.
 * @returns
 * - true: it decodes to a user name, a colon and a password (either may be empty)
 * - false: it decodes to anything else, or is no base64 at all
 *
 * @example
 * decodesToUserAndPassword('YjphYmdh') // true: `b:abga`
 * decodesToUserAndPassword('OmlhYmdh') // true: `:iabga`, no user name
 * decodesToUserAndPassword('AuthData') // false
 */
function decodesToUserAndPassword(credential: string): boolean {
  try {
    return /^[\x20-\x7e]*:[\x20-\x7e]*$/.test(atob(credential))
  } catch {
    // Not base64 after all
    return false
  }
}

/**
 * One shape a secret takes in text.
 *
 * Why it exists: a secret is recognized by its shape (a provider's prefix, a parameter's name, a
 * header), and each shape needs its own way to mask it so that what stays tells what it was. Used
 * by {@link maskSecrets} for tool results and by {@link findLiteralSecret} for shell commands.
 */
export type SecretRule = {
  /** What the value is, in the words a notice uses. */
  kind: string
  /** Finds every occurrence. Always global; its groups are what {@link SecretRule.replacement} keeps. */
  pattern: RegExp
  /** What takes the place of a match: `$1`, `$2` are the pattern's groups, the rest is literal. */
  replacement: string
  /** True for a shape certain enough to refuse a shell command that spells it out. */
  isBlocking: boolean
  /**
   * What refuses a shell command, when only a part of what {@link SecretRule.pattern} masks is certain
   * enough: a narrower pattern, always global like `pattern`, tested against the command in place of it.
   * Output is still masked by `pattern`, so a wide shape can mask what only looks like a secret and
   * refuse nothing but the certain part. Only for a rule with `isBlocking`.
   */
  blockingPattern?: RegExp
  /**
   * Asked about each match, when there is one, and may say it is no secret after all: the match then
   * stays as it is. For what a pattern alone cannot tell, such as what a value decodes to, or can tell
   * only by reading a long run again from every place a match could start, such as whether a key holds
   * a digit.
   *
   * @param groups - The whole match first, then its groups; a group that took no part is an empty string.
   * @returns Whether the match is a secret.
   */
  accepts?: (groups: readonly string[]) => boolean
}

/**
 * The shapes, in the order they are applied: a later rule never matches what an earlier one left.
 *
 * Shapes that only suggest a secret by a name (`PASSWORD=`, `"token":`) ask for a value that looks
 * made by a machine, so a local `POSTGRES_PASSWORD=postgres` stays readable, and they never refuse
 * a command: `PGPASSWORD=app123 psql …` is an ordinary thing to run. The same goes for a credential
 * that is only judged to look made by a machine (a short `Basic` credential, a token of letters
 * alone): it is masked in output, and a command that spells it out runs.
 *
 * The Bridge of the desktop-walkthrough skill (`skills/desktop-walkthrough/hooks/secrets.ts` in
 * ryota-murakami/dotfiles) keeps a copy of these shapes, because a hooks module may import only its
 * own files: a change to one is made in the other too.
 */
export const SECRET_RULES: readonly SecretRule[] = [
  {
    kind: 'private key',
    pattern: /-----BEGIN ([A-Z ]*)PRIVATE KEY-----[\s\S]*?-----END \1PRIVATE KEY-----/g,
    replacement: `-----BEGIN $1PRIVATE KEY-----${MASK}-----END $1PRIVATE KEY-----`,
    isBlocking: true,
  },
  {
    // The head of a key whose end was cut off (`head -5 id_rsa`)
    kind: 'private key',
    pattern: /-----BEGIN ([A-Z ]*)PRIVATE KEY-----[A-Za-z0-9+/=\s]{40,}/g,
    replacement: `-----BEGIN $1PRIVATE KEY-----${MASK}`,
    isBlocking: false,
  },
  {
    // Authorization headers that carry the credential itself: a Bearer token, or a Basic credential of any
    // length, in any case (HTTP allows a tab as well as spaces around the scheme, and a trace keeps them).
    // Only one of the two groups takes part, so `$1$2` is the scheme that matched
    kind: 'bearer token',
    pattern: new RegExp(
      `\\b(?:(${BEARER_SCHEME})[ \\t]+${REFERENCE}${MACHINE_MADE_CREDENTIAL}${LONG_CREDENTIAL}` +
        // A short padded credential, or one as long as a Bearer token in any spelling (unpadded, base64url)
        `|(${BASIC_SCHEME})[ \\t]+${REFERENCE}(?:${BASIC_CREDENTIAL}|${MACHINE_MADE_CREDENTIAL}${LONG_CREDENTIAL}))`,
      'g',
    ),
    replacement: `$1$2 ${MASK}`,
    isBlocking: true,
    // A command is refused for a credential of sixteen characters or more with a digit, as it always was,
    // but only masked for what merely looks made by a machine (a short Basic credential, letters alone)
    blockingPattern: new RegExp(
      `\\b(?:${BEARER_SCHEME}|${BASIC_SCHEME})[ \\t]+${REFERENCE}(?=${CREDENTIAL}*\\d)${LONG_CREDENTIAL}`,
      'g',
    ),
  },
  {
    // A Basic credential the shape above leaves (letters alone, nothing that looks encoded) is still one
    // when it decodes to `user:password`: decided by decoding it, which no pattern can
    kind: 'bearer token',
    pattern: new RegExp(`\\b(${BASIC_SCHEME})[ \\t]+${REFERENCE}(${BASE64_GROUPS})${END_OF_CREDENTIAL}`, 'g'),
    replacement: `$1 ${MASK}`,
    isBlocking: false,
    accepts: groups => decodesToUserAndPassword(groups[2] ?? ''),
  },
  {
    // Header and payload both begin with base64 `{"`
    kind: 'JSON Web Token',
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
    replacement: `eyJ${MASK}`,
    isBlocking: true,
  },
  {
    // Keys known by a prefix whose body is letters and digits alone: GitHub, npm, Hugging Face, Groq,
    // Replicate, Linear, Notion, Supabase, PostHog, Shopify, Stripe, Tavily, xAI, Perplexity, DigitalOcean
    kind: 'API key',
    pattern:
      /\b(gh[pousr]_|npm_|hf_|gsk_|r8_|lin_api_|ntn_|sbp_|phx_|shp(?:at|ss|ca|pa)_|whsec_|(?:sk|rk)_(?:live|test)_|tvly-(?:dev-)?|xai-|pplx-|dop_v1_)[A-Za-z0-9]{20,}/g,
    replacement: `$1${MASK}`,
    isBlocking: true,
  },
  {
    // Keys known by a prefix whose body also has `-` and `_`: OpenAI, Anthropic, GitHub fine-grained,
    // GitLab, Slack, 1Password service accounts, Sentry, Figma. A key has a digit somewhere in its body;
    // letters and dashes alone (`sk-learn-…`) are prose. The digit is looked for in the body once it is
    // matched, not ahead of it: a look ahead has to read the whole run again from every `sk-` inside it
    kind: 'API key',
    pattern:
      /\b(sk-(?:ant-|proj-|svcacct-)?|github_pat_|glpat-|xox[abeprs]-|ops_eyJ|sntry[su]_|figd_)([A-Za-z0-9_-]{20,})/g,
    replacement: `$1${MASK}`,
    isBlocking: true,
    accepts: groups => /\d/.test(groups[2] ?? ''),
  },
  {
    // Keys whose prefix is short, so the whole shape is asked for: Google API keys, Google OAuth access
    // tokens, SendGrid keys (two parts), Resend keys (two parts)
    kind: 'API key',
    pattern:
      /\b(AIza(?=[0-9A-Za-z_-]{35})|ya29\.(?=[A-Za-z0-9._-]{30})|SG\.(?=[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16})|re_(?=[A-Za-z0-9]{6,}_[A-Za-z0-9]{16}))[A-Za-z0-9._-]{16,}/g,
    replacement: `$1${MASK}`,
    isBlocking: true,
  },
  {
    // An access key id is not the secret itself, so a command may name one; it is still masked in output
    kind: 'AWS access key id',
    pattern: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g,
    replacement: `$1${MASK}`,
    isBlocking: false,
  },
  {
    kind: 'webhook address',
    pattern: /(https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/|https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/)[A-Za-z0-9_-]{20,}/g,
    replacement: `$1${MASK}`,
    isBlocking: true,
  },
  {
    // `?signature=…`, `&access_token=…`, and the same under a service's own name (`?tavilyApiKey=…`)
    kind: 'token in a link',
    pattern: new RegExp(
      `([?&]${NOT_A_PAGE_TOKEN}[A-Za-z0-9_.-]*(?:signature|sig|token|api[_-]?key|secret|password|passwd|credentials?)=)${URL_REFERENCE}${mixed(URL_VALUE)}${URL_VALUE}{16,}`,
      'gi',
    ),
    replacement: `$1${MASK}`,
    isBlocking: true,
  },
  {
    // `scheme://user:password@host`, the scheme read up to MAX_SCHEME_CHARS characters: its first letter, then the rest
    kind: 'password in a connection string',
    pattern: new RegExp(
      `(\\b[a-z][a-z0-9+.-]{0,${MAX_SCHEME_CHARS - 1}}:\\/\\/[^\\s:@/]+:)${REFERENCE}${mixed('[^\\s@/]')}[^\\s@/]{8,}(@)`,
      'gi',
    ),
    replacement: `$1${MASK}$2`,
    isBlocking: false,
  },
  {
    // `NAME=value` where the name says secret
    kind: 'secret in an environment variable',
    pattern: new RegExp(
      `\\b(?![A-Za-z0-9_]*(?:PAGE|NEXT|CONTINUATION|CURSOR|SYNC)_?TOKEN=)([A-Za-z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|ACCESS_KEY|PRIVATE_KEY|CREDENTIALS?))=(["']?)${REFERENCE}${mixed(NAMED_VALUE)}${NAMED_VALUE}{12,}\\2(?=$|[\\s;&|)\\]},])`,
      'gm',
    ),
    replacement: `$1=$2${MASK}$2`,
    isBlocking: false,
  },
  {
    // `"apiKey": "value"` in JSON, where the key says secret
    kind: 'secret in a JSON value',
    pattern: new RegExp(
      `("${NOT_A_PAGE_TOKEN}[A-Za-z0-9_.-]*(?:api[_-]?key|private[_-]?key|token|secret|password|passwd|credentials?)"\\s*:\\s*")${REFERENCE}${mixed('[^"\\s]')}[^"\\s]{12,}(")`,
      'gi',
    ),
    replacement: `$1${MASK}$2`,
    isBlocking: false,
  },
]
