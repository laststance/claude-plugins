import { visibleText } from '../utils/visibleText'
import { SUMMARY_CHARACTERS } from './constants'

/** The arguments that say most about a call, the best first. */
const TELLING = ['command', 'file_path', 'notebook_path', 'pattern', 'url', 'query', 'description', 'prompt', 'skill', 'path']

/**
 * Puts a tool call into one line, as the live line and the list of steps show it.
 *
 * @param input - The call's arguments.
 * @returns The first line of the argument that says most; empty for a call without any text.
 * @example
 * summarizeTool({ command: 'rg -n "tauri" package.json', description: 'Search' }) // => 'rg -n "tauri" package.json'
 */
export function summarizeTool(input: Record<string, unknown>): string {
  const isText = (value: unknown) => typeof value === 'string' && value.trim() !== ''
  const key = TELLING.find(name => isText(input[name])) ?? Object.keys(input).find(name => isText(input[name]))
  if (key === undefined) return ''
  const [line = ''] = String(input[key]).trim().split('\n')
  return visibleText(line).slice(0, SUMMARY_CHARACTERS)
}
