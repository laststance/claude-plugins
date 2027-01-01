import type { EngineInterface } from 'claude-code'

import type { ChangesView } from '../../types'
import { addReading, getReading, showReading } from './diffState'
import type { Reading } from './diffState'
import { layoutWidth } from './layout/layoutWidth'
import { topAfter } from './topAfter'
import { changeView } from './viewState'

/**
 * Changes what the diff shows, and keeps the line the person reads at its height on the screen. A new reading, an opened gap,
 * a wrapped line, a collapsed file, another style and the hidden tree all come through here.
 *
 * It is one write to `$.state`, and nothing changes before it: a drawing can ask for it, whose writes Claude Code refuses
 * until it has ended.
 *
 * @param $ - The engine interface.
 * @param changeReading - Gives what is new beside the view: another status, or what is opened.
 * @param changeTo - Gives the new view.
 */
export async function changeShown(
  $: EngineInterface,
  changeReading: (reading: Reading) => Partial<Reading>,
  changeTo: (view: ChangesView) => ChangesView = view => view,
): Promise<void> {
  let number = 0
  await changeView($, view => {
    const before = getReading(view)
    const after = { ...before, ...changeReading(before) }
    const changed = changeTo(view)
    const next = { ...changed, layout: layoutWidth(changed.layout.columns, changed) }
    number = addReading(after)
    return { ...next, reading: number, diffTop: topAfter({ view, reading: before }, { view: next, reading: after }) }
  })
  showReading(number)
}
