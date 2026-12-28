/**
 * Turns a text into one line that can be drawn: the engine refuses a whole drawing over one control character.
 * {@link workerRow} and {@link reportText} call it for text from a worker, {@link tellPerson} for the lines `/swarm-agy` answers with.
 *
 * @param text - Any text.
 * @returns The text with every run of control characters and line breaks as one space.
 * @example
 * toOneLine('ls\n-la') // => 'ls -la'
 */
export const toOneLine = (text: string): string => text.replace(/\p{Cc}+/gu, ' ').trim()
