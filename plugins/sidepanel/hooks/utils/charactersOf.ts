/** An emoji, with the sign that makes one of a symbol, or with a skin colour. */
const EMOJI = String.raw`(?:\p{Emoji_Modifier_Base}\p{Emoji_Modifier}|\p{Extended_Pictographic}\ufe0f?)`

/** A flag of two letters, a keycap, or emoji tied together by joiners; else one code point. */
const CHARACTER = new RegExp(String.raw`\p{Regional_Indicator}{2}|.\ufe0f?\u20e3|${EMOJI}(?:\u200d${EMOJI})*|.`, 'gsu')

/**
 * Takes a text apart where it can be cut: an emoji of several code points is drawn as one, and a part of it has another width.
 * `cellsOf` counts these characters, and everything that cuts a text goes by them.
 *
 * @param text - Any text.
 * @returns The characters in order, which together are the text. A combining mark is one of its own, without a cell.
 * @example
 * charactersOf('a👍🏽') // => ['a', '👍🏽']
 */
export const charactersOf = (text: string): string[] => text.match(CHARACTER) ?? []
