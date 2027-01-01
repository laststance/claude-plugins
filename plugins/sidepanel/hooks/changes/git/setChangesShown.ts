import type { EngineInterface } from 'claude-code'

import { requestPullRequest } from './pullRequest'
import { isAnswered, noteShown, scheduleReading } from './reading'

/**
 * Tells Changes whether it is on the screen; the panel calls it after every press on a tab, and calling it twice changes
 * nothing. Changes reads Git only while it shows.
 *
 * @param $ - The engine interface.
 * @param isShown - Whether the Changes tab shows in an open panel.
 */
export async function setChangesShown($: EngineInterface, isShown: boolean): Promise<void> {
  const isOpened = noteShown(isShown)
  if (isOpened) requestPullRequest()
  // `/resume` can bring another entry and another folder while the tab stays
  if (isOpened || (isShown && !(await isAnswered($)))) scheduleReading($)
}
