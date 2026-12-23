import type { EngineInterface, Register } from 'claude-code'

/** The pane's id: what `$.ui.open` opens, and the `requestId` its drawing is asked under. */
const PANE_ID = 'show-system-prompt'

/** Where the composed system prompt waits for the pane to draw it. */
const SYSTEM_PROMPT = { plugin: 'show-system-prompt', key: 'prompt' } as const

/** The control characters the engine refuses a whole drawing over: all but tab, line feed and carriage return. */
const UNDRAWABLE_CHARACTERS = /(?![\t\n\r])\p{Cc}/gu

/**
 * Composes the system prompt as it is now and opens the pane that draws it; run by the `command.run` hook that
 * {@link register} adds, each time the person types `/show-system-prompt`.
 *
 * It composes here and not while drawing, so a redraw or a scroll does not compose again. Composing sends no request.
 *
 * @param $ - The engine interface of the hook that runs the command.
 * @returns
 * - When the pane is placed: `Opened the system prompt`
 * - When no surface places panes, as under `claude -p`: the whole system prompt
 * - When composing fails: `Could not show the system prompt: <reason>`
 * @example
 * await showSystemPrompt($)
 * // => "Opened the system prompt"
 */
async function showSystemPrompt($: EngineInterface): Promise<string> {
  let systemPrompt: string
  try {
    const { sections } = await $.prompt.compose()
    // A blank line between sections, as the request has it
    systemPrompt = sections.map(section => section.text).join('\n\n')
  } catch (error) {
    // Opens no pane: there is no current prompt to draw in it
    return `Could not show the system prompt: ${error instanceof Error ? error.message : String(error)}`
  }

  await $.state.set(SYSTEM_PROMPT, systemPrompt)
  const { isPlaced } = await $.ui.open({
    id: PANE_ID,
    title: 'System prompt',
    // The whole window and the keyboard, so the arrow and page keys scroll at once
    placement: 'full',
    focus: true,
    closeOnEscape: true,
  })

  // With no pane to read it in, the answer itself carries the prompt
  return isPlaced ? 'Opened the system prompt' : systemPrompt
}

/**
 * Registers `/show-system-prompt` and draws its pane; the engine calls it at load and on every reload.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 * @returns Nothing; the hooks it adds are the mod.
 * @example
 * // typing `/show-system-prompt`
 * // => a pane titled "System prompt" fills the window with the prompt's text; Esc closes it
 */
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'show-system-prompt',
      description: 'Show the system prompt of this session',
      // Reading the prompt touches nothing of a running turn, so it need not wait for the turn to end
      immediate: true,
    })

    return next(e)
  })

  on('command.run', { command: 'show-system-prompt' }, async $ => ({
    text: await showSystemPrompt($),
    // The model has its system prompt already, so the answer stays out of requests
    isTextDisplayOnly: true,
  }))

  on('ui.render', { component: 'Pane', requestId: PANE_ID }, async ($, e) => {
    const { Text } = $.ui.resolve(e)
    const { value = '' } = await $.state.get(SYSTEM_PROMPT)

    // One control character, such as the ESC of a color code, would blank the whole pane, so each is drawn as U+FFFD
    return <Text>{value.replace(UNDRAWABLE_CHARACTERS, '\uFFFD')}</Text>
  })
}
