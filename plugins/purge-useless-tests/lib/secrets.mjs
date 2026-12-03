/** The characters of an `Authorization` header's credential. */
const CREDENTIAL = "[A-Za-z0-9._~+/=-]";

/**
 * A credential that looks made by a machine: it has a digit, or, letters alone, two capitals at
 * most one small letter apart beside small letters. A word of prose after `Bearer` has neither.
 */
const MACHINE_MADE = `(?:(?=${CREDENTIAL}*\\d)|(?=${CREDENTIAL}*?[A-Z][a-z]?[A-Z])(?=[A-Z0-9._~+/=-]*[a-z]))`;

/** The start of a value that stands for a secret without being one: a variable, a substitution, a placeholder. */
const NOT_A_REFERENCE = "(?![$`{<%])";

/** The characters of a value that only its variable's name gives away; a bracket, a dot or a backslash means code. */
const NAMED_VALUE = "[A-Za-z0-9_+\\/=~@%!^#*-]";

/** A value that has a letter and a digit, as one made by a machine does; `postgres` or `changeme` do not. */
const mixed = (characters) => `(?=${characters}*\\d)(?=${characters}*[A-Za-z])`;

/**
 * Fixed shapes that services give their keys and tokens.
 *
 * The provider prefixes follow the ones `plugins/secret-guard/hooks/constants.ts` masks. A shape
 * that catches more than the key itself is no harm here: a file kept back is only a test that is
 * not judged.
 */
const KEY_SHAPES = [
  // Private keys in text form, whatever the algorithm, and PGP private key blocks
  /-{5}BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-{5}/,
  /-{5}BEGIN PGP PRIVATE KEY BLOCK-{5}/,
  // AWS access keys
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  // GitHub, GitLab, npm, Slack
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bglpat-[A-Za-z0-9_-]{18,}/,
  /\bnpm_[A-Za-z0-9]{30,}/,
  /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/,
  // Stripe, Google, Vercel, and the `sk-` family (OpenAI, Anthropic and others)
  /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}/,
  /\bAIza[0-9A-Za-z_-]{35}/,
  /\bvc[a-z]?k_[A-Za-z0-9]{16,}/,
  /\bsk-[A-Za-z0-9_-]{20,}/,
  // Hugging Face, Groq, Replicate, Linear, Notion, Supabase, PostHog, Shopify, Stripe webhook secrets,
  // Tavily, xAI, Perplexity, DigitalOcean: a prefix and a body of letters and digits
  /\b(?:hf_|gsk_|r8_|lin_api_|ntn_|sbp_|phx_|shp(?:at|ss|ca|pa)_|whsec_|tvly-(?:dev-)?|xai-|pplx-|dop_v1_)[A-Za-z0-9]{20,}/,
  // Sentry, Figma, 1Password service accounts: a body that also has `-` and `_`
  /\b(?:sntry[su]_|figd_|ops_eyJ)[A-Za-z0-9_-]{20,}/,
  // SendGrid and Resend keys (two parts), Google OAuth access tokens
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/,
  /\bre_[A-Za-z0-9]{6,}_[A-Za-z0-9]{16,}/,
  /\bya29\.[A-Za-z0-9._-]{30,}/,
  // Slack and Discord webhook addresses, which are the secret
  /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9_-]{20,}/,
  /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}/,
  // JSON web tokens
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}/,
  // An address with a user name and a password
  /\b[A-Za-z][A-Za-z0-9+.-]{0,30}:\/\/[^\s/:@"'`]{1,200}:[^\s/@"'`]{1,200}@/,
  // A Bearer token of sixteen characters or more that looks made by a machine, in any letter case
  new RegExp(`\\b[Bb][Ee][Aa][Rr][Ee][Rr][ \\t]+${NOT_A_REFERENCE}${MACHINE_MADE}(?=${CREDENTIAL}{16})${CREDENTIAL}*`),
  // A token in a link's query: `?access_token=…`, `&api_key=…`, `?signature=…`
  new RegExp(
    `[?&](?![A-Za-z0-9_.-]*(?:page|next|continuation|cursor|sync)[_-]?token\\b)[A-Za-z0-9_.-]*(?:signature|sig|token|api[_-]?key|secret|password|passwd|credentials?)=(?![$\`{<])${mixed("[A-Za-z0-9._~%+/=-]")}[A-Za-z0-9._~%+/=-]{16,}`,
    "i",
  ),
  // A value assigned in the shell or an env file to a variable named like a secret: `API_TOKEN=…`, quoted or not
  new RegExp(
    `\\b(?![A-Za-z0-9_]*(?:PAGE|NEXT|CONTINUATION|CURSOR|SYNC)_?TOKEN=)[A-Za-z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|ACCESS_KEY|PRIVATE_KEY|CREDENTIALS?)=(["']?)${NOT_A_REFERENCE}${mixed(NAMED_VALUE)}${NAMED_VALUE}{12,}\\1(?=$|[\\s;&|)\\]},])`,
    "m",
  ),
];

/**
 * A secret by the name it is given: `API_KEY = "…"`, `password: '…'`, `const token: string = "…"`.
 * The quoted value may hold spaces (a passphrase), but not a line break.
 */
const NAMED_SECRET =
  /(?:api[_-]?key|secret|token|passw(?:or)?d|passphrase|credential|private[_-]?key)\w{0,20}["'`]?[^\n"'`]{0,60}?[:=]\s{0,4}["'`][^"'`\n]{8,}["'`]/i;

/**
 * Says whether text has an `Authorization: Basic` header with a credential in it.
 *
 * Exists because a Basic credential is base64 of `user:password`, and a short one of letters alone
 * has no shape a pattern can tell from a word: decoding it can. Called by {@link holdsCredential}.
 *
 * @param text - File contents.
 * @returns True when a credential after `Authorization: Basic` decodes to printable text with a colon in it.
 */
function holdsBasicCredential(text) {
  // The header as a raw line, in a JavaScript object (`Authorization: 'Basic …'`) or in JSON (`"Authorization": "Basic …"`)
  // `headers.set('Authorization', 'Basic …')` has a comma between the name and the value
  for (const match of text.matchAll(/\bAuthorization["'`]?[ \t]*[:=,][ \t]*["'`]?[ \t]*Basic[ \t]+([A-Za-z0-9+/]{4,}={0,2})/gi)) {
    // User and password may be any text: only a decoded value with a colon and no control character, as UTF-8, counts
    const decoded = Buffer.from(match[1], "base64").toString("utf8");
    if (/^[^\x00-\x1f\x7f�]*:[^\x00-\x1f\x7f�]*$/u.test(decoded)) return true;
  }
  return false;
}

/**
 * Says whether text looks as if it holds a credential.
 *
 * Exists because the file's type alone cannot tell code from code with a key in it, and the
 * cost of being wrong is one-sided: a file kept back is only a test that is not judged. It
 * knows common shapes, not every secret. Runs at turn end on both files of a request;
 * called by `onStop`.
 *
 * @param text - File contents.
 * @param gatewayKey - The configured gateway key, which must never be sent as file contents.
 * @returns True when a known shape, or the gateway key itself, is in the text.
 *
 * @example
 * ```js
 * holdsCredential('export const PASSWORD = "correct-horse";', ""); // true
 * ```
 */
export function holdsCredential(text, gatewayKey) {
  // A key too short to be one would match by chance
  if (gatewayKey.length >= 8 && text.includes(gatewayKey)) return true;
  return KEY_SHAPES.some((shape) => shape.test(text)) || NAMED_SECRET.test(text) || holdsBasicCredential(text);
}
