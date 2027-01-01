/**
 * Wraps a command so that macOS lets it write to temporary folders and nowhere else.
 *
 * `callWithoutFileChanges` runs a side agent's command this way when it is not known to only read. Such a command still works as
 * long as it writes no files, like `gh pr view` or the script of a skill, and a write fails with `Operation not permitted`.
 *
 * @param command - The command as the side agent wrote it.
 * @param root - The project's folder. It stays locked also when it lies in a temporary folder.
 * @returns The command line to run in its place. The lock holds for the command and all it starts, but not for a program that runs
 * already and is only asked to do something, like a tmux server.
 *
 * @example
 * lockWrites('npm test', '/work/app') // => `/usr/bin/sandbox-exec -p '(version 1)…' "${BASH:-/bin/zsh}" -c 'npm test'`
 */
export function lockWrites(command: string, root: string): string {
  // macOS goes by real paths, and `/tmp` and `/var` are links into `/private`
  const realRoot = root.replace(/^\/(tmp|var)\//, '/private/$1/')
  // The last rule that fits decides
  const profile = [
    '(version 1)(allow default)(deny file-write*)',
    '(allow file-write* (subpath "/private/tmp")(subpath "/private/var/folders")(subpath "/dev"))',
    `(deny file-write* (subpath ${JSON.stringify(realRoot)}))`,
  ].join('')
  // Claude Code runs commands in the person's shell, zsh or bash, and only bash names itself
  return `/usr/bin/sandbox-exec -p ${quote(profile)} "\${BASH:-/bin/zsh}" -c ${quote(command)}`
}

/** Makes one word of a shell's command line out of any text. */
const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`
