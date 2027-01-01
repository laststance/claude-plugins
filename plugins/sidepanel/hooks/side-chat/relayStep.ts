import type { EngineInterface, HookStream, TurnStepChunk, TurnStepResult } from 'claude-code'

import { getLive, setLive, setLiveText } from './chatState'
import { LIVE_EVERY_MS } from './constants'

/**
 * Passes one response of a side agent on, chunk by chunk, and shows its text in the chat as it arrives. The `turn.step` hook
 * runs it for each request of a side agent.
 *
 * A turn has a response before and after each tool call, so the text joins what the turn has written until now.
 *
 * @param $ - The engine interface.
 * @param tabId - The chat of the side agent.
 * @param stream - The response.
 * @returns What the stream returns, unchanged.
 */
export async function* relayStep(
  $: EngineInterface,
  tabId: string,
  stream: HookStream<TurnStepChunk, TurnStepResult>,
): AsyncGenerator<TurnStepChunk, TurnStepResult> {
  const before = (await getLive($))[tabId]?.text ?? ''
  await setLive($, tabId, { text: before, isThinking: true })
  let arrived = ''
  let isWaiting = false
  let isOver = false
  try {
    let piece = await stream.next()
    while (piece.done !== true) {
      if (piece.value.kind === 'text') {
        arrived += piece.value.text
        // The timer draws what has arrived by then, so the last words show even when the model goes on without text
        if (!isWaiting) {
          isWaiting = true
          void $.clock.after(LIVE_EVERY_MS, () => {
            isWaiting = false
            if (!isOver) void setLiveText($, tabId, () => joinTexts(before, arrived))
          })
        }
      }
      yield piece.value
      piece = await stream.next()
    }
    // A request that was sent again streams its text twice; the response holds it once
    arrived = piece.value.answer === '' ? arrived : piece.value.answer
    return piece.value
  } finally {
    isOver = true
    await setLiveText($, tabId, () => joinTexts(before, arrived))
  }
}

/** Puts two texts of one answer into paragraphs of their own. */
const joinTexts = (before: string, text: string) => [before, text].filter(part => part.trim() !== '').join('\n\n')
