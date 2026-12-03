/** Fixed shapes that services give their keys and tokens. */
const KEY_SHAPES = [
  // Private keys in text form, whatever the algorithm
  /-{5}BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-{5}/,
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
  // JSON web tokens
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}/,
  // An address with a user name and a password
  /\b[A-Za-z][A-Za-z0-9+.-]{0,30}:\/\/[^\s/:@"'`]{1,200}:[^\s/@"'`]{1,200}@/,
];

/** A secret by the name it is given: `API_KEY = "…"`, `password: '…'`, `const token: string = "…"`. */
const NAMED_SECRET =
  /(?:api[_-]?key|secret|token|passw(?:or)?d|passphrase|credential|private[_-]?key)\w{0,20}["'`]?[^\n"'`]{0,60}?[:=]\s{0,4}["'`][^"'`\s]{8,}["'`]/i;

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
  return KEY_SHAPES.some((shape) => shape.test(text)) || NAMED_SECRET.test(text);
}
