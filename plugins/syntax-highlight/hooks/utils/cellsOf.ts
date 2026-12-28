/** Characters a terminal draws two cells wide: CJK, full-width forms and emoji. */
const WIDE = /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|[\u{1F300}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}\u{20000}-\u{3FFFD}]/u

/**
 * How many terminal cells a character takes. Called wherever a row's width is counted: {@link wrappedRows}, and the hooks
 * module's own counts of an Output block.
 *
 * @param character - One character (a whole code point).
 * @returns 2 for a wide character, else 1
 * @example
 * cellsOf('a') // => 1
 * cellsOf('あ') // => 2
 */
export const cellsOf = (character: string) => (WIDE.test(character) ? 2 : 1)
