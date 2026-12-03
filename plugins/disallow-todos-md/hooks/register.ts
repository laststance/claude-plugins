import type { Register } from 'claude-code'

import { buildRefusal } from './utils/buildRefusal'
import { findTodosWrite } from './utils/findTodosWrite'

/**
 * Registers the hook that keeps follow-up work out of TODOS.md; the engine calls it at load and on every reload.
 *
 * - `tool.call`, before the tool runs: a Write, Edit, MultiEdit or NotebookEdit of a file named TODOS.md or
 *   TODO.md, an MCP tool that writes one (Serena's `create_text_file`, GitHub's `push_files`, …), and a Bash or
 *   PowerShell command that would write one, is refused. The model is told to file
 *   each item as an issue in the project's tracker instead. Nothing else is touched, so the file can
 *   still be read, searched, deleted (`rm`, `git rm`) and moved away (`git mv TODOS.md BACKLOG.md`).
 *
 * A hook that fails is passed by, as the engine does for any hook: a guard that breaks must not stop every
 * command and every edit.
 *
 * @param on - Adds a hook beneath the engine's behaviour.
 * @returns Nothing; the hook it adds is the mod.
 * @example
 * // The model calls Write with file_path "/repo/TODOS.md"
 * // => the call is refused, and the model reads "disallow-todos-md: refusing to write /repo/TODOS.md. …"
 */
export const register: Register = on => {
  on('tool.call', ($, e, next) => {
    const protectedPath = findTodosWrite(e)

    // A write to TODOS.md or TODO.md is answered here, so the tool never runs
    if (protectedPath !== undefined) return { deny: buildRefusal($.plugin.name, protectedPath) }

    return next(e)
  })
}
