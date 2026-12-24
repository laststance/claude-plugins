import { QUESTION_MARK } from '../constants'

/**
 * Reads from a worker's answer whether it asks something; {@link register} calls it when a turn has ended.
 *
 * @param text - The answer.
 * @returns The question without its mark, or `undefined` when the last line asks nothing.
 * @example
 * questionIn('Two candidates.\nQUESTION: which one?') // => 'which one?'
 * questionIn('Done.') // => undefined
 */
export function questionIn(text: string): string | undefined {
  const lastLine = text.trimEnd().split('\n').pop() ?? ''
  return lastLine.startsWith(QUESTION_MARK) ? lastLine.slice(QUESTION_MARK.length).trim() : undefined
}
