import type { Elements } from 'claude-code'

import { cellsOf } from '../utils/cellsOf'
import { visibleText } from '../utils/visibleText'
import { QUESTION_CHARACTERS } from './constants'

/**
 * Draws a question in its bubble at the right, one that was sent or one that waits.
 *
 * @param elements - The terminal's elements.
 * @param question - The question.
 * @param width - The cells of a row; the bubble takes four fifths of them at most.
 * @returns The bubble, as narrow as the question.
 */
export function drawQuestion({ Box, Text }: Elements['terminal'], question: string, width: number) {
  const cut = question.length > QUESTION_CHARACTERS ? `${question.slice(0, QUESTION_CHARACTERS)}…` : question
  const text = visibleText(cut)
  const cells = Math.max(...text.split('\n').map(cellsOf))
  return (
    <Box justifyContent="flex-end">
      <Box backgroundColor="userMessageBackground" paddingX={1} width={Math.min(cells + 2, Math.floor(width * 0.8))}>
        <Text>{text}</Text>
      </Box>
    </Box>
  )
}
