import type { Message } from './readMessage'

/**
 * Takes the reason out of an error answer, in `agy`'s own words; {@link createAcpClient} puts it into what it returns.
 *
 * @param answer - An answer with an `error`.
 * @returns The reason.
 * @example
 * reasonOf({ id: 1, error: { message: 'Unknown model ID: gemini-9' } }) // => 'Unknown model ID: gemini-9'
 */
export const reasonOf = (answer: Message): string => answer.error?.message ?? 'agy gave no reason'
