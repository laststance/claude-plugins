/**
 * Takes the text out of whatever was thrown; every `catch` that tells somebody the reason calls it.
 *
 * @param error - What was thrown.
 * @returns Its message, or the thing itself as text.
 * @example
 * messageOf(new Error('spawn agy ENOENT')) // => 'spawn agy ENOENT'
 */
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
