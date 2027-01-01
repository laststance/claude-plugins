import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { StepStatus } from '../types'
import { LEFT_MARGIN, MAX_STEPS, SYSTEM_PROMPT, TOOL_DESCRIPTION, TOP_MARGIN, UPDATE_PLAN } from './constants'
import { isFinished } from './utils/isFinished'
import { moveSteps } from './utils/moveSteps'
import { readSteps } from './utils/readSteps'
import { stepsInView } from './utils/stepsInView'
import { toOneLine } from './utils/toOneLine'

/** The list on the screen. A resume brings it back. */
const planAtom = atom({ plugin: 'task-list', key: 'plan' } as const, null)

/** What stands before a step, as in Claude Desktop: a check, a half circle, a dotted circle. */
const MARKS: Record<StepStatus, string> = { completed: '✔', in_progress: '◐', pending: '◌' }

/**
 * Registers the `update_plan` tool, the system prompt that asks for it and the list above the prompt.
 *
 * The engine calls it at load and on every reload. Claude Desktop keeps its own list, so the mod does nothing outside the terminal.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 * @returns Nothing; the hooks it adds are the mod.
 * @example
 * // the person types: Fix add and run the tests
 * // => above the prompt: "◐ Fix add" and "◌ Run the tests", then "✔ Fix add" and "◐ Run the tests", then "✔ 2 steps done"
 */
export const register: Register = on => {
  /** Who sent the last prompt: a turn that background work starts belongs to the request before it. */
  let isPromptFromPerson = false
  /** The list stands from an earlier request, and Claude has not touched it in this turn. */
  let isFromEarlierRequest = false
  /** The turn ends, but background work will wake Claude again. */
  let isWaitingForWork = false

  on('session.start', async ($, e, next) => {
    if (e.surface === 'terminal') {
      await $.tool.register({
        name: 'update_plan',
        title: 'Task list',
        description: TOOL_DESCRIPTION,
        inputSchema: {
          type: 'object',
          properties: {
            intro: { type: 'string', description: 'With items: one short sentence, what you do now.' },
            items: {
              type: 'array',
              description: `1 to ${MAX_STEPS} steps.`,
              items: {
                type: 'object',
                properties: { content: { type: 'string' }, status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] } },
                required: ['content', 'status'],
              },
            },
            advance: { type: 'boolean' },
            done: { type: 'array', items: { type: 'integer' } },
            start: { type: 'integer' },
          },
        },
        // Claude must see the schema from the first message on
        isDeferred: false,
        isConcurrencySafe: true,
      })
    }
    return next(e)
  })

  // The list shows the main conversation, so a subagent does not get the tool
  on('tool.offer', { tool: UPDATE_PLAN }, ($, e, next) => (e.agentId === undefined ? next(e) : { isOffered: false }))

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    // No tool: another surface, a subagent or a deny rule
    if (!e.tools.includes(UPDATE_PLAN)) return composed
    return { sections: [...composed.sections, { id: 'task-list:rules', text: SYSTEM_PROMPT, scope: 'session' }] }
  })

  on('tool.call', { tool: UPDATE_PLAN }, async ($, e) => {
    // A whole list
    if (e.items !== undefined) {
      const steps = readSteps(e.items)
      // The list that stands is still right, and Claude sends this one again
      if (steps.length === 0) return { deny: 'items needs at least one step with content and status.' }
      isFromEarlierRequest = false
      await update($, planAtom, () => ({ intro: toOneLine(e.intro), steps }), { lasts: 'transcript' })
      return { result: `Task list shown (${steps.length} steps).` }
    }

    // A move on the list that stands
    const plan = await read($, planAtom)
    // As after /clear: Claude has to say what the steps are
    if (plan === null) return { deny: 'No task list stands. Send the whole plan: {"intro": "...", "items": [...]}.' }
    const numbers = [...(Array.isArray(e.done) ? e.done : []), ...(e.start === undefined ? [] : [e.start])]
    // Nothing in the call says what to move
    if (e.advance !== true && numbers.length === 0) return { deny: 'Send {"items": [...]}, {"advance": true}, or {"done": [n], "start": m}.' }
    const isInRange = numbers.every(number => Number.isInteger(number) && number >= 1 && number <= plan.steps.length)
    // Claude counts on a list it no longer has right, so moving any step would show something false
    if (!isInRange) return { deny: `The steps are numbered 1 to ${plan.steps.length}.` }

    isFromEarlierRequest = false
    const moved = await update($, planAtom, now => (now === null ? null : { ...now, steps: moveSteps(now.steps, e) }), { lasts: 'transcript' })
    const inProgress = (moved?.steps ?? []).flatMap((step, index) => (step.status === 'in_progress' ? [index + 1] : []))
    return { result: `Task list updated. In progress: ${inProgress.join(', ') || 'none'} of ${plan.steps.length}.` }
  })

  on('prompt.submit', ($, e, next) => {
    isPromptFromPerson = e.origin.kind === 'composer'
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    // A subagent's turn is part of the same request
    if (e.agentId !== undefined) return next(e)
    isFromEarlierRequest = isPromptFromPerson
    isPromptFromPerson = false
    isWaitingForWork = false
    // A finished list has done its work once the next turn begins
    await update($, planAtom, plan => (plan !== null && isFinished(plan) ? null : plan), { lasts: 'transcript' })
    return next(e)
  })

  on('classic.Stop', ($, e, next) => {
    isWaitingForWork = (e.background_tasks ?? []).length > 0
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    // After Esc or an API error the list stays as it was: that is how far Claude got
    if (e.agentId !== undefined || e.reason !== 'answer') return next(e)
    await update(
      $,
      planAtom,
      plan => {
        // A whole turn went by without it, so the person has moved on
        if (plan === null || isFromEarlierRequest) return null
        // Steps are left: Claude stopped to ask, so nothing is checked off
        const isLastStep = plan.steps.every(step => step.status !== 'pending')
        if (!isLastStep || isWaitingForWork) return plan
        return { ...plan, steps: plan.steps.map(step => ({ ...step, status: 'completed' as const })) }
      },
      { lasts: 'transcript' },
    )
    return next(e)
  })

  // The summary of a compaction does not hold the list, and Claude moves it by step numbers
  on('classic.SessionStart', async ($, e, next) => {
    const result = await next(e)
    const plan = e.source === 'compact' ? await read($, planAtom) : null
    if (plan === null || isFinished(plan)) return result
    const lines = plan.steps.map((step, index) => `${index + 1}. [${step.status}] ${step.content}`)
    const note = `The task list above the person's prompt stands like this. Keep it current with \`${UPDATE_PLAN}\`:\n${lines.join('\n')}`
    return { ...result, additionalContext: [...(result.additionalContext ?? []), note] }
  })

  // The list itself shows each update, so the transcript needs neither the call nor its answer. An error and ctrl+o still show them
  on('ui.render', { component: 'ToolUse', surface: 'terminal', props: { tool: UPDATE_PLAN } }, ($, e, next) => {
    if (e.props.isErrored || e.props.isExpanded === true) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
  on('ui.render', { component: 'ToolResult', surface: 'terminal', props: { tool: UPDATE_PLAN } }, ($, e, next) => {
    if (e.props.isErrored || e.props.isExpanded === true) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  on('ui.render', { component: 'AbovePrompt', surface: 'terminal' }, async ($, e, next) => {
    const plan = await read($, planAtom)
    // The engine asks the person a question in the same place, which goes first
    if (plan === null || e.props.hasSurvey) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    // One row is enough for finished work: the list stays until the next prompt
    if (isFinished(plan)) {
      return (
        <Box paddingLeft={LEFT_MARGIN} paddingTop={e.props.maxRows > TOP_MARGIN ? TOP_MARGIN : 0}>
          <Text wrap="truncate" dimColor>{`${MARKS.completed} ${plan.steps.length} ${plan.steps.length === 1 ? 'step' : 'steps'} done`}</Text>
        </Box>
      )
    }

    const view = stepsInView(plan.steps, e.props.maxRows)
    return (
      <Box flexDirection="column" paddingLeft={LEFT_MARGIN} paddingTop={view.topMargin}>
        {plan.intro === '' || !view.isIntroShown ? null : <Text wrap="truncate">{plan.intro}</Text>}
        {view.above === 0 ? null : <Text dimColor>{`  +${view.above} above`}</Text>}
        {view.steps.map(step => (
          <Text wrap="truncate" dimColor={step.status !== 'in_progress'} bold={step.status === 'in_progress'}>
            {`${MARKS[step.status]} ${step.content}`}
          </Text>
        ))}
        {view.below === 0 ? null : <Text dimColor>{`  +${view.below} below`}</Text>}
      </Box>
    )
  })
}
