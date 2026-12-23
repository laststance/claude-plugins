/** The values this mod keeps in `$.state`. */
declare module 'claude-code' {
  interface PluginState {
    'show-system-prompt': {
      /** The system prompt as the last `/show-system-prompt` composed it; the pane draws it. */
      prompt: string
    }
  }
}
