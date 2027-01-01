import type { ClientModule } from 'claude-code'

/**
 * Lies over a line that does not fit and tells a click on it, so that the `ui.message` hook can wrap the line.
 *
 * It draws nothing. `Code` cannot stand in a `Button`, and a `Button` over it would hide the code; through this one the code
 * shows.
 */
const CutLine: ClientModule<Record<string, never>, true> = (_, surface) => {
  const { Box } = surface.elements
  // Once: a second listener would answer each click twice
  if (surface.state === undefined) {
    surface.setState(true)
    surface.onPointer(({ type }) => {
      if (type === 'down') surface.post(type)
    })
  }
  return <Box />
}

export default CutLine
