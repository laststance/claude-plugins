import { visibleText } from '../../utils/visibleText'

/**
 * Makes the name of a file or a branch, or an error message, drawable in one row; every such text goes through it.
 *
 * @param text - Any text; a file name can hold a line feed.
 * @example
 * visibleName('a\nb') // => 'a␊b'
 */
export const visibleName = (text: string) => visibleText(text).replaceAll('\n', '␊')
