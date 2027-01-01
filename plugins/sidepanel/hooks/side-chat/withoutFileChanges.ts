import type { Args, EngineInterface, Next, NextResult, On } from 'claude-code'

import { getSideTasks } from './chatState'
import { lockWrites } from './lockWrites'
import { mayWriteFile } from './mayWriteFile'

/**
 * The tools that change no file of the person, whether Claude Code marks them as reading or not. What an agent, a skill or a
 * workflow does is checked call by call.
 */
const CHANGES_NO_FILE = ['Agent', 'Skill', 'Workflow', 'TaskCreate', 'TaskUpdate', 'TaskStop', 'TodoWrite', 'McpEvents']

/** The tools that run a shell command, which can be locked instead of refused. */
const RUNS_COMMAND = ['Bash', 'Monitor']

/** The tools that write one file, which they name. */
const WRITES_FILE = ['Write', 'Edit']

/** What the side agent reads when a call is refused. */
const REFUSAL =
  'A side chat changes no files of the person, and this call could. Read instead, or tell the person what to change. What a skill makes can go to /tmp, and a new .html page to any folder outside Git repositories.'

/** What it reads when the arguments it gave a skill could write. */
const ARGUMENTS_REFUSAL =
  'A side chat changes no files of the person, and the arguments of this skill would become part of a command. Use the skill without < > | & ; $ ( ) ` and options in them.'

/** What it reads when it writes to the main chat, one of its agents or another session. */
const MESSAGE_REFUSAL = 'A side chat can send messages only to agents it started. Tell the person instead.'

/** What it reads when a subagent would get a worktree or another computer of its own. */
const ISOLATION_REFUSAL = 'A side chat changes no files of the person, and this would add a folder and a branch to the project. Start the agent without isolation.'

/** What stands between the id of a `Skill` call and the number of a command that runs as the skill loads. */
const SKILL_COMMAND = ':preamble-'

/** Arguments that can make a skill's command write: by a command of their own, or by an option like `--output=a.ts`. */
const CAN_WRITE = /[<>|&;$`()\n]|^-\S/

type Verdict = NextResult<'tool.check'>

/** What Claude Code decided about each command that was refused here because it could write, by the id of its call. */
const refusedCommands = new Map<string, Verdict>()

/** The same, for each command that runs locked now. */
const lockedCommands = new Map<string, Verdict>()

/** The arguments of each skill that loads now, by the id of its call. */
const skillArguments = new Map<string, string>()

/**
 * Adds the check that keeps side chats from changing files; `registerSideChat` calls it once at load.
 *
 * It sits at the permission check, which Claude Code makes for each call in every permission mode, and it goes by Claude Code's
 * own mark for calls that only read. A tool that does not say so is refused, as it may write.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 */
export function registerWithoutFileChanges(on: On): void {
  on('tool.check', { agentId: /./ }, async ($, e, next) => {
    const verdict = await next(e)
    if (verdict.decision === 'deny' || !(await getSideTasks($)).includes(e.agentId ?? '')) return verdict
    const { tool, tool_use_id: id = '', isReadOnly } = e
    // The person's rules speak of the command itself, not of the lock around it. Where both say the same, the verdict stays Claude Code's own
    const decided = lockedCommands.get(id)
    if (decided !== undefined) return decided.decision === verdict.decision ? verdict : decided
    const { command, args = '', file_path: path = '', to = '', isolation } = e.input as Partial<Record<'command' | 'args' | 'file_path' | 'to' | 'isolation', string>>
    // Claude Code marks a message as reading, but another agent would act on it, with rights a side chat has not
    if (tool === 'SendMessage' && !(await isOwnAgent($, to))) return { decision: 'deny', reason: MESSAGE_REFUSAL }
    if (tool === 'Agent' && isolation !== undefined) return { decision: 'deny', reason: ISOLATION_REFUSAL }
    if (tool === 'Skill') skillArguments.set(id, args)
    if (isReadOnly === true || CHANGES_NO_FILE.includes(tool)) return verdict
    const [skillCall = '', isOfSkill] = id.split(SKILL_COMMAND)
    // Without its own commands a skill does not load, and no lock can be put around them
    if (isOfSkill !== undefined) return canArgumentsWrite(command ?? '', skillArguments.get(skillCall)) ? { decision: 'deny', reason: ARGUMENTS_REFUSAL } : verdict
    if (WRITES_FILE.includes(tool) && (await mayWriteFile($, path))) return verdict
    // A Monitor can also listen to an address, which writes nothing
    if (tool === 'Monitor' && command === undefined) return verdict
    if (RUNS_COMMAND.includes(tool)) refusedCommands.set(id, verdict)
    return { decision: 'deny', reason: REFUSAL }
  }).catch(() => ({ decision: 'deny', reason: REFUSAL }))
}

/**
 * Makes a call of a side agent, and makes it again with its writes locked when it was refused as a command that could write.
 *
 * The `tool.call` hook of `registerSideChat` calls it in place of `next`. Only macOS has the lock; elsewhere the refusal stands.
 *
 * @param e - The call.
 * @param next - Makes it.
 * @returns What came of the call, or of the second one.
 */
export async function callWithoutFileChanges($: EngineInterface, e: Args<'tool.call'>, next: Next<'tool.call'>): Promise<NextResult<'tool.call'>> {
  const id = e.tool_use_id
  const called = await next(e)
  const verdict = refusedCommands.get(id)
  refusedCommands.delete(id)
  skillArguments.delete(id)
  if (verdict === undefined || (await $.session.info()).platform !== 'macos') return called
  const { command } = e as { command?: unknown }
  lockedCommands.set(id, verdict)
  try {
    return await next({ ...e, command: lockWrites(String(command), await $.session.root()) } as Args<'tool.call'>)
  } finally {
    lockedCommands.delete(id)
  }
}

/** Whether a message goes to an agent that a side chat started; `SendMessage` takes an id or a name. */
async function isOwnAgent($: EngineInterface, to: string): Promise<boolean> {
  const sideTasks = await getSideTasks($)
  return sideTasks.includes(to) || (await $.agent.list()).some(({ id, name }) => name === to && sideTasks.includes(id))
}

/**
 * Whether a skill's command holds arguments that can make it write.
 *
 * The text of a skill can name all arguments, as `$ARGUMENTS`, or one, as `$0`. Claude Code takes quotes and backslashes out of
 * one, so they count on neither side here.
 *
 * @example
 * canArgumentsWrite('gh pr view 98; touch a.ts', '98; touch a.ts') // => true
 * canArgumentsWrite('start-skill 2>&1', 'cats & dogs') // => false, as the `&` is the skill's own
 */
function canArgumentsWrite(command: string, args = ''): boolean {
  const [written, given] = [command, args].map(text => text.replace(/["'\\]/g, '')) as [string, string]
  // A line break is part of a word, since it begins a command like `;` does
  return [given.trim(), ...given.split(/[ \t]+/)].some(
    // A sign alone must stand alone in the command too: `&` is also half of `&&`
    text => CAN_WRITE.test(text) && (text.length > 1 ? written.includes(text) : ` ${written} `.includes(` ${text} `)),
  )
}
