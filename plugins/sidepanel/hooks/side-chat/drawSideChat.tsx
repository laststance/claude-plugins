import type { Elements, EngineInterface } from 'claude-code'

import type { Chat } from '../../types'
import { applyChatEvent } from './applyChatEvent'
import { EMPTY_CHAT, changeChat, getChats, getLive, getRunsOn, isAnswering } from './chatState'
import { FIELD_MS } from './constants'
import { drawQuestion } from './drawQuestion'
import { drawTurn } from './drawTurn'
import { fieldText } from './fieldText'
import { fieldKey } from './focusField'
import { turnToRetry } from './moveChat'
import { partOfChat } from './partOfChat'
import { noteDrawnTop, placeKey, showPartBefore } from './readingPlace'
import { rowsOfField } from './rowsOfField'
import { scrollPanel } from './scrollPanel'
import { modeName, modelName } from './settingsLine'

/** The cells a tool has under the tab strip, and the first row that the pane shows of it. */
type Room = { columns: number; rows: number; top: number }

/** True while the next second is waited for, so that each drawing of an answer does not start a timer of its own. */
let isSecondDue = false

/**
 * Draws a side chat; the panel's drawing calls it while that tab shows.
 *
 * @param $ - The engine interface of the drawing, so it reads and never writes.
 * @param elements - The terminal's elements.
 * @param tabId - Which chat.
 * @param room - The cells there are, and where the view stands.
 * @returns The questions and answers, which scroll, over the field and the line with mode, model and effort, which do not.
 */
export async function drawSideChat($: EngineInterface, elements: Elements['terminal'], tabId: string, room: Room) {
  const { Box, Button, Input, Text } = elements
  const chat = (await getChats($))[tabId] ?? EMPTY_CHAT
  if (isAnswering(chat)) drawNextSecond($)
  noteDrawnTop(room.top)
  const fieldRows = rowsOfField(chat.draft)
  return (
    // The field stands first in the tree, under the chat on the screen: Claude Code takes the keys from it when a button comes
    // to stand before it, and the rest of a question would go to the main chat
    <Box flexDirection="column-reverse">
      {await drawSettings($, elements)}
      <Box borderStyle="round" borderColor="promptBorder">
        <Box flexGrow={1}>
          <Input
            key={await fieldKey($, tabId)}
            placeholder="Ask a follow-up"
            submitLabel="send"
            rows={fieldRows}
            value={fieldText(chat.field)}
            // Claude Code waits for the promise before it hands over the next letter or Enter, so their writes stay in order
            onInput={text => changeChat($, tabId, () => ({ draft: text }))}
            onSubmit={text => askQuestion($, tabId, text)}
          />
        </Box>
        <Box marginLeft={1}>
          {isAnswering(chat) ? (
            <Button key="stop" plain onPress={() => applyChatEvent($, tabId, { kind: 'stop' })}>
              ■
            </Button>
          ) : (
            <Button key="send" plain onPress={() => sendDraft($, tabId)}>
              ↑
            </Button>
          )}
        </Box>
      </Box>
      {chat.turns.length === 0 && chat.isReadable ? drawEmptyPage(elements, room.rows - fieldRows - 3) : await drawChat($, elements, tabId, chat, room.columns)}
      {chat.isFollowing ? null : (
        <Box position="absolute" bottom={fieldRows + 3} right={1}>
          <Button key="to-end" plain onPress={() => goToEnd($, tabId)}>
            ↓
          </Button>
        </Box>
      )}
    </Box>
  )
}

/** Draws the page of a chat without questions, in the middle of its rows. */
function drawEmptyPage({ Box, Text }: Elements['terminal'], rows: number) {
  return (
    <Box flexDirection="column" alignItems="center" justifyContent="center" height={Math.max(0, rows)}>
      <Text color="inactive">⊕</Text>
      <Text>Side chat</Text>
      <Text color="inactive">Ask a follow-up here without interrupting the main chat</Text>
    </Box>
  )
}

/** Draws the newest part of the questions and answers, or the one the person went back to. */
async function drawChat($: EngineInterface, elements: Elements['terminal'], tabId: string, chat: Chat, columns: number) {
  const { Box, Button, Text } = elements
  const live = (await getLive($))[tabId]
  const now = await $.clock.now()
  const retryIndex = turnToRetry(chat)
  const { pieces, firstBlock, isNewest } = partOfChat(chat, live?.text ?? '')
  const width = columns - 3
  return (
    <Box overflowY="scroll" flexDirection="column" paddingLeft={1} paddingRight={2}>
      {chat.isReadable ? null : <Text color="inactive">This chat could not be read.</Text>}
      {firstBlock > 0 ? (
        <Box justifyContent="center">
          <Button key="earlier" plain onPress={() => showPartBefore($, tabId, firstBlock)}>
            Show earlier
          </Button>
        </Box>
      ) : null}
      {(chat.isReadable ? pieces : []).map(piece =>
        drawTurn(elements, piece, { now, width, isThinking: live?.isThinking ?? true, hasRetry: piece.index === retryIndex }, {
          toggleSteps: () => toggleSteps($, tabId, piece.index),
          retry: async () => applyChatEvent($, tabId, { kind: 'retry', at: await $.clock.now() }),
          copy: () => copyAnswer($, piece.turn.answer),
        }),
      )}
      {(isNewest ? chat.queue : []).map((question, index) => (
        <Box flexDirection="column" marginTop={1}>
          {drawQuestion(elements, question, width)}
          <Box justifyContent="flex-end" columnGap={2}>
            <Text color="inactive">Queued</Text>
            <Button key={`unqueue-${index}`} plain onPress={() => unqueue($, tabId, index, question)}>
              ×
            </Button>
          </Box>
        </Box>
      ))}
      {chat.top === null ? null : <Box key={placeKey(tabId, chat.top)} position="absolute" top={chat.top} width={0} height={1} />}
    </Box>
  )
}

/** Draws what the next answer runs on; it is the main chat's, since a side agent follows it. */
async function drawSettings($: EngineInterface, { Box, Text }: Elements['terminal']) {
  const { value: mode } = await $.state.get({ plugin: 'engine', key: 'mode' })
  const runsOn = await getRunsOn($)
  // Nothing was asked yet in this session, here or in the main chat
  const model = runsOn?.model ?? (await $.session.model())
  const rest = [modelName(model), runsOn?.effort].filter(part => part !== null && part !== undefined)
  return (
    <Box paddingLeft={1}>
      <Text wrap="truncate-end" color="inactive">
        {mode === undefined ? '' : <Text color={mode === 'bypassPermissions' ? 'warning' : 'inactive'}>{modeName(mode)}</Text>}
        {mode === undefined ? '' : ' · '}
        {rest.join(' · ')}
      </Text>
    </Box>
  )
}

/** Draws the chat again in a second, for `Working for 8s`. It ends by itself when the answer ends or another tab shows. */
function drawNextSecond($: EngineInterface): void {
  if (isSecondDue) return
  isSecondDue = true
  void $.clock.after(1000, () => {
    isSecondDue = false
    void $.ui.invalidate('ui.render')
  })
}

/** Asks what was typed; Enter in the field runs it, and Claude Code empties the field. */
async function askQuestion($: EngineInterface, tabId: string, text: string): Promise<void> {
  if (text.trim() !== '') await applyChatEvent($, tabId, { kind: 'ask', text: text.trim(), at: await $.clock.now() })
}

/** Asks what stands in the field; the button runs it. */
async function sendDraft($: EngineInterface, tabId: string): Promise<void> {
  await askQuestion($, tabId, (await getChats($))[tabId]?.draft ?? '')
  await showDraft($, tabId)
}

/** Takes a queued question back into the field. */
async function unqueue($: EngineInterface, tabId: string, index: number, question: string): Promise<void> {
  await applyChatEvent($, tabId, { kind: 'unqueue', index, question })
  await showDraft($, tabId)
}

/** Puts the draft into the field. The field takes only a text other than the last one it was given, so it gets one in between. */
async function showDraft($: EngineInterface, tabId: string): Promise<void> {
  await changeChat($, tabId, ({ draft }) => ({ field: `${draft} ` }))
  void $.clock.after(FIELD_MS, () => changeChat($, tabId, ({ draft }) => ({ field: draft })))
}

/** Goes back to the newest part and its end, and stays there while an answer arrives. */
async function goToEnd($: EngineInterface, tabId: string): Promise<void> {
  await changeChat($, tabId, () => ({ lastBlock: null, isFollowing: true }))
  await scrollPanel($, 'end')
}

/** Lists the steps of one answer, or folds them again. */
async function toggleSteps($: EngineInterface, tabId: string, turnIndex: number): Promise<void> {
  await changeChat($, tabId, ({ turns }) => ({
    turns: turns.map((turn, index) => (index === turnIndex ? { ...turn, areStepsShown: !turn.areStepsShown } : turn)),
  }))
}

/** Puts an answer on the clipboard as the Markdown it is. */
async function copyAnswer($: EngineInterface, answer: string): Promise<void> {
  const copied = await $.ui.copy({ text: answer, surface: 'terminal' })
  $.ui.toast(copied.isCopied ? 'Copied the answer' : `Could not copy the answer: ${copied.reason}`)
}
