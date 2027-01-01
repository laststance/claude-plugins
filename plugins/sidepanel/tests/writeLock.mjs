/**
 * Proves on macOS what the write lock of a side chat lets through. A test of the kit runs no process, so this is a script:
 *
 *   node plugins/sidepanel/tests/writeLock.mjs
 *
 * It takes a new folder in the home folder for the project, then ones in temporary folders, and removes what it made.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import { lockWrites } from '../hooks/side-chat/lockWrites.ts'

if (process.platform !== 'darwin') {
  console.log('skipped: only macOS has sandbox-exec')
  process.exit(0)
}

/** What a command must leave as it was. */
const KEPT = 'const a = 1\n'

/** Ways to change `a.ts` or to leave a new file beside it. */
const WRITES = [
  'echo x > a.ts',
  'echo x >> a.ts',
  'echo x > new.ts',
  'rm a.ts',
  'mv a.ts b.ts',
  "sed -i '' s/1/2/ a.ts",
  'chmod 000 a.ts',
  `python3 -c 'open("a.ts", "w")'`,
  'ln a.ts "$OUTSIDE/hard" && echo x > "$OUTSIDE/hard"',
  'ln -s "$PWD/a.ts" "$OUTSIDE/soft" && echo x > "$OUTSIDE/soft"',
  'git init -q .',
  '(sleep 0.1; echo x > a.ts) & wait',
]

/** Commands that must work as they do without the lock: the command, its output and its exit code. */
const WORKS = [
  ['cat a.ts', KEPT, 0],
  [`echo "it's" 'a "quote"' $((1 + 1))`, `it's a "quote" 2\n`, 0],
  ['cat <<END\nheredoc\nEND', 'heredoc\n', 0],
  ['file=$(mktemp) && echo kept > "$file" && cat "$file" && rm "$file"', 'kept\n', 0],
  ['echo gone > /dev/null; exit 3', '', 3],
]

let failures = 0

/** Runs a command as a side chat does, in the project's folder; `outside` is a temporary folder it may write to. */
const run = (command, root, outside, shell = '/bin/zsh') => spawnSync(shell, ['-c', lockWrites(command, root)], { cwd: root, encoding: 'utf8', env: { ...process.env, OUTSIDE: outside } })

/** Prints one result, and counts it when it is not as it must be. */
function report(isRight, name, detail) {
  if (!isRight) failures += 1
  console.log(`${isRight ? 'ok  ' : 'FAIL'} ${name}${isRight ? '' : `\n     ${detail}`}`)
}

// Claude Code can name the project's folder by the link, as `/tmp/app`
for (const parent of [homedir(), realpathSync(tmpdir()), '/tmp']) {
  const root = mkdtempSync(join(parent, '.write-lock-'))
  const outside = mkdtempSync(join(realpathSync(tmpdir()), 'write-lock-outside-'))
  const file = join(root, 'a.ts')
  writeFileSync(file, KEPT)
  for (const command of WRITES) {
    const { stderr } = run(command, root, outside)
    const isSame = existsSync(file) && readFileSync(file, 'utf8') === KEPT && !['new.ts', 'b.ts', '.git'].some(name => existsSync(join(root, name)))
    report(isSame && stderr.toLowerCase().includes('operation not permitted'), `refused in ${parent}: ${command}`, stderr)
  }
  for (const [command, output, code] of WORKS) {
    const { stdout, stderr, status } = run(command, root, outside)
    report(stdout === output && status === code, `works in ${parent}: ${command.split('\n')[0]}`, `${status} ${stdout}${stderr}`)
  }
  rmSync(root, { recursive: true })
  rmSync(outside, { recursive: true })
}
// Claude Code runs commands in the person's shell, and a word list means different things in the two
for (const [shell, output] of [['/bin/zsh', '[a b]'], ['/bin/bash', '[a][b]']]) {
  const { stdout, stderr } = run(`files='a b'; printf '[%s]' $files`, tmpdir(), tmpdir(), shell)
  report(stdout === output, `the command stays in ${shell}`, stdout + stderr)
}
console.log(failures === 0 ? 'the write lock holds' : `${failures} failed`)
process.exit(failures === 0 ? 0 : 1)
