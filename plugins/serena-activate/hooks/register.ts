import type { EngineInterface, Register } from 'claude-code'

import { BRIEFING_SECTION_ID, SERENA_TOOL_NAME } from './constants'
import { buildBriefingText } from './utils/buildBriefingText'
import { findProjectRoot } from './utils/findProjectRoot'
import { findSerenaServer } from './utils/findSerenaServer'
import { loadSerenaManual } from './utils/loadSerenaManual'
import type { SerenaManualResult } from './utils/loadSerenaManual'

/** What the hooks look up once per session and share; {@link register} makes it and session start resets it. */
type SessionLookup = {
  /** The project root in flight or settled; absent until a hook first needs it. */
  projectRoot: Promise<string | undefined> | undefined
  /** Each briefed server's manual, by server name, a failure included, so the system prompt stays the same between turns. */
  manualByServerName: Map<string, Promise<SerenaManualResult>>
  /** Whether the person was already shown how the briefing went this session. */
  hasReportedOutcome: boolean
}

/**
 * Answers the project Serena activated, looking it up from the working directory when no hook has yet; called by the hooks of {@link register}.
 *
 * @param $ - The engine interface of the hook asking.
 * @param lookup - The session's shared lookup, filled in by the first caller.
 * @returns
 * - The project root: the nearest directory with `.serena/project.yml` or `.git`, from the working directory up
 * - `undefined` outside any project, where Serena activated nothing
 * @example
 * await lookUpProjectRoot($, { projectRoot: undefined, manualByServerName: new Map(), hasReportedOutcome: false })
 * // => '/Users/me/work/app'
 */
async function lookUpProjectRoot($: EngineInterface, lookup: SessionLookup): Promise<string | undefined> {
  lookup.projectRoot ??= $.session.cwd().then(startDirectory => findProjectRoot($, startDirectory))
  return lookup.projectRoot
}

/**
 * Registers the hooks that brief Claude on Serena without waiting for Claude to activate it; the engine calls it at load and on every reload.
 *
 * - `session.start` starts looking up the project, from the directory Serena started in.
 * - `tool.describe` moves Serena's tools out from behind ToolSearch (the `loadTools` option, on by default).
 * - `prompt.compose` adds the briefing, with the running server's manual, as the system prompt's last section.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 * @param options - The `userConfig` values; `loadTools: false` leaves Serena's tools behind ToolSearch.
 * @returns Nothing; the hooks it adds are the mod.
 * @example
 * // A session started in /Users/me/work/app, with Serena connected as an MCP server
 * // => the system prompt ends with "# Serena … activated the project at `/Users/me/work/app` …" and the manual
 */
export const register: Register = (on, options) => {
  const isLoadingTools = options.loadTools !== false
  // A reload makes a fresh one, and session.start fills it again
  const lookup: SessionLookup = { projectRoot: undefined, manualByServerName: new Map(), hasReportedOutcome: false }

  on('session.start', async ($, e, next) => {
    // Started unawaited, so the session is ready without waiting on the disk
    lookup.projectRoot = findProjectRoot($, e.cwd)
    // A hook awaiting the lookup sees a failure; this keeps one nobody awaits from going unhandled
    lookup.projectRoot.catch(() => undefined)
    lookup.manualByServerName.clear()
    lookup.hasReportedOutcome = false

    return next(e)
  })

  // Serena's tools in the prompt's list need no ToolSearch step before Claude can call them
  if (isLoadingTools) {
    on('tool.describe', { tool: SERENA_TOOL_NAME }, async ($, e, next) => {
      const described = await next(e)
      const projectRoot = await lookUpProjectRoot($, lookup)
      // Outside a project Serena has nothing active, so its tools stay out of the way
      if (projectRoot === undefined) {
        return described
      }

      return { ...described, isDeferred: false }
    })
  }

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    const server = await findSerenaServer($)
    // No Serena MCP server in this session: nothing to brief on
    if (server === undefined) {
      return composed
    }
    const projectRoot = await lookUpProjectRoot($, lookup)
    if (projectRoot === undefined) {
      return composed
    }

    // Asked once per server, so every later turn sends the same manual
    const manual = lookup.manualByServerName.get(server.name) ?? loadSerenaManual($, server)
    lookup.manualByServerName.set(server.name, manual)
    const manualResult = await manual

    // Tell the person once per session what Claude was briefed with
    if (!lookup.hasReportedOutcome) {
      lookup.hasReportedOutcome = true
      const projectName = projectRoot.split('/').pop() || projectRoot
      // A toast, not $.ui.status: the engine pins status lines under a ⚠ mark, which reads as a warning
      if (manualResult.isLoaded) {
        $.ui.toast(`Serena ✓ ${projectName}`)
      } else {
        $.ui.toast(`serena-activate: ${manualResult.failure}`)
      }
    }

    const briefingText = buildBriefingText({ projectRoot, server, manualResult, isToolsDeferred: !isLoadingTools })

    return {
      sections: [...composed.sections, { id: BRIEFING_SECTION_ID, text: briefingText, scope: 'session' }],
    }
  })
}
