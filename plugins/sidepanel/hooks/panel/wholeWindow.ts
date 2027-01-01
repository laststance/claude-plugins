import type { EngineInterface } from 'claude-code'

import { afterDrawing } from '../utils/afterDrawing'
import { PANE, PANE_ID, WHOLE_WINDOW_TIMEOUT_MS, WIDEST_DOCK } from './constants'
import { changeWhole, getWhole } from './panelState'

/** True while a press on `⤢` takes the draft out of the prompt, so that a second one does not take the emptied prompt for it. */
let isTaking = false

/** True while a draft is on its way back into the prompt, so that two events do not fill it in twice. */
let isReturning = false

/**
 * Gives the panel the whole window; a press on `⤢` runs it.
 *
 * Claude Code seats a pane there only over an empty prompt, so the draft waits in `$.state`, where a reload of the mod does
 * not lose it.
 *
 * @param $ - The engine interface of the press: Claude Code gives the whole window only to what the person asked for.
 */
export async function enterWholeWindow($: EngineInterface): Promise<void> {
  if (isTaking) return
  isTaking = true
  try {
    await takeDraft($)
  } finally {
    isTaking = false
  }
  await $.ui.open({ ...PANE, placement: 'full' })
  // A question to the person can take the window first; the draft must not wait for a seat that never comes
  void $.clock.after(WHOLE_WINDOW_TIMEOUT_MS, () => returnFrom($, ['opening']))
}

/** Moves the draft from the prompt into `$.state`, behind one that is there still because the prompt has not taken it back. */
async function takeDraft($: EngineInterface): Promise<void> {
  const { text } = await $.prompt.read()
  const held = (await getWhole($))?.draft ?? ''
  await changeWhole($, () => ({ phase: 'opening' as const, draft: held + text }))
  // Under a question to the person the prompt stays as it is, and then it must not get its own text once more
  if (text !== '' && !(await $.prompt.fill({ text: '' })).isFilled) await changeWhole($, () => ({ phase: 'opening' as const, draft: held }))
}

/**
 * Notes where the panel is drawn now. The panel's drawing calls it each time, since leaving by Esc raises no event; the
 * work itself waits for the drawing to end, because a drawing may not write.
 *
 * @param $ - The engine interface of the drawing.
 * @param isWhole - Whether the panel has the whole window.
 */
export async function noteSeat($: EngineInterface, isWhole: boolean): Promise<void> {
  const whole = await getWhole($)
  if (whole?.phase === 'opening' && isWhole) afterDrawing($, () => changeWhole($, now => (now?.phase === 'opening' ? { ...now, phase: 'open' } : now)))
  if (whole?.phase === 'open' && !isWhole) afterDrawing($, () => settleBesideChat($))
}

/**
 * Ends the time in the whole window after Esc. For Claude Code the panel still wants the whole window then, and a click into one
 * of its fields would give it back; asked for beside the chat, it stays there.
 *
 * @param $ - The engine interface.
 */
async function settleBesideChat($: EngineInterface): Promise<void> {
  await returnFrom($, ['open'])
  await $.ui.open({ ...PANE, columns: WIDEST_DOCK })
}

/**
 * Gives the draft back when the panel goes away in the whole window: nothing is drawn beside the chat then that could do it.
 * Hiding the panel, closing its last tab and the end of the session call it.
 *
 * @param $ - The engine interface.
 */
export async function leaveWholeWindow($: EngineInterface): Promise<void> {
  await returnFrom($, ['opening', 'open'])
}

/**
 * Ends the time in the whole window: the draft starts its way back.
 *
 * @param $ - The engine interface.
 * @param phases - Those to leave; another one means that somebody else was faster.
 */
async function returnFrom($: EngineInterface, phases: readonly ('opening' | 'open')[]): Promise<void> {
  await changeWhole($, now => (phases.some(phase => phase === now?.phase) && now !== null ? { ...now, phase: 'returning' as const } : now))
  await returnDraft($)
}

/**
 * Puts the draft back into the prompt, ahead of anything typed since.
 *
 * Runs when the panel stands beside the chat again, and each time the session's state changes after that: the prompt takes
 * nothing while a question to the person is open.
 *
 * @param $ - The engine interface.
 */
export async function returnDraft($: EngineInterface): Promise<void> {
  const whole = await getWhole($)
  if (whole?.phase !== 'returning' || isReturning) return
  isReturning = true
  try {
    const typed = await $.prompt.read()
    // Nothing was taken out, so nothing goes back
    const isBack = whole.draft === '' || (await $.prompt.fill({ text: whole.draft + typed.text })).isFilled
    if (isBack) await changeWhole($, () => null)
  } finally {
    isReturning = false
  }
}
