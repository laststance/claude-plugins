/**
 * Writes a number of tokens for a worker row; {@link workerRow} calls it.
 *
 * @param tokens - The number.
 * @returns The number, in thousands from 1,000 on.
 * @example
 * formatTokens(870) // => '870'
 * formatTokens(41_200) // => '41k'
 */
export const formatTokens = (tokens: number): string => (tokens < 1_000 ? String(tokens) : `${Math.round(tokens / 1_000)}k`)
