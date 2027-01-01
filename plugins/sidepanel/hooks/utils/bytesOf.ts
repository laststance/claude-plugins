/**
 * Counts the bytes a value takes as JSON text in UTF-8, where a Japanese letter takes three.
 *
 * @param value - JSON data.
 * @returns The bytes; 0 for `undefined`, which JSON does not have.
 * @example
 * bytesOf('仕様') // => 8
 */
export function bytesOf(value: unknown): number {
  const text = JSON.stringify(value) ?? ''
  let bytes = 0
  for (const letter of text) {
    const code = letter.codePointAt(0) ?? 0
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
  }
  return bytes
}
