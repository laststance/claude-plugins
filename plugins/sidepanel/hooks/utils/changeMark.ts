/** Whether the panel changed since it was last kept. */
let isChanged = false

/**
 * Notes that something the panel keeps has changed. Every function that writes such a value to `$.state` calls it, because
 * Claude Code does not tell a mod's own `state.set` hook about the mod's own writes.
 */
export function markChanged(): void {
  isChanged = true
}

/**
 * Tells whether anything changed since the last call, and starts over; the timer that keeps the panel asks every second.
 *
 * @returns `true` once after any number of changes.
 */
export function takeChange(): boolean {
  const wasChanged = isChanged
  isChanged = false
  return wasChanged
}
