import type { ThemeKey } from 'claude-code'

import type { DiffStatus } from '../types'
import { visibleName } from './visibleName'

/** One row of words; `hasRetry` puts a button after it that reads Git again. */
export type Words = { text: string; color: ThemeKey; hasRetry: boolean }

/** Makes a row of dim words. */
const plain = (text: string): Words => ({ text, color: 'inactive', hasRetry: false })

/** What a folder without Git shows, and nothing else. */
export const NO_REPOSITORY = plain('Not a Git repository')

/**
 * Gives the words for a diff that has nothing to show, or that could not be read; the drawing calls it.
 *
 * @param status - What Git told last of a repository.
 * @returns Rows that stand above the diff, and the one that stands in its place, `null` when there is a diff.
 * @example
 * layoutWords({ kind: 'loading' }) // => { above: [], instead: { text: 'Loading…', color: 'inactive', hasRetry: false } }
 */
export function layoutWords(status: Exclude<DiffStatus, { kind: 'no-repository' }>): { above: Words[]; instead: Words | null } {
  switch (status.kind) {
    case 'loading':
      return { above: [], instead: plain('Loading…') }
    case 'failed':
      return { above: [], instead: { text: `Could not read the changes: ${visibleName(status.error)}`, color: 'error', hasRetry: true } }
    case 'ready': {
      const { diff, error } = status
      const above: Words[] = error === null ? [] : [{ text: `Could not refresh: ${visibleName(error)}`, color: 'error', hasRetry: true }]
      if (diff.isBaseMissing) above.push(plain('No base to compare with. Showing Unstaged.'))
      if (diff.files.length > 0) return { above, instead: null }
      const nothing = {
        branch: `No changes against ${visibleName(diff.base ?? '')}`,
        unstaged: 'No unstaged changes',
        staged: 'No staged changes',
        commit: diff.sides === null ? 'No commits yet' : 'No changes in this commit',
        'last-turn': diff.sides === null ? 'No turn yet' : 'No changes in the last turn',
      }
      return { above, instead: plain(nothing[diff.scope]) }
    }
  }
}
