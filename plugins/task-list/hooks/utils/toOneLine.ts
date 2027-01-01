import { MAX_CHARACTERS } from '../constants'

/**
 * Makes one drawable row of a text Claude wrote: the engine refuses a whole drawing over one control character.
 *
 * @param text - The text, unchecked.
 * @returns The text on one line, cut to the longest row; empty when it is no text.
 * @example
 * toOneLine('Run\n the tests') // => 'Run the tests'
 */
export function toOneLine(text: unknown): string {
  // Claude may leave the field out or send a number; an empty text is then not drawn
  if (typeof text !== 'string') return ''
  const line = text.replace(/\s+/g, ' ').replace(/\p{Cc}/gu, '').trim()
  return [...line].slice(0, MAX_CHARACTERS).join('')
}
