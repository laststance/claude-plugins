// An MCP server over stdio with no dependency, for checking by hand how Claude Code and this mod draw MCP rows
// (README, "Tests"). Its five tools take no required input and return fixed text. Connect it from the repository root:
//   claude --strict-mcp-config --mcp-config '{"mcpServers":{"notes":{"command":"node","args":["plugins/syntax-highlight/tests/fixtures/mcp-notes.mjs"]}}}'
import readline from 'node:readline'

const NOTE = [
  '# Notes for the import task',
  '',
  '## Status',
  '',
  '- **In Design**: see [the ticket](https://example.com/t/1)',
  '- run `npm test` first',
  '',
  '## 概要',
  '',
  '一括編集で使うエクセル 6 種類の作りをそろえる。',
  '',
].join('\n')

/** What each tool returns: the text blocks of its result, in order. */
const BLOCKS = {
  // Markdown that ends in a newline: Claude Code draws the empty last line as a row
  read_note: [NOTE],
  // one line of JSON: Claude Code re-indents it over several rows, and this mod leaves it alone
  read_json: ['{"id":42,"name":"notes","tags":["a","b"],"nested":{"ok":true}}'],
  // text with no Markdown in it
  read_plain: [Array.from({ length: 12 }, (_, index) => `plain line ${index + 1}`).join('\n')],
  // Markdown after two blank lines: Claude Code draws them as rows too
  read_lead: ['\n\n# Lead\n\n## Part\n- item **one**'],
  // two blocks: Claude Code draws each behind its own ⎿
  read_two: ['# First block\n\n## Part\n- a', '# Second block\n\n## Part\n- b'],
}

const TOOLS = Object.keys(BLOCKS).map(name => ({
  name,
  description: `Returns fixed text for a drawing check (${name}).`,
  inputSchema: { type: 'object', properties: {} },
}))

const send = message => process.stdout.write(`${JSON.stringify(message)}\n`)

/** Answers one JSON-RPC request; a notification (no id) gets no answer. */
const answer = request => {
  if (request.id === undefined) return
  const reply = result => send({ jsonrpc: '2.0', id: request.id, result })
  if (request.method === 'initialize') {
    return reply({ protocolVersion: request.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'notes', version: '0.0.1' } })
  }
  if (request.method === 'ping') return reply({})
  if (request.method === 'tools/list') return reply({ tools: TOOLS })
  if (request.method === 'tools/call') {
    const blocks = BLOCKS[request.params?.name]
    // an unknown tool is the call's error, as MCP reports one
    if (blocks === undefined) return reply({ content: [{ type: 'text', text: 'unknown tool' }], isError: true })
    return reply({ content: blocks.map(text => ({ type: 'text', text })) })
  }
  send({ jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'Method not found' } })
}

readline.createInterface({ input: process.stdin }).on('line', line => {
  // a line that is not JSON is skipped: the client sends one message per line
  let request
  try {
    request = JSON.parse(line)
  } catch {
    return
  }
  answer(request)
})
