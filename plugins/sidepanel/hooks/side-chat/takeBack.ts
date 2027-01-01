/**
 * Puts questions that wait back into the draft. It runs for `×` on one of them, and for all when nothing can go out any more:
 * in a later session a question must not be asked by itself.
 *
 * @param questions - The questions, oldest first.
 * @param draft - What was typed since.
 * @returns The new draft, each question on lines of its own over what was typed since.
 * @example
 * takeBack(['Why Tauri?', 'Since when?'], 'And') // => 'Why Tauri?\nSince when?\nAnd'
 */
export const takeBack = (questions: readonly string[], draft: string) => [...questions, draft].filter(text => text !== '').join('\n')
