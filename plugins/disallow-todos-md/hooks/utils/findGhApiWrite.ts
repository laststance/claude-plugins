import { GH_API_FLAGS_WITH_VALUE, GH_API_WRITING_METHODS } from '../constants'
import { baseName } from './baseName'
import { isProtectedPath } from './isProtectedPath'

/**
 * Finds the protected file that `gh api` writes to a repository: `gh api -X PUT repos/o/r/contents/TODOS.md -f content=…`.
 *
 * Why it exists: GitHub's contents API creates a file in the repository as `create_or_update_file` of the GitHub MCP server
 * does, and an agent that is refused one reaches for the other. A call is a write when its method is `PUT`, `POST` or
 * `PATCH` (given with `-X`, or implied by a field flag: `-f`, `-F`, `--input`) and the endpoint's last component is a
 * protected name. A `GET` of the same endpoint reads it. Called by {@link findShellWrite} for the `gh` program.
 *
 * @param argumentWords - The words after `gh`, quotes already removed.
 * @returns
 * - The protected file name the endpoint ends in, for a call that writes it
 * - `undefined` for any other `gh` command, a read, and an endpoint with another name
 * @example
 * findGhApiWrite(['api', '-X', 'PUT', 'repos/o/r/contents/docs/TODOS.md', '-f', 'content=eA==']) // => "TODOS.md"
 * findGhApiWrite(['api', 'repos/o/r/contents/TODOS.md', '-f', 'message=x']) // => "TODOS.md"
 * findGhApiWrite(['api', 'repos/o/r/contents/TODOS.md']) // => undefined
 */
export function findGhApiWrite(argumentWords: readonly string[]): string | undefined {
  if (argumentWords[0] !== 'api') return undefined

  let method: string | undefined
  let hasFields = false
  let endpoint: string | undefined

  for (let index = 1; index < argumentWords.length; index += 1) {
    const word = argumentWords[index] ?? ''

    if (word === '-X' || word === '--method') {
      method = argumentWords[index + 1]
      index += 1
    } else if (word.startsWith('--method=')) {
      method = word.slice('--method='.length)
    } else if (word.startsWith('-X') && word.length > 2) {
      method = word.slice(2)
    } else if (word === '-f' || word === '-F' || word === '--field' || word === '--raw-field' || word === '--input') {
      hasFields = true
      index += 1
    } else if (GH_API_FLAGS_WITH_VALUE.has(word)) {
      index += 1
    } else if (!word.startsWith('-') && endpoint === undefined) {
      endpoint = word
    }
  }

  const effectiveMethod = (method ?? (hasFields ? 'POST' : 'GET')).toUpperCase()
  if (!GH_API_WRITING_METHODS.has(effectiveMethod) || endpoint === undefined) return undefined

  const endpointPath = endpoint.split(/[?#]/)[0] ?? ''
  return isProtectedPath(endpointPath) ? baseName(endpointPath) : undefined
}
