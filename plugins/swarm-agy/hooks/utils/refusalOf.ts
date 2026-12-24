import type { WorkerRequest } from '../../types'
import { EVERY_WORKER, MODEL_PREFIX, WORKER_NAME } from '../constants'

/**
 * Says why a requested worker cannot start; the `spawn` tool asks it for each one before anything runs.
 *
 * @param request - The worker Claude asked for.
 * @param takenNames - The names in use.
 * @param freePlaces - How many more workers may live.
 * @returns The reason for Claude to read, or `undefined` when the worker can start.
 * @example
 * refusalOf({ name: 'all', prompt: 'Read.' }, [], 6) // => '"all" is what stop calls every worker'
 * refusalOf({ name: 'scout', prompt: 'Read.' }, [], 6) // => undefined
 */
export function refusalOf(request: WorkerRequest, takenNames: readonly string[], freePlaces: number): string | undefined {
  // The name becomes part of a folder, a branch and a report
  if (!WORKER_NAME.test(request.name)) return 'a name is 1 to 32 of a-z, 0-9 and "-", and starts with a letter'
  if (request.name === EVERY_WORKER) return '"all" is what stop calls every worker'
  // Two workers of one name could not be told apart by send and stop
  if (takenNames.includes(request.name)) return 'a worker of that name is alive; use send, or stop it first'
  if (request.prompt.trim() === '') return 'the prompt is empty'
  // agy also offers Claude models, which draw on another quota
  if (request.model !== undefined && !request.model.startsWith(MODEL_PREFIX)) return 'only gemini-* models run here'
  if (freePlaces <= 0) return 'no free place; stop a worker you no longer need'
  return undefined
}
