import { describe, expect, test } from 'claude-code/testing'

/** `/show-system-prompt` as the person types it. */
const TYPED_COMMAND = {
  command: 'show-system-prompt',
  args: '',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: true, columns: 120 },
} as const

/** The mod's pane as a terminal draws it over the whole window. */
const PANE = {
  plugin: 'show-system-prompt',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'show-system-prompt',
  props: {
    title: 'System prompt',
    isFocused: true,
    bodyColumns: 120,
    placement: 'full',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

describe('register', () => {
  test('the typeahead offers /show-system-prompt, and it runs while Claude is working', async ($, on) => {
    // Arrange
    const offered: { name: string; description: string; immediate?: true }[] = []
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('command.register', (_, e) => {
      offered.push({ name: e.name, description: e.description, immediate: e.immediate })
      return { value: { command: e.name } }
    })

    // Act
    await $.session.start({ cwd: '/Users/me/work/app', surface: 'terminal', isInteractive: true })

    // Assert
    expect(offered).toEqual([
      { name: 'show-system-prompt', description: 'Show the system prompt of this session', immediate: true },
    ])
  })

  test(
    '/show-system-prompt opens a full-window pane with the whole system prompt, what another plugin adds included',
    {
      plugins: [
        {
          name: 'acme',
          register(on) {
            on('prompt.compose', async ($, e, next) => {
              // Claude Code fills the facts the mod's call leaves out; the test kit does not, and `next` wants each
              const composed = await next({
                ...e,
                promptModel: 'claude-test',
                surfaces: [],
                tools: [],
                outputStyle: null,
                traits: [],
              })
              return {
                sections: [...composed.sections, { id: 'acme:policy', text: 'Answer in French.', scope: 'session' }],
              }
            })
          },
        },
      ],
    },
    async ($, on) => {
      // Arrange
      const openedPanes: unknown[] = []
      on('prompt.compose', () => ({
        sections: [
          { id: 'intro', text: 'You are a test agent.', scope: 'shared' },
          { id: 'tone', text: '# Tone\n- Be **brief**.', scope: 'session' },
        ],
      }))
      on('ui.open', (_, e) => {
        openedPanes.push(e)
        return { value: { isPlaced: true } }
      })

      // Act
      const result = await $.command.run(TYPED_COMMAND)
      const pane = await $.ui.mount(PANE)

      // Assert
      expect((await pane.find({ type: 'Text' }))?.text).toBe(
        'You are a test agent.\n\n# Tone\n- Be **brief**.\n\nAnswer in French.',
      )
      expect(openedPanes).toEqual([
        { id: 'show-system-prompt', title: 'System prompt', placement: 'full', focus: true, closeOnEscape: true },
      ])
      // Either one would put `/show-system-prompt` in the next request
      expect(result.text).toBeUndefined()
      expect(result.context).toBeUndefined()
    },
  )

  test('with no surface to draw a pane, as under claude -p, the answer is the whole system prompt', async ($, on) => {
    // Arrange
    on('prompt.compose', () => ({
      sections: [
        { id: 'intro', text: 'You are a test agent.', scope: 'shared' },
        { id: 'tone', text: '# Tone\n- Be **brief**.', scope: 'session' },
      ],
    }))
    on('ui.open', () => ({ value: { isPlaced: false, reason: 'no-surface: nothing draws this session' } }))

    // Act
    const result = await $.command.run(TYPED_COMMAND)

    // Assert
    expect(result.text).toBe('You are a test agent.\n\n# Tone\n- Be **brief**.')
    expect(result.isTextDisplayOnly).toBe(true)
  })

  test('running /show-system-prompt again shows the system prompt as it is then', async ($, on) => {
    // Arrange
    let toneText = 'Be brief.'
    on('prompt.compose', () => ({ sections: [{ id: 'tone', text: toneText, scope: 'session' }] }))
    on('ui.open', () => ({ value: { isPlaced: true } }))
    await $.command.run(TYPED_COMMAND)
    const pane = await $.ui.mount(PANE)
    toneText = 'Be thorough.'

    // Act
    await $.command.run(TYPED_COMMAND)

    // Assert
    expect((await pane.find({ type: 'Text' }))?.text).toBe('Be thorough.')
  })

  test('a system prompt that cannot be composed: the pane says why', async ($, on) => {
    // Arrange
    // No hook answers prompt.compose here, so the mod's call rejects with the engine's reason
    on('ui.open', () => ({ value: { isPlaced: true } }))

    // Act
    const result = await $.command.run(TYPED_COMMAND)
    const pane = await $.ui.mount(PANE)

    // Assert
    expect((await pane.find({ type: 'Text' }))?.text).toBe(
      'Could not show the system prompt: no implementation for prompt.compose',
    )
    expect(result.text).toBeUndefined()
  })

  test('a system prompt that cannot be composed under claude -p: the answer says why', async ($, on) => {
    // Arrange
    // No hook answers prompt.compose here, so the mod's call rejects with the engine's reason
    on('ui.open', () => ({ value: { isPlaced: false, reason: 'no-surface: nothing draws this session' } }))

    // Act
    const result = await $.command.run(TYPED_COMMAND)

    // Assert
    expect(result.text).toBe('Could not show the system prompt: no implementation for prompt.compose')
  })

  test('a color code in the system prompt does not blank the pane', async ($, on) => {
    // Arrange
    on('prompt.compose', () => ({
      sections: [{ id: 'tone', text: 'Errors are \u001b[31mred\u001b[0m.\n\tKeep the tab.', scope: 'session' }],
    }))
    on('ui.open', () => ({ value: { isPlaced: true } }))
    await $.command.run(TYPED_COMMAND)

    // Act
    const pane = await $.ui.mount(PANE)

    // Assert
    expect((await pane.find({ type: 'Text' }))?.text).toBe('Errors are \uFFFD[31mred\uFFFD[0m.\n\tKeep the tab.')
  })
})
