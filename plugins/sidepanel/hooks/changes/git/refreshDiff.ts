import type { EngineInterface } from 'claude-code'

import { requestPullRequest } from './pullRequest'
import { scheduleReading } from './reading'

/**
 * Reads the changes again and looks for the pull request again; `Refresh` calls it. `Retry`, `Show`, and a picked entry or
 * base call {@link scheduleReading} alone: the branch is the same, and `gh` goes over the network.
 *
 * @param $ - The engine interface.
 */
export function refreshDiff($: EngineInterface): void {
  requestPullRequest()
  scheduleReading($)
}
