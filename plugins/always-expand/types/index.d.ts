/** Whether this session's rows are unfolded because of `/expand`, run in it or before it began. */
export type IsUnfoldedHere = boolean

declare module 'claude-code' {
  interface PluginState {
    'always-expand': { isUnfoldedHere: IsUnfoldedHere }
  }
}
