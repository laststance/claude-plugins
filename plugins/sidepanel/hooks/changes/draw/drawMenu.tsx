import type { Elements, EngineInterface } from 'claude-code'

import type { ChangesView, Scope } from '../../../types'
import { cellsOf } from '../../utils/cellsOf'
import { cutToCells } from '../../utils/cutToCells'
import { scheduleReading } from '../git/reading'
import { SCOPE_NAMES } from '../layout/scopeNames'
import { visibleName } from '../layout/visibleName'
import type { Place } from '../placeState'
import type { Commit } from '../types'
import { changeView } from '../viewState'

/** An entry that can be picked. */
type Choice = { isPicked: boolean } & ({ kind: 'scope'; scope: Scope } | { kind: 'base'; base: string } | { kind: 'commit'; commit: Commit })

/** An entry of a menu, or words in the place of all entries. */
export type MenuEntry = Choice | { kind: 'words'; text: string }

/** Picks what Changes compares, and reads Git again. */
async function pick($: EngineInterface, entry: Choice): Promise<void> {
  await changeView($, view => ({ ...view, menu: null, ...choiceOf(entry, view) }))
  scheduleReading($)
}

/** What a picked entry changes in the view. */
function choiceOf(entry: Choice, view: ChangesView): Partial<ChangesView> {
  switch (entry.kind) {
    case 'scope':
      // A second press on Commit is the way back from a picked one to the newest
      return entry.scope === 'commit' && view.scope === 'commit' ? { commit: null } : { scope: entry.scope }
    case 'base':
      return { base: entry.base }
    case 'commit':
      return { commit: entry.commit.hash }
  }
}

/** What an entry is called. */
function nameOf(entry: Choice): string {
  switch (entry.kind) {
    case 'scope':
      return SCOPE_NAMES[entry.scope]
    case 'base':
      return visibleName(entry.base)
    case 'commit':
      return visibleName(entry.commit.name)
  }
}

/** What an entry reads; the picked one has a check mark. */
const labelOf = (entry: Choice) => `${entry.isPicked ? '✓' : ' '} ${nameOf(entry)}`

/**
 * Finds room for a menu under its button.
 *
 * @param entries - What it lists.
 * @param room - The cells of Changes.
 * @param left - Where the button in the first row begins.
 * @returns Where the menu stands, its border included, and how many entries show; the wheel brings the others.
 */
export function placeMenu(entries: readonly MenuEntry[], room: { columns: number; rows: number }, left: number): NonNullable<Place['menu']> {
  const widths = entries.map(entry => cellsOf(entry.kind === 'words' ? entry.text : labelOf(entry)))
  const columns = Math.min(room.columns, Math.max('No branches'.length, ...widths) + 4)
  // The button's row and the border take three
  const rows = Math.max(1, Math.min(entries.length, room.rows - 3))
  return { left: Math.min(left, room.columns - columns), columns, top: 1, rows }
}

/**
 * Draws an open menu over the diff; `drawChanges` calls it last but for the tooltips.
 *
 * @param $ - The engine interface of the presses.
 * @param elements - The terminal's elements.
 * @param entries - What it lists.
 * @param top - The first entry that shows.
 * @param place - Where it stands, from {@link placeMenu}.
 */
export function drawMenu($: EngineInterface, { Box, Button, Text }: Elements['terminal'], entries: readonly MenuEntry[], top: number, place: NonNullable<Place['menu']>) {
  const cells = place.columns - 4
  return (
    <Box
      position="absolute"
      top={place.top}
      left={place.left}
      width={place.columns}
      flexDirection="column"
      borderStyle="round"
      borderColor="promptBorder"
      backgroundColor="userMessageBackground"
      paddingX={1}
    >
      {entries.slice(top, top + place.rows).map(entry => {
        // A reason longer than the menu goes on in the next row
        if (entry.kind === 'words') return <Text color="inactive">{entry.text}</Text>
        const label = cutToCells(labelOf(entry), cells)
        return (
          <Button key={`pick ${nameOf(entry)}`} plain onPress={() => pick($, entry)}>
            <Text color="text">{label + ' '.repeat(Math.max(0, cells - cellsOf(label)))}</Text>
          </Button>
        )
      })}
    </Box>
  )
}
