import type { ChangedFile, Diff, FileBody } from './types'

/**
 * Compares two readings, for the words beside `▥`; `adoptDiff` runs it.
 *
 * @param before - The reading that showed.
 * @param after - The new one of the same comparison.
 * @returns The paths of the files that are new in the diff or differ in it. A file that left the diff is not among them, since
 *   a press could not go to it.
 */
export function findChangedFiles(before: Diff, after: Diff): string[] {
  const known = new Map(before.files.map(file => [file.path, file]))
  return after.files.filter(file => !isSameFile(known.get(file.path), file)).map(file => file.path)
}

/** Whether a file stands in both readings with the same changes. */
function isSameFile(before: ChangedFile | undefined, after: ChangedFile): boolean {
  if (before === after) return true
  return before !== undefined && before.state === after.state && before.added === after.added && before.removed === after.removed && isSameBody(before.body, after.body)
}

/** Compares the lines. A patch that is still on its way, and a large one the person asked to see, are no change. */
function isSameBody(before: FileBody, after: FileBody): boolean {
  if ([before.kind, after.kind].some(kind => kind === 'waiting' || kind === 'large')) return true
  if (before.kind !== 'hunks' || after.kind !== 'hunks') return before.kind === after.kind
  return textOf(before) === textOf(after)
}

/** The lines of a patch as one text. Lines above it that moved it are no change of the patch, so it has no numbers. */
const textOf = ({ hunks }: Extract<FileBody, { kind: 'hunks' }>) => hunks.map(hunk => hunk.lines.map(line => `${line.kind} ${line.text}`).join('\n')).join('\n\n')
