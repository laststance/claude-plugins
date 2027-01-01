import type { Elements } from 'claude-code'

import type { ChatTurn } from '../../types'
import { visibleText } from '../utils/visibleText'
import { DRAWN_STEPS } from './constants'
import { drawQuestion } from './drawQuestion'
import { duration } from './duration'
import type { TurnPiece } from './partOfChat'

/** What a turn is drawn for. */
type View = {
  /** Milliseconds since the epoch. */
  now: number
  /** The cells of a row. */
  width: number
  /** Whether the model has written nothing since its request went out. */
  isThinking: boolean
  /** Whether Retry asks for this one. */
  hasRetry: boolean
}

/** What the presses in a turn do. */
type Actions = { toggleSteps: () => Promise<void>; retry: () => Promise<void>; copy: () => Promise<void> }

/**
 * Draws a question with its steps and its answer; the chat's drawing calls it for each.
 *
 * @param elements - The terminal's elements.
 * @param piece - The turn, or the part of it that is on the page.
 * @param view - What it is drawn for.
 * @param actions - What the presses do.
 * @returns The question, the line that opens the steps, the answer, and how it ended.
 */
export function drawTurn(elements: Elements['terminal'], { turn, index, answer, isStart, isEnd }: TurnPiece, view: View, actions: Actions) {
  const { Box, Markdown } = elements
  const isRunning = turn.end.kind === 'running'
  // A turn nobody asked for is no more than its text under the last answer
  const hasHead = isStart && (turn.question !== null || isRunning || turn.steps.length > 0)
  return (
    <Box flexDirection="column" marginTop={isStart ? 1 : 0}>
      {isStart && turn.question !== null ? drawQuestion(elements, turn.question, view.width) : null}
      {hasHead ? drawSteps(elements, turn, index, view, actions) : null}
      {answer.trim() === '' ? null : (
        <Box marginTop={hasHead ? 1 : 0}>
          <Markdown text={visibleText(answer)} />
        </Box>
      )}
      {isEnd && isRunning ? drawLiveLine(elements, turn, view) : null}
      {isEnd && !isRunning ? <Box marginTop={1}>{drawEnd(elements, turn, index, view, actions)}</Box> : null}
    </Box>
  )
}

/** Draws `Worked for 8s ›`, and the steps under it once it was pressed. */
function drawSteps({ Box, Button, Text }: Elements['terminal'], turn: ChatTurn, index: number, { now }: View, actions: Actions) {
  const { end, steps, askedAt, areStepsShown } = turn
  const earlier = Math.max(0, steps.length - DRAWN_STEPS)
  const label = end.kind === 'running' ? `Working for ${duration(now - askedAt)}` : end.at === null ? 'Worked' : `Worked for ${duration(end.at - askedAt)}`
  return (
    <Box flexDirection="column">
      {steps.length === 0 ? (
        <Text color="inactive">{label}</Text>
      ) : (
        <Button key={`steps-${index}`} plain onPress={actions.toggleSteps}>
          <Text color="inactive">
            {label} {areStepsShown ? '⌄' : '›'}
          </Text>
        </Button>
      )}
      {areStepsShown && earlier > 0 ? (
        <Box paddingLeft={2} height={1}>
          <Text color="inactive">{`${earlier} earlier steps`}</Text>
        </Box>
      ) : null}
      {(areStepsShown ? steps.slice(earlier) : []).map(step => (
        <Box paddingLeft={2} height={1}>
          <Text color="inactive" wrap="truncate-end">
            {step.tool} {step.summary}
          </Text>
        </Box>
      ))}
    </Box>
  )
}

/** Draws the one line that says what the side agent does while no text arrives. */
function drawLiveLine({ Box, Text }: Elements['terminal'], turn: ChatTurn, { isThinking }: View) {
  const step = turn.steps.findLast(({ isRunning }) => isRunning)
  if (step === undefined && !isThinking) return null
  return (
    <Box marginTop={1} height={1}>
      <Text color="claude" wrap="truncate-end">
        {step === undefined ? 'Thinking' : `▸ ${step.tool}  ${step.summary}`}
      </Text>
    </Box>
  )
}

/** Draws what stands under an answer that has ended. */
function drawEnd({ Box, Button, Text }: Elements['terminal'], { end, answer }: ChatTurn, index: number, { hasRetry }: View, actions: Actions) {
  switch (end.kind) {
    case 'running':
      return null
    case 'answered':
      // The record of a side agent begins anew when it is compacted, and a chat that is read back then has questions alone
      if (answer.trim() === '') return null
      return (
        <Box columnGap={2}>
          <Button key={`copy-${index}`} plain dimColor onPress={actions.copy}>
            Copy
          </Button>
          <Text color="inactive">{timeOfDay(end.at)}</Text>
        </Box>
      )
    case 'stopped':
      return <Text color="inactive">Stopped</Text>
    case 'failed':
      return (
        <Box columnGap={2}>
          <Box flexShrink={1}>
            <Text>
              <Text color="error">Failed:</Text> {visibleText(end.reason)}
            </Text>
          </Box>
          {hasRetry ? (
            <Button key={`retry-${index}`} onPress={actions.retry}>
              Retry
            </Button>
          ) : null}
        </Box>
      )
  }
}

/** `3:58 PM`, in the time zone of the computer. */
const timeOfDay = (at: number) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
