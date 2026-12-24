import { BROWSER_SERVER, QUESTION_MARK } from '../constants'
import type { Rights } from '../types'

/**
 * Writes the first message of a worker: the rules it works under, then Claude's brief. {@link register} sends it when the
 * worker has started.
 *
 * @param prompt - Claude's brief.
 * @param rights - What this worker may do beyond reading.
 * @returns The message.
 * @example
 * workerText('Count the routes.', {})
 * // => 'You work for a coordinating agent, not for a person. Rules:\n- Read and search only. …\n\nThe brief:\nCount the routes.'
 */
export function workerText(prompt: string, rights: Rights): string {
  const { worktree, browserBrief } = rights
  const fileRules =
    worktree === undefined
      ? ['- Read and search only. Do not change files. Tests and builds do not run here.']
      : [
          `- Change files only inside ${worktree.path}, and only with your file tools: the shell is read-only, so tests and builds do not run here.`,
          '- You cannot delete or move files. Name the ones that should go in your report. Do not commit.',
          '- List every file you changed.',
        ]
  const browserRules =
    browserBrief === undefined
      ? []
      : [
          `- The MCP server ${BROWSER_SERVER.name} is a headless browser of your own. Open only the addresses in the brief, written as they are there, and do nothing on them that the brief does not ask for. Take screenshots without a file path.`,
        ]

  return [
    'You work for a coordinating agent, not for a person. Rules:',
    ...fileRules,
    ...browserRules,
    '- Report in the language of the brief, in at most 400 words. Name files with their line numbers.',
    `- If you are blocked, make the last line of your answer start with ${QUESTION_MARK} and stop.`,
    '',
    'The brief:',
    prompt,
  ].join('\n')
}
