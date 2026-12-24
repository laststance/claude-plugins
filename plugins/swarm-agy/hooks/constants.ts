import type { WorkerState } from '../types'
import type { McpServer } from './types'

/** The slash command, without the slash. */
export const SWARM_COMMAND = 'swarm-agy'

/** One child serves every worker; behind it each worker runs in a process of its own. */
export const CHILD_COMMAND: readonly string[] = ['agy', 'acp', '--sandbox', '--process-per-session']

/** Google asks for this where another program runs agy, so that two updates do not collide. */
export const CHILD_ENVIRONMENT = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }

/** Prints the Gemini limits. The mod asks no other source: Google wants its internal ones left alone. */
export const USAGE_COMMAND: readonly string[] = ['agy', 'usage', '--json']

export const DEFAULT_MODEL = 'gemini-4-neon'
export const DEFAULT_LEVEL = 'low'
export const DEFAULT_MAX_WORKERS = 6

/** What every model a worker may run on begins with; the others on the plan draw on another quota. */
export const MODEL_PREFIX = 'gemini-'

/** The longest name a worker may have: it becomes part of a folder and a branch. */
export const WORKER_NAME = /^[a-z][a-z0-9-]{0,31}$/

/** The name that means every worker in a `stop` call. */
export const EVERY_WORKER = 'all'

/** How long a worker may take to start. */
export const START_LIMIT_MS = 60_000
/** How long a running worker may stay silent. A long command sends nothing while it runs. */
export const SILENCE_LIMIT_MS = 10 * 60_000
/** How long a report waits for the reports of the other workers. */
export const HOLD_LIMIT_MS = 10 * 60_000
/** How long a delivery waits for reports that come at the same moment, as when `agy` ends under several workers. */
export const COLLECT_MS = 300
/** How long `stop` waits for `agy` to confirm that a worker has ended. Within the 10 s a hook has of its own. */
export const CLOSE_LIMIT_MS = 5_000
/** How long after a command its held reports go out: the engine refuses a prompt that a command sends while it runs. */
export const AFTER_COMMAND_MS = 100
/** How often the rows count on and the time limits are looked at. */
export const TICK_MS = 1_000
/** How old the Gemini limits on the rows may get while workers run. */
export const LIMITS_AGE_MS = 5 * 60_000
/** How long `agy usage` may take; it takes about 6 s. */
export const USAGE_TIMEOUT_MS = 30_000
/** How long one git command may take. */
export const GIT_TIMEOUT_MS = 30_000
export const MS_PER_SECOND = 1_000
export const SECONDS_PER_MINUTE = 60

/** How often a worker is told to go on after a refused action, for each message it got. */
export const MAX_CONTINUATIONS = 3
/** How much of an answer one report holds. */
export const MAX_REPORT_CHARACTERS = 8_000
/** How many changed files one report names. */
export const MAX_LISTED_FILES = 40
/** How many uncommitted files a refusal names. */
export const MAX_NAMED_FILES = 5
/** How much of the child's last error output a failure quotes. */
export const MAX_ERROR_CHARACTERS = 500

/** From how many columns on a worker row has room for the time, and for the tokens. */
export const TIME_FROM_COLUMNS = 60
export const TOKENS_FROM_COLUMNS = 80
/** How wide `/swarm-agy status` prints a worker. */
export const STATUS_COLUMNS = 200

/** The mark of a last line that asks Claude something. */
export const QUESTION_MARK = 'QUESTION:'

/** The sign of each state on a worker row. */
export const STATE_MARKS: Record<WorkerState, string> = { starting: '○', running: '●', idle: '✓', waiting: '◐', failed: '✗' }

/** The order the worker rows stand in: what needs a look first. */
export const ROW_ORDER: readonly WorkerState[] = ['waiting', 'failed', 'running', 'starting', 'idle']

/** The keys a shell request inside the sandbox has (agy 1.6.4). `BypassSandbox` is the one that must not pass. */
export const SANDBOXED_COMMAND_KEYS: readonly string[] = ['CommandLine', 'WaitMsBeforeAsync', 'NotificationTimeoutSeconds', 'toolSummary']

/** The browser of a `browser` worker: headless, with a profile of its own that ends with it. */
export const BROWSER_SERVER: McpServer = {
  name: 'swarm-browser',
  command: 'npx',
  args: ['-y', 'chrome-devtools-mcp@1.17.0', '--headless', '--isolated'],
  env: [],
}

/** The tools of {@link BROWSER_SERVER} that look at a page or act on it. Left out: those made to write or read files. */
export const BROWSER_TOOLS: readonly string[] = [
  'click',
  'close_page',
  'drag',
  'emulate',
  'evaluate_script',
  'fill',
  'fill_form',
  'get_console_message',
  'get_css_styles',
  'get_network_request',
  'handle_dialog',
  'hover',
  'list_console_messages',
  'list_network_requests',
  'list_pages',
  'navigate_page',
  'new_page',
  'press_key',
  'resize_page',
  'select_page',
  'take_screenshot',
  'take_snapshot',
  'type_text',
  'wait_for',
]

/** The folder of the workers' worktrees in the main repository. */
export const WORKTREES_FOLDER = '.claude/worktrees'
/** What the folder and the branch of a worker's worktree begin with. */
export const WORKTREE_PREFIX = 'swarm-agy-'
export const BRANCH_PREFIX = 'swarm-agy/'
/** The two state letters and the space `git status --porcelain` puts in front of each path. */
export const GIT_STATUS_PREFIX_CHARACTERS = 3

/** The JSON-RPC answer to a request the mod does not serve. */
export const METHOD_NOT_FOUND_CODE = -32_601
/** What `agy` answers about a worker that has ended already. */
export const SESSION_NOT_FOUND_CODE = -32_002
