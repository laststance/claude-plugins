import { visibleText } from '../utils/visibleText'

/**
 * Makes a text what the field of a chat can take. `Input` refuses control characters, and with them the whole chat. It takes a
 * tab, which must stay one, since Enter sends what the field holds.
 *
 * @param text - What was typed or pasted before.
 * @returns The text with each other control character as its symbol.
 * @example
 * fieldText('all:\n\tmake') // => 'all:\n\tmake'
 */
export const fieldText = (text: string) => text.split('\t').map(visibleText).join('\t')
