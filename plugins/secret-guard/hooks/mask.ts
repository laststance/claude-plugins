import { MASK, MAX_SCANNED_CHARS, SECRET_RULES, type SecretRule } from './constants'

/** A text with its secrets masked, and what was masked: each kind with how many times. */
export type Masked = {
  text: string
  /** Kind of secret, then how many values of it were masked; empty when the text had none. */
  found: Map<string, number>
}

/** One value that was masked: its kind, the text the mask stands for, and what the masked text shows. */
export type MaskedValue = {
  /** Kind of secret ("API key"). */
  kind: string
  /** The text that `•••` stands for. It must never reach the model, the screen or the transcript. */
  value: string
  /** What took the match's place (`sk-ant-•••`, `Bearer •••`); empty when `value` is the whole match. */
  shown: string
}

/**
 * Takes out of a match the text that `•••` stands for.
 *
 * Why it exists: a rule keeps a prefix or a name readable around the mask, so a match is more than
 * what was hidden. Putting the value back where `•••` is gives the match again. Called by
 * {@link maskSecrets} for each value it masks, when the caller collects values.
 *
 * @param match - The text the rule matched.
 * @param shown - The text that replaces it, with the rule's groups filled in.
 * @returns The hidden text and `shown`. The whole match with an empty `shown` when the shown text does
 *   not frame it, and for a PEM block, which is used with its first and last lines.
 *
 * @example
 * hiddenIn('Bearer a1b2c3', 'Bearer •••') // { value: 'a1b2c3', shown: 'Bearer •••' }
 */
function hiddenIn(match: string, shown: string): Pick<MaskedValue, 'value' | 'shown'> {
  const maskIndex = shown.indexOf(MASK)
  const before = shown.slice(0, Math.max(maskIndex, 0))
  const after = maskIndex === -1 ? '' : shown.slice(maskIndex + MASK.length)
  const isFramed =
    maskIndex !== -1 &&
    !match.startsWith('-----BEGIN ') &&
    match.length > before.length + after.length &&
    match.startsWith(before) &&
    match.endsWith(after)
  return isFramed ? { value: match.slice(before.length, match.length - after.length), shown } : { value: match, shown: '' }
}

/**
 * The whole match and its groups, from the arguments `String.prototype.replace` gives its callback.
 *
 * Why it exists: {@link maskSecrets} hands the groups to {@link SecretRule.accepts} and to the rule's
 * replacement. Called once for each match of each rule.
 *
 * @param callbackArguments - The match, then one argument per group (undefined for a group that took no
 *   part), then the match's position (a number) and the text.
 * @returns The match and its groups, a group that took no part as an empty string.
 *
 * @example
 * groupsOf(['sk-abc', 'sk-', undefined, 12, 'a sk-abc']) // ['sk-abc', 'sk-', '']
 */
function groupsOf(callbackArguments: readonly unknown[]): string[] {
  // The match's position, the first number, ends the groups
  const positionIndex = callbackArguments.findIndex(argument => typeof argument === 'number')
  return callbackArguments.slice(0, positionIndex).map(group => (typeof group === 'string' ? group : ''))
}

/**
 * Whether a match of a rule is a secret: always, unless the rule asks about each match.
 *
 * @param rule - The rule that found the match.
 * @param groups - The whole match, then its groups.
 * @returns False when the rule's {@link SecretRule.accepts} turns the match down.
 */
function isSecret(rule: SecretRule, groups: readonly string[]): boolean {
  return rule.accepts === undefined || rule.accepts(groups)
}

/**
 * Whether a text holds a match that a rule takes for a secret certain enough to refuse a command.
 *
 * Why it exists: {@link findLiteralSecret} asks it of each rule that refuses a command. A rule with
 * {@link SecretRule.accepts} has to be asked about each match, so every match is read; any other rule
 * needs one search.
 *
 * @param rule - The rule to look for.
 * @param text - The text to look in.
 * @returns Whether at least one match is a secret.
 */
function hasSecret(rule: SecretRule, text: string): boolean {
  // A rule that masks more than it refuses has a narrower pattern for commands
  const pattern = rule.blockingPattern ?? rule.pattern
  // `search` ignores where a global pattern stopped last time
  if (rule.accepts === undefined) return text.search(pattern) !== -1
  // A copy of the pattern, so that `lastIndex` of the shared one stays untouched
  for (const match of text.matchAll(new RegExp(pattern))) {
    if (rule.accepts(Array.from(match, group => group ?? ''))) return true
  }
  return false
}

/**
 * Masks every secret in a text.
 *
 * Why it exists: a tool's result is read by the model and written to the transcript, and a value
 * that reaches either cannot be taken back. Called by the hooks in {@link register} for every text
 * a tool returns and every row the conversation keeps.
 *
 * @param text - What a tool printed, a file's content, a message.
 * @param values - Receives each value that is masked, in the order the rules find them. Leave it out to
 *   collect none.
 * @returns The text with each secret replaced by `•••` behind what names it (`sk-ant-•••`,
 *   `?token=•••`), and the kinds that were found. The same text when it holds none.
 *
 * @example
 * maskSecrets('GET /verify?expires=1&signature=0f3a9c…').text // 'GET /verify?expires=1&signature=•••'
 */
export function maskSecrets(text: string, values?: MaskedValue[]): Masked {
  const found = new Map<string, number>()
  // Megabytes of text are a file's bytes: nothing reads them, and scanning them holds the session up
  if (text.length > MAX_SCANNED_CHARS) return { text, found }
  let shown = text
  for (const rule of SECRET_RULES) {
    let hits = 0
    shown = shown.replace(rule.pattern, (...callbackArguments: unknown[]) => {
      const groups = groupsOf(callbackArguments)
      // A match the rule turns down is no secret after all: it stays as it is, and is not counted
      if (!isSecret(rule, groups)) return groups[0] ?? ''
      hits += 1
      // `$1`, `$2` stand for the pattern's groups: the prefix or the name that stays readable
      const replaced = rule.replacement.replace(/\$(\d)/g, (_, group: string) => groups[Number(group)] ?? '')
      values?.push({ kind: rule.kind, ...hiddenIn(groups[0] ?? '', replaced) })
      return replaced
    })
    if (hits > 0) found.set(rule.kind, (found.get(rule.kind) ?? 0) + hits)
  }
  return { text: shown, found }
}

/**
 * Names the kind of secret a shell command spells out, if it does.
 *
 * Why it exists: a command is shown on screen and stays in the transcript, so a secret belongs in
 * something the command reads (an environment variable, a file, a password manager), never in its
 * text. Only shapes that are certainly a secret count: a reference such as `$TOKEN` or
 * `"$(op read …)"`, a name-based guess such as `PGPASSWORD=app123` and a credential that only looks
 * made by a machine (a short `Basic` credential) let the command run. Called by the `tool.call` hook
 * in {@link register} before a shell command runs.
 *
 * @param command - The command as the model wrote it.
 * @returns The kind of the first secret found ("API key", "bearer token"), or undefined.
 *
 * @example
 * findLiteralSecret('curl -H "Authorization: Bearer $TOKEN" https://api.test/me') // undefined
 */
export function findLiteralSecret(command: string): string | undefined {
  return SECRET_RULES.find(rule => rule.isBlocking && hasSecret(rule, command))?.kind
}

/**
 * Says what was masked, for a notice: "1 API key", "2 API keys and 1 bearer token".
 *
 * @param found - The kinds from {@link maskSecrets}.
 * @returns The kinds with their counts, in the order they were found; never a value.
 */
export function describeFound(found: ReadonlyMap<string, number>): string {
  const parts = [...found].map(([kind, count]) => `${count} ${count === 1 ? kind : pluralize(kind)}`)
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

/** The plural of a kind: the noun that leads it takes the `s` ("tokens in a link", "API keys"). */
function pluralize(kind: string): string {
  const [head = kind, ...rest] = kind.split(/ (?=in an? )/)
  return [`${head}s`, ...rest].join(' ')
}

/** How many values a text had masked. */
export function countFound(found: ReadonlyMap<string, number>): number {
  return [...found.values()].reduce((sum, count) => sum + count, 0)
}

/** Adds the counts of one result to a running total. */
export function mergeFound(into: Map<string, number>, found: ReadonlyMap<string, number>): void {
  for (const [kind, count] of found) into.set(kind, (into.get(kind) ?? 0) + count)
}
