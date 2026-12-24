/**
 * Writes what a worker is told after a refusal; {@link register} sends it, because a refusal ends the worker's turn with
 * an empty answer.
 *
 * @param title - The refused action, as {@link refusedTitle} names it.
 * @returns The message.
 * @example
 * continueText('touch a (BypassSandbox)')
 * // => 'Policy refused this action: touch a (BypassSandbox). Do not retry it, …'
 */
export const continueText = (title: string): string =>
  `Policy refused this action: ${title}. Do not retry it, and do not look for a way around it. Go on without it and finish your report.`
