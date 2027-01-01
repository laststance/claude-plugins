import type { ClientModule } from 'claude-code'

/** One turn of the spinner, a cell each. */
const FRAMES = ['◐', '◓', '◑', '◒']

/** How long a frame stands. */
const FRAME_MS = 160

/**
 * A spinner one cell wide, so that it can stand where an icon stood and move nothing. A busy tab and a running answer draw it.
 *
 * It runs on the surface's own timer: no hook runs for a frame. A `Button` cannot hold it, so it tells a click by itself, and
 * the `ui.message` hook shows the tab it stands in.
 */
const Spinner: ClientModule<Record<string, never>, number> = (_, surface) => {
  const { Text } = surface.elements
  // The first drawing starts the timer; a person who wants no motion sees the first frame
  if (surface.state === undefined) {
    surface.setState(0)
    let frame = 0
    surface.onPointer(({ type }) => {
      if (type === 'down') surface.post(type)
    })
    if (!surface.isMotionReduced) surface.every(FRAME_MS, () => surface.setState((frame = (frame + 1) % FRAMES.length)))
  }
  return <Text color="claude">{FRAMES[surface.state ?? 0]}</Text>
}

export default Spinner
