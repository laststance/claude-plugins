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
 * - When the pane is placed: `undefined`, as the pane shows it all
 * - When no surface places panes, as under `claude -p`: what the pane would show, for the command to print
 * @example
 * await showSystemPrompt($) // in a terminal session
 * // => undefined, and the pane shows the system prompt, or `Could not show the system prompt: <reason>`
 */
async function showSystemPrompt($: EngineInterface): Promise<string | undefined> {
  let paneText: string
  try {
    const { sections } = await $.prompt.compose()
    // A blank line between sections, as the request has it
    paneText = sections.map(section => section.text).join('\n\n')
  } catch (error) {
    // The person looks at the pane for the prompt, so the pane says why there is none
    paneText = `Could not show the system prompt: ${error instanceof Error ? error.message : String(error)}`
  }

  await $.state.set(SYSTEM_PROMPT, paneText)
  const { isPlaced } = await $.ui.open({
    id: PANE_ID,
    title: 'System prompt',
    // The whole window where the layout allows it, and the keyboard, so the arrow and page keys scroll at once
    placement: 'full',
    focus: true,
    closeOnEscape: true,
  })

  // With no pane to read it in, the answer itself carries it
  return isPlaced ? undefined : paneText
}

/**
 * Registers `/show-system-prompt` and draws its pane; the engine calls it at load and on every reload.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 * @returns Nothing; the hooks it adds are the mod.
 * @example
 * // typing `/show-system-prompt`
 * // => a pane shows the prompt's text; Esc closes it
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

  on('command.run', { command: 'show-system-prompt' }, async $ => {
    const printedText = await showSystemPrompt($)
    // Any `text` makes the engine record the command, and the next request then carries `/show-system-prompt`, even with
    // `isTextDisplayOnly`; so only an answer that no pane shows has one
    return printedText === undefined ? {} : { text: printedText, isTextDisplayOnly: true }
  })

  on('ui.render', { component: 'Pane', requestId: PANE_ID }, async ($, e) => {
    const { Text } = $.ui.resolve(e)
    const { value = '' } = await $.state.get(SYSTEM_PROMPT)

    // One control character, such as the ESC of a color code, would blank the whole pane, so each is drawn as U+FFFD
    return <Text>{value.replace(UNDRAWABLE_CHARACTERS, '\uFFFD')}</Text>
  })
}
