import type { Chat, ChatTurn } from '../../types'
import { BLOCK_CHARACTERS, DRAWN_STEPS, FENCE_CHARACTERS, QUESTION_CHARACTERS } from './constants'

/** A turn, or a piece of one whose answer is too long to be drawn whole. */
export type TurnPiece = {
  turn: ChatTurn
  /** Where the turn stands in the chat. */
  index: number
  /** The part of the answer this piece holds. */
  answer: string
  /** Whether the question stands over it. */
  isStart: boolean
  /** Whether the answer ends here. */
  isEnd: boolean
}

/** What is drawn of a chat at once. */
export type ChatPart = {
  /** Oldest first. */
  pieces: TurnPiece[]
  /** The block the part starts with; 0 when nothing stands before it. */
  firstBlock: number
  /** The block the part ends with. */
  lastBlock: number
  /** Whether the chat ends with this part. */
  isNewest: boolean
}

/**
 * Picks what is drawn of a chat. Claude Code draws 100,000 characters in a pane and cuts the rest, the field at the bottom
 * first, so a longer chat shows in parts of up to 80,000.
 *
 * A part is two blocks of up to 40,000. The blocks are counted from the start of the chat, so they stay where they are while
 * an answer arrives.
 *
 * @param chat - The chat.
 * @param live - The text of the answer that arrives, if one does.
 * @returns The part that ends with the chat's `lastBlock`.
 */
export function partOfChat({ turns, lastBlock: wanted }: Pick<Chat, 'turns' | 'lastBlock'>, live: string): ChatPart {
  const arrived = turns.map(turn => (turn.end.kind === 'running' ? { ...turn, answer: live } : turn))
  const blocks: TurnPiece[][] = [[]]
  let characters = 0
  for (const piece of arrived.flatMap(cutTurn)) {
    const size = sizeOf(piece)
    if (characters > 0 && characters + size > BLOCK_CHARACTERS) {
      blocks.push([])
      characters = 0
    }
    blocks.at(-1)?.push(piece)
    characters += size
  }
  const newest = blocks.length - 1
  const lastBlock = Math.min(wanted ?? newest, newest)
  const firstBlock = Math.max(0, lastBlock - 1)
  return { pieces: blocks.slice(firstBlock, lastBlock + 1).flat(), firstBlock, lastBlock, isNewest: lastBlock === newest }
}

/** The characters a piece draws at most; the steps count also while they are folded, so that opening them moves no block. */
function sizeOf({ turn, answer, isStart }: TurnPiece): number {
  if (!isStart) return answer.length
  const steps = turn.steps.slice(-DRAWN_STEPS).reduce((sum, step) => sum + step.tool.length + step.summary.length, 0)
  return answer.length + Math.min(turn.question?.length ?? 0, QUESTION_CHARACTERS) + steps
}

/** Cuts a turn into pieces small enough for a block. */
function cutTurn(turn: ChatTurn, index: number): TurnPiece[] {
  const answers = cutMarkdown(turn.answer, BLOCK_CHARACTERS - QUESTION_CHARACTERS)
  return answers.map((answer, number) => ({ turn, index, answer, isStart: number === 0, isEnd: number === answers.length - 1 }))
}

/**
 * Cuts Markdown between two paragraphs where it can, else between two lines, and keeps a code block that is cut a code block
 * on both sides.
 *
 * @param text - The Markdown.
 * @param limit - The characters a piece may have.
 * @returns The pieces; one for a text that fits.
 */
function cutMarkdown(text: string, limit: number): string[] {
  const pieces: string[] = []
  let rest = text
  while (rest.length > limit) {
    // A break in the first half would leave a piece too small to be worth it
    const cut = [rest.lastIndexOf('\n\n', limit), rest.lastIndexOf('\n', limit)].find(at => at > limit / 2) ?? limit
    const head = rest.slice(0, cut)
    const fence = openFence(head)
    pieces.push(fence === '' ? head : `${head}\n\`\`\``)
    rest = `${fence === '' ? '' : `${fence}\n`}${rest.slice(cut).replace(/^\n+/, '')}`
  }
  return [...pieces, rest]
}

/** The line that opened the code block a text ends in, or nothing when it ends outside of one. */
function openFence(text: string): string {
  const fences = text.match(/^ *```.*$/gm) ?? []
  // Each piece begins with it, so a line as long as a piece would leave the rest as long as before, and the cutting would not end
  return fences.length % 2 === 0 ? '' : (fences.at(-1) ?? '').slice(0, FENCE_CHARACTERS)
}
