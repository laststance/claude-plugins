/** Whether this session's rows are unfolded because of `/expand`, run in it or before it began. */
export type IsUnfoldedByMod = boolean

declare module 'claude-code' {
  interface PluginState {
    'always-expand': { isUnfoldedByMod: IsUnfoldedByMod }
  }
}
