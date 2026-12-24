/** One JSON-RPC message, after {@link readMessage} has looked at its outer shape. */
export type Message = {
  id?: number | string
  method?: string
  params?: Record<string, any>
  result?: any
  error?: { code?: number; message?: string }
}

/**
 * Reads one line of the child as a protocol message; {@link createAcpClient} calls it for every line, before anything
 * relies on the message's shape. One odd line must not end the workers.
 *
 * @param line - One line of stdout.
 * @returns The message, or `undefined` for a notice, a blank line, and JSON that is no object.
 * @example
 * readMessage('{"id":1,"result":{}}') // => { id: 1, result: {} }
 * readMessage('null') // => undefined
 */
export function readMessage(line: string): Message | undefined {
  try {
    const value: unknown = JSON.parse(line)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined
  } catch {
    // Not JSON
    return undefined
  }
}
