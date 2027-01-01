import type { EngineInterface } from 'claude-code'

import { movePanel } from '../panel/movePanel'
import { changePanel } from '../panel/panelState'
import { cutToCells } from '../utils/cutToCells'
import { QUESTION_CHARACTERS, TITLE_CELLS, TITLE_TIMEOUT_MS } from './constants'

/** What the title is asked with. */
const TITLE_RULES =
  'Write a title for a chat that begins with the message you get. At most five words, in the language of the message, without quotation marks and without a full stop. Answer with the title alone.'

/**
 * Names the tab of a chat after its first question: at once with the question's first words, then with a short title from
 * Haiku. Without an answer from Haiku the first words stay.
 *
 * @param $ - The engine interface.
 * @param tabId - The chat's tab.
 * @param question - The first question.
 */
export async function nameChat($: EngineInterface, tabId: string, question: string): Promise<void> {
  const sessionId = await $.session.id()
  const [firstLine = ''] = question.trim().split('\n')
  await changePanel($, panel => movePanel(panel, { kind: 'name', id: tabId, title: cutToCells(firstLine, TITLE_CELLS) }))
  const answer = await $.model
    .complete({ model: 'haiku', system: TITLE_RULES, prompt: question.slice(0, QUESTION_CHARACTERS), maxTokens: 50, timeoutMs: TITLE_TIMEOUT_MS })
    .catch(() => undefined)
  if (answer?.isAnswered !== true) return
  const title = answer.text.trim().split('\n')[0]?.replace(/^["'「『“]+|["'」』”.。]+$/g, '') ?? ''
  // All reads of one dispatch give the state of one moment, so what happened meanwhile is seen only from a new one
  if (title !== '') void $.clock.after(0, () => renameChat($, tabId, cutToCells(title, 2 * TITLE_CELLS), sessionId))
}

/** Gives the tab its title, unless another session has begun since, whose tabs count from `tab-1` again. */
async function renameChat($: EngineInterface, tabId: string, title: string, sessionId: string): Promise<void> {
  if ((await $.session.id()) !== sessionId) return
  await changePanel($, panel => movePanel(panel, { kind: 'name', id: tabId, title }))
}
