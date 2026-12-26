/**
 * The name Claude Code gives a Serena tool. Group 1 is the server as `$.mcp.call` takes it, group 2 the tool's own name.
 *
 * - `mcp__serena__find_symbol`: a server the person configured as `serena`
 * - `mcp__plugin_lsp-serena_serena__find_symbol`: a server named `serena` that a plugin bundles, here lsp-serena
 */
export const SERENA_TOOL_NAME = /^mcp__(serena|plugin_.+?_serena)__(.+)$/

/** The server the person configured: the briefing is about this one when a plugin bundles another. */
export const CONFIGURED_SERENA_SERVER = 'serena'

/** Only offered when Serena started without a project; its presence means nothing is active yet. */
export const ACTIVATE_PROJECT_TOOL = 'activate_project'

/** The Serena tool that answers the Serena Instructions Manual. */
export const INITIAL_INSTRUCTIONS_TOOL = 'initial_instructions'

/**
 * What marks a project root, checked in every directory from the working directory up.
 *
 * The same rule as Serena's `--project-from-cwd`: the nearest directory holding either one wins.
 */
export const PROJECT_MARKERS = ['.serena/project.yml', '.git'] as const

/** The system prompt section this mod adds; `<plugin>:<name>` as plugin sections are named. */
export const BRIEFING_SECTION_ID = 'serena-activate:briefing'

/**
 * How long the running server may take to answer its manual, which it does in about 0.1 seconds.
 *
 * The first prompt waits on it, and the engine sets no limit of its own on `$.mcp.call`.
 */
export const READ_MANUAL_TIMEOUT_MS = 5_000
