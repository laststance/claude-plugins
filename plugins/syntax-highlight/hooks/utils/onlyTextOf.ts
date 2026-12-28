/**
 * The text of an MCP result that is one text block, or null for any other result.
 *
 * Claude Code hands an MCP call's result to its row as `[{ type: 'text', text }]` (seen on 2.1.350). A result of several
 * blocks (each drawn behind a `⎿` of its own), of none, or of a block that is not text is Claude Code's to draw. Called by
 * `mcpRow`.
 *
 * @param output - The row's `props.output`, which is whatever Claude Code stored for the call.
 * @returns the block's text, untrimmed; null unless `output` is an array of exactly one text block
 * @example
 * onlyTextOf([{ type: 'text', text: '## Status\n- item\n' }]) // => '## Status\n- item\n'
 * onlyTextOf([{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }]) // => null
 * onlyTextOf([{ type: 'image', data: '…' }]) // => null
 */
export const onlyTextOf = (output: unknown) => {
  if (!Array.isArray(output) || output.length !== 1) return null
  const block: unknown = output[0]
  // a block with no `type: 'text'` or no string `text` is not text
  if (typeof block !== 'object' || block === null || !('type' in block) || block.type !== 'text' || !('text' in block) || typeof block.text !== 'string') return null
  return block.text
}
