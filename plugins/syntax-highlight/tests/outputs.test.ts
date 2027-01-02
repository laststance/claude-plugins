import { describe, expect, test } from 'claude-code/testing'

import { BLOCK, SHAPE_IDS, assignLines, grammarScopeOf, hasColour, planOutput, sniffMarkdown } from '../outputs.mjs'
import { measureGrowth } from './measureGrowth'

describe('the Language of a whole Output block', () => {
  test('a Markdown file printed after cd is coloured as Markdown', () => {
    // Arrange
    const command = 'cd ~/.claude/skills/desktop-walkthrough/references && cat pitfalls.md records.md'

    // Act
    const plan = planOutput(command, '# Pitfalls from real runs')

    // Assert
    expect(plan).toEqual({ language: 'md', shapes: [], counted: [], columns: [], grepped: [], context: false, prefixes: [] })
  })

  test('a file printed through head keeps the file\'s Language', () => {
    // Arrange
    const command = 'cat src/app.ts | head -40'

    // Act
    const plan = planOutput(command, 'export const app = 1')

    // Assert
    expect(plan.language).toBe('ts')
  })

  test('lines printed with sed -n take the file\'s Language', () => {
    // Arrange
    const command = "sed -n '10,40p' docs/setup.md"

    // Act
    const plan = planOutput(command, '## Setup')

    // Assert
    expect(plan.language).toBe('md')
  })

  test('files of different Languages printed together get no Language', () => {
    // Arrange
    const command = 'cat README.md src/index.ts'

    // Act
    const plan = planOutput(command, '# Readme')

    // Assert
    expect(plan.language).toBeNull()
  })

  test('jq output is coloured as JSON, but not its raw strings', () => {
    // Arrange
    const json = 'curl -s https://api.example.com/items | jq .'
    const raw = 'curl -s https://api.example.com/items | jq -r .name'

    // Act
    const jsonPlan = planOutput(json, '{"a": 1}')
    const rawPlan = planOutput(raw, 'widget')

    // Assert
    expect(jsonPlan.language).toBe('json')
    expect(rawPlan.language).toBeNull()
  })

  test('git diff is coloured as a diff, its --stat summary is not', () => {
    // Arrange
    const patch = 'git diff HEAD~1 -- src'
    const stat = 'git diff --stat'

    // Act
    const patchPlan = planOutput(patch, 'diff --git a/x b/x')
    const statPlan = planOutput(stat, ' x | 2 +-')

    // Assert
    expect(patchPlan.language).toBe('diff')
    expect(statPlan.language).toBeNull()
  })

  test('printed JSON is recognised when the command names no Language', () => {
    // Arrange
    const command = 'curl -s https://api.example.com/items'

    // Act
    const plan = planOutput(command, '{\n  "items": [1, 2]\n}')

    // Assert
    expect(plan.language).toBe('json')
  })

  test('plutil -p output, which opens with a brace, is not taken for JSON', () => {
    // Arrange
    const command = 'plutil -p Info.plist'

    // Act
    const plan = planOutput(command, '{\n  "CFBundleName" => "Grok Bot"\n}')

    // Assert
    expect(plan).toEqual({ language: null, shapes: ['plutil'], counted: [], columns: [], grepped: [], context: false, prefixes: [] })
  })
})

describe('Output shapes in an Output block', () => {
  test('a block mixing grep hits, an ls listing and plutil pairs colours each line by its shape', () => {
    // Arrange
    const command =
      'echo "--- obsidian lines"; grep -Hn -i obsidian ~/.zprofile; ls -la /Applications/Obsidian.app/Contents/MacOS/; plutil -p Info.plist | grep -E CFBundleName -A3 | head -30'
    const lines = [
      '--- obsidian lines',
      '/Users/me/.zprofile:3:# Added by Obsidian',
      '/Applications/Obsidian.app/Contents/MacOS/:',
      'total 408',
      'drwxr-xr-x   4 me  admin     128 10 Nov 16:39 .',
      '-rwxr-xr-x@  1 me  admin   69632 10 Nov 16:39 Obsidian',
      '  "CFBundleName" => "Grok Bot"',
      '    0 => {',
      '--',
    ]

    // Act
    const plan = planOutput(command, lines.join('\n'))
    const scopes = assignLines(lines, plan)

    // Assert
    expect(plan).toEqual({ language: null, shapes: ['ls', 'plutil', 'grep'], counted: [], columns: [], grepped: ['~/.zprofile'], context: true, prefixes: ['path:line:'] })
    expect(scopes).toEqual([
      null,
      'text.output.grep',
      'text.output.ls',
      'text.output.ls',
      'text.output.ls',
      'text.output.ls',
      'text.output.plutil',
      'text.output.plutil',
      'text.output.grep',
    ])
  })

  test('wc counts before a Markdown file keep their own colours inside the Markdown block', () => {
    // Arrange
    const command = 'cd ~/.claude/skills/desktop-walkthrough/references && wc -l *.md && cat this-mac.md'
    const lines = ['      95 developing.md', '     319 total', '# This Mac', '', '- One display']

    // Act
    const plan = planOutput(command, lines.join('\n'))
    const scopes = assignLines(lines, plan)

    // Assert
    expect(plan).toEqual({ language: 'md', shapes: ['wc'], counted: ['*.md'], columns: [1], grepped: [], context: false, prefixes: [] })
    expect(scopes).toEqual(['text.output.wc', 'text.output.wc', BLOCK, BLOCK, BLOCK])
  })

  test('grep -n over one file colours the line numbers it prints without a path', () => {
    // Arrange
    const command = 'grep -n export src/app.ts'
    const lines = ['1:export const greet = 1', '2:export function main() {}']

    // Act
    const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

    // Assert
    expect(scopes).toEqual(['text.output.grep', 'text.output.grep'])
  })

  test('git status --short marks each changed path by its status', () => {
    // Arrange
    const command = 'git status -sb'
    const lines = ['## main...origin/main [ahead 1]', ' M src/a.ts', '?? notes.md']

    // Act
    const plan = planOutput(command, lines.join('\n'))
    const scopes = assignLines(lines, plan)

    // Assert
    expect(plan.shapes).toEqual(['git-status'])
    expect(scopes).toEqual(['text.output.git-status', 'text.output.git-status', 'text.output.git-status'])
  })

  test('a line ending in a colon is a folder header only when ls ran', () => {
    // Arrange
    const line = 'Things to check:'

    // Act
    const withLs = assignLines([line], planOutput('ls -R src', line))
    const withEcho = assignLines([line], planOutput('echo "Things to check:"', line))

    // Assert
    expect(withLs).toEqual(['text.output.ls'])
    expect(withEcho).toEqual([null])
  })

  test('a row drawn before its command was seen is tested against every Output shape', () => {
    // Arrange
    const unknownCommand = ''

    // Act
    const plan = planOutput(unknownCommand, 'src/a.ts:12:const a = 1')

    // Assert
    expect(plan).toEqual({ language: null, shapes: SHAPE_IDS, counted: [], columns: [], grepped: [], context: true, prefixes: ['path:line:', 'path:', 'line:'] })
  })
})

describe('blocks left to Claude Code', () => {
  test('plain echo output has nothing to colour, so Claude Code draws it as is', () => {
    // Arrange
    const lines = ['hello', 'world']

    // Act
    const isColoured = hasColour(lines, planOutput('echo hello; echo world', lines.join('\n')))

    // Assert
    expect(isColoured).toBe(false)
  })
})

// The Output block that led to 0.1.1, rewritten with made-up words but kept line for line in shape: two memory files
// printed after a cd outside the project (frontmatter, timestamps, wiki links, nested lists, colon-ended lines), then
// two names from `ls | grep`. 0.1.0 coloured its `metadata:` and `/ship …:` lines as ls folder headers and grep paths.
const MEMORY_READ_COMMAND =
  'cd /Users/me/.claude/projects/app/memory; cat deploy-lock.md tag-order.md 2>/dev/null; ls ~/.claude/skills/gstack/bin | grep -i docs'
const MEMORY_READ_OUTPUT = [
  '---',
  'name: deploy-check-runs-before-every-tag',
  'description: "Run the deploy-check helper before you tag with /ship when 12.5\'s lock fires: the runner may still hold it"',
  'metadata:',
  '  node_type: memory',
  '  type: feedback',
  '  originSessionId: 1a234567-8b90-1c23-45de-6f78ab90c12d',
  '  modified: 2026-11-20T09:15:42.118Z',
  '---',
  '',
  "The helper.sh's stale-check finds deploy locks that the last runner left behind when its lock timed out",
  '',
  '**Why:** In run 0412 (2026-11-03) the lock held for three hours and every tag waited: the runner crashed, then a `release` re-check.',
  '',
  '**How to apply:**',
  '- Order: lock check → wait for the runner → re-check and tag (not optional, `deploy-check --wait`)',
  '- Keep the lock timeout shorter than the runner timeout. Treat a lock as stale (check `git status`) when no runner holds it.',
  '',
  'Related: [[deploy-lock-stale-runner]], [[tag-only-after-the-check-passes]], [[runner-timeout-and-lock-order]].',
  '---',
  'name: ship-tags-after-the-deploy-check-passes',
  'description: "/ship tag-order notes for the deploy check and the runner queue: run the check first so no stale lock ships"',
  'metadata:',
  '  node_type: memory',
  '  type: feedback',
  '  originSessionId: 2b345678-9c01-2d34-56ef-7a89bc01d23e',
  '  modified: 2026-11-24T18:03:07.524Z',
  '---',
  '',
  '/ship notes from runs 0412 (PR 128) and 0419 (PR 133):',
  '',
  '- **Run the deploy check before tagging, even when the runner looks idle and the queue reads empty.**',
  '  - R412 found (no runner held the lock at tag time): a stale lock from a crashed runner blocked the deploy, then a retry tagged twice',
  "  - R419 (runner 2.104): `deploy-check --wait` returned `stale_lock_found` and the tag went out before the runner's own fix",
  '  - Same root as R412: tag the run in order (lock, wait, check), so no stale lock leaves a broken tag behind',
  '  - Lock timeouts shorter than runner timeouts keep it safe: wait for the check, then a re-check runs the tag123fix pass',
  "- **Lock before tag, over speed.** Waiting for the runner's re-check (its state is in the run log) costs a minute",
  '',
  '**Why:** each skipped check came back as a stale-lock incident in the next deploy (R412, R419).',
  "**How to apply:** on every 12 tags, compare the deploy check with the runner's queue log. On each 3",
  'gstack-docs-candidate',
  'gstack-docs-only',
]

describe('Output shapes inside a Language block', () => {
  test('two memory files read after a cd outside the project stay Markdown on all 42 lines, from frontmatter to the ls | grep names', () => {
    // Arrange
    const lines = MEMORY_READ_OUTPUT

    // Act
    const plan = planOutput(MEMORY_READ_COMMAND, lines.join('\n'))
    const scopes = assignLines(lines, plan)

    // Assert
    expect(plan).toEqual({ language: 'md', shapes: ['ls', 'grep'], counted: [], columns: [], grepped: [], context: false, prefixes: [] })
    expect(scopes).toEqual(new Array(42).fill(BLOCK))
  })

  test('a Markdown heading stays a heading when the command also ran git status', () => {
    // Arrange
    const command = 'git status -sb; cat notes.md'
    const lines = ['## Release notes', '## Usage', '## main', 'Text under them.']

    // Act
    const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

    // Assert
    expect(scopes).toEqual([BLOCK, BLOCK, BLOCK, BLOCK])
  })

  test('a sentence opening with a number stays Markdown when the command also ran wc', () => {
    // Arrange
    const command = 'wc -l notes.md && cat notes.md'
    const lines = ['2 deployments failed', '3 of them on Friday.']

    // Act
    const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

    // Assert
    expect(scopes).toEqual([BLOCK, BLOCK])
  })

  test('indented prose with a number stays Markdown when the command also ran wc, while wc\'s own rows keep their colours', () => {
    // Arrange
    const command = 'wc -l notes.md && cat notes.md'
    const lines = ['      12 notes.md', '  3 items', '    42', '  2024 release', ' 9 doc.md', '25 total']

    // Act
    const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

    // Assert
    expect(scopes).toEqual(['text.output.wc', BLOCK, BLOCK, BLOCK, 'text.output.wc', 'text.output.wc'])
  })

  test('a wc count right-aligned in 8 columns keeps its colours before a file name with a space, while a number followed by wide spacing, or a second number ending in column 8, stays Markdown', () => {
    // Arrange
    const command = 'wc -l "release notes.md" && cat "release notes.md"'
    const lines = ['       6 release notes.md', '      12', '2       **attempts**', '1      2 **pending**', '# Release notes']

    // Act
    const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

    // Assert
    expect(scopes).toEqual(['text.output.wc', 'text.output.wc', BLOCK, BLOCK, BLOCK])
  })

  test('a Markdown line opening with status letters stays Markdown when the command also ran git status, while the status rows keep their colours', () => {
    // Arrange
    const command = 'git status -s && cat notes.md'
    const lines = [' M src/app.ts', '?? "a b.txt"', 'R  old.md -> new.md', '# Notes', 'MR 12 is merged', 'A  quick note', ' A new approach']

    // Act
    const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

    // Assert
    expect(scopes).toEqual(['text.output.git-status', 'text.output.git-status', 'text.output.git-status', BLOCK, BLOCK, BLOCK, BLOCK])
  })

  test('a diff\'s context lines opening with a capital letter stay in the diff when the command also ran git status', () => {
    // Arrange
    const command = 'git status --short && git diff'
    const lines = [' M README.md', 'diff --git a/README.md b/README.md', '@@ -1,3 +1,3 @@', ' A simple approach is best.', '-Old line', '+New line', ' M = 5 stays']

    // Act
    const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

    // Assert
    expect(scopes).toEqual(['text.output.git-status', BLOCK, BLOCK, BLOCK, BLOCK, BLOCK, BLOCK])
  })

  test('times, durations and dates stay Markdown when the Markdown is piped through grep', () => {
    // Arrange
    const command = 'cat notes.md | grep -i deploy'
    const lines = ['09:30 deploy', '7-day trial before deploy', 'Shipped on 2026-11-24 after the deploy review']

    // Act
    const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

    // Assert
    expect(scopes).toEqual([BLOCK, BLOCK, BLOCK])
  })

  test('rows only a command prints keep their own colours inside a Markdown block', () => {
    // Arrange
    const command = 'cat notes.md; grep -n deploy src/app.ts src/b.ts; ls -l docs; git status -sb'
    const lines = [
      '# Notes',
      'src/app.ts:12:const deploy = 1',
      '-rw-r--r--  1 me  staff  120 Nov 27 10:00 a.md',
      'total 48',
      '## main...origin/main [ahead 1]',
      ' M src/app.ts',
    ]

    // Act
    const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

    // Assert
    expect(scopes).toEqual([
      BLOCK,
      'text.output.grep',
      'text.output.ls',
      'text.output.ls',
      'text.output.git-status',
      'text.output.git-status',
    ])
  })

  test('a single-file grep -n hit next to Markdown takes the Markdown colour, as a bare line number reads like prose', () => {
    // Arrange
    const command = 'cat notes.md; grep -n deploy src/app.ts'
    const lines = ['# Notes', '12:const deploy = 1']

    // Act
    const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

    // Assert
    expect(scopes).toEqual([BLOCK, BLOCK])
  })
})

test('a GNU wc count before the name of a file the command counted keeps its colours, so the file after it opens with its frontmatter', () => {
  // Arrange: GNU wc writes a lone file's count unpadded, and the name has a space
  const command = 'wc -l "release notes.md" && cat "release notes.md"'
  const lines = ['7 release notes.md', '---', 'title: Release', '---', '', '2 release notes']

  // Act
  const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

  // Assert: a count before a name wc was not given stays Markdown
  expect(scopes).toEqual(['text.output.wc', BLOCK, BLOCK, BLOCK, BLOCK, BLOCK])
})

test('a GNU wc count of a counted file whose name opens with a number keeps its colours', () => {
  // Arrange: the name's first word is a number, which reads like another count
  const command = 'wc -l "2026 release notes.md" && cat "2026 release notes.md"'
  const lines = ['7 2026 release notes.md', '---', 'title: Release', '---']

  // Act
  const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

  // Assert
  expect(scopes).toEqual(['text.output.wc', BLOCK, BLOCK, BLOCK])
})

test('grep hits in a file or folder with a space in its name that the command grepped keep their colours in a Markdown block', () => {
  // Arrange: the file itself, and a folder searched recursively
  const cases = [
    { command: 'grep -Hn deploy "src/release notes.ts"; cat guide.md', lines: ['src/release notes.ts:12:deploy', '# Guide', '12: items'] },
    { command: 'grep -rn deploy "docs/my notes"; cat guide.md', lines: ['docs/my notes/a.md:3:deploy', '# Guide', '12: items'] },
    // the pattern given with -e and a context value before the file
    { command: 'grep -Hn -A 2 -e "release notes" "src/release notes.ts"; cat guide.md', lines: ['src/release notes.ts:3:x', '# Guide', 'release notes:12: deploy'] },
    // ag's -t takes no value (all text files), while rg's -t takes a file type
    { command: 'ag --nogroup --filename --nocolor -t deploy "src/release notes.ts"; cat guide.md', lines: ['src/release notes.ts:3:deploy', '# Guide', '12: items'] },
    { command: 'rg -n -t md "two words" "docs/a b"; cat guide.md', lines: ['docs/a b/x.md:3:two words', '# Guide', '12: items'] },
  ]

  for (const { command, lines } of cases) {
    // Act
    const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

    // Assert: a bare `12:` row stays Markdown
    expect(scopes).toEqual(['text.output.grep', BLOCK, BLOCK])
  }
})

test('a grep hit in a file without an extension that the command grepped (Makefile:3:) keeps its colours in a Markdown block', () => {
  // Arrange: the strong form takes no path without a `.` or `/`; the command names the file
  const command = 'grep -Hn TODO Makefile; cat guide.md'
  const lines = ['Makefile:3:TODO tidy', '# Guide', 'Makefile: the build entry']

  // Act
  const plan = planOutput(command, lines.join('\n'))
  const scopes = assignLines(lines, plan)

  // Assert: the guide's own line that names the file without a line number stays Markdown
  expect(plan.grepped).toEqual(['Makefile'])
  expect(scopes).toEqual(['text.output.grep', BLOCK, BLOCK])
})

test('a date in a Markdown block (2026-11-28) stays Markdown after a grep of a file named 2026', () => {
  // Arrange: a context row of the file `2026` would read `2026-11-`, the same as the date
  const command = 'grep -Hn -e deploy 2026 -; cat guide.md'
  const lines = ['2026:3:deploy', '2026-11-28 release', '-12- items']

  // Act
  const plan = planOutput(command, lines.join('\n'))
  const scopes = assignLines(lines, plan)

  // Assert: stdin (`-`) is no named file
  expect(plan.grepped).toEqual(['2026'])
  expect(scopes).toEqual(['text.output.grep', BLOCK, BLOCK])
})

test('the context row after a grep hit in a file without an extension (Makefile-4-) keeps the grep colours, so its text opens no comment in the file printed next', () => {
  // Arrange: grep -A 1 prints the line after the hit as `Makefile-4-`, here opening a block comment
  const command = 'cat a.ts; grep -Hn -A 1 TODO Makefile; cat b.ts'
  const lines = ['const a = 1', 'Makefile:3:// TODO', 'Makefile-4-/*', 'const b = 2']

  // Act
  const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

  // Assert
  expect(scopes).toEqual([BLOCK, 'text.output.grep', 'text.output.grep', BLOCK])
})

test('a grep row under the label given to stdin with -H (release notes.ts:3:) keeps the grep colours between two TypeScript files', () => {
  // Arrange: grep -H prints the label as the file name of the text piped in
  const command = 'head -n 1 a.ts; cat x.ts | grep -Hn --label="release notes.ts" TODO; cat b.ts'
  const lines = ['/* licence', 'release notes.ts:3:// TODO', 'const b = 2']

  // Act
  const plan = planOutput(command, lines.join('\n'))
  const scopes = assignLines(lines, plan)

  // Assert
  expect(plan.grepped).toEqual(['release notes.ts'])
  expect(scopes).toEqual([BLOCK, 'text.output.grep', BLOCK])
})

test('a label names no file when the grep reads a file of its own, so a guide line opening with the label stays Markdown', () => {
  // Arrange: grep reads only src/a.ts, and the label is for stdin
  const command = 'grep -Hn --label="release notes.md" TODO src/a.ts; cat guide.md'
  const lines = ['src/a.ts:3:// TODO', 'release notes.md:3: is where the notes start']

  // Act
  const plan = planOutput(command, lines.join('\n'))
  const scopes = assignLines(lines, plan)

  // Assert
  expect(plan.grepped).toEqual(['src/a.ts'])
  expect(scopes).toEqual(['text.output.grep', BLOCK])
})

test('a file printed after Markdown piped through a numbered grep takes its own Language (TypeScript), as the grep rows are no Markdown print', () => {
  // Arrange
  const output = 'notes.md:3:TODO\nconst a = 1'

  // Act
  const prefixed = planOutput('cat notes.md | grep -Hn --label=notes.md TODO; cat app.ts', output)
  const throughHead = planOutput('cat notes.md | grep -Hn --label=notes.md TODO | head -n 3; cat app.ts', output)
  const bareNumbers = planOutput('cat notes.md | grep -n TODO; cat app.ts', output)
  const unprefixed = planOutput('cat notes.md | grep -v draft; cat app.ts', output)
  const ownFile = planOutput('cat notes.md | grep -n TODO | cat app.ts; cat guide.md', output)

  // Assert: a filter without prefixes still prints Markdown, and a last stage reading its own file prints that file.
  // Rows under a bare `2:` cannot be told from TypeScript lines, so that block has no Language and `2:/* TODO` opens
  // no comment over app.ts
  expect(prefixed.language).toBe('ts')
  expect(throughHead.language).toBe('ts')
  expect(bareNumbers.language).toBe(null)
  expect(unprefixed.language).toBe(null)
  expect(ownFile.language).toBe(null)
})

test('a here-string after a < file is what cat reads, so the block takes no Language from the file', () => {
  // Arrange: the shell applies redirections left to right, and the last one of stdin wins
  const output = 'plain text'

  // Act
  const hereStringLast = planOutput("cat < guide.md <<< 'plain text'", output)
  const fileLast = planOutput("cat <<< 'plain text' < guide.md", output)
  const stdoutAfter = planOutput('cat < guide.md 2> errors.log', output)
  const otherDescriptor = planOutput("cat < guide.md 3<<< 'other text'", output)

  // Assert
  expect(hereStringLast.language).toBe(null)
  expect(fileLast.language).toBe('md')
  expect(stdoutAfter.language).toBe('md')
  expect(otherDescriptor.language).toBe('md')
})

test('a label given to stdin without -H names no file, as grep does not print it', () => {
  // Arrange
  const command = 'cat intro.md; cat draft.md | grep --label="release notes.md" -v draft; cat guide.md'
  const lines = ['# Intro', 'release notes.md:3: is a line of the draft', '# Guide']

  // Act
  const plan = planOutput(command, lines.join('\n'))
  const scopes = assignLines(lines, plan)

  // Assert
  expect(plan.grepped).toEqual([])
  expect(scopes).toEqual([BLOCK, BLOCK, BLOCK])
})

test('Markdown read from a file given with < (cat - guide.md < intro.md) is coloured as Markdown, and stdin of another Language leaves the block plain', () => {
  // Arrange
  const output = '# Intro\n# Guide'

  // Act
  const sameLanguage = planOutput('cat -- - guide.md < intro.md', output)
  const onlyStdin = planOutput('cat < intro.md', output)
  const otherLanguage = planOutput('cat - guide.md < data.json', output)

  // Assert
  expect(sameLanguage.language).toBe('md')
  expect(onlyStdin.language).toBe('md')
  expect(otherLanguage.language).toBe(null)
})

test('a Markdown line that opens with the grep pattern (release notes:12:) stays Markdown, as the pattern is no file', () => {
  // Arrange: the pattern has a space, and the file grepped does not
  const command = "grep -n 'release notes' src/app.ts; cat guide.md"
  const lines = ['release notes:12: deploy', '# Guide']

  // Act
  const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

  // Assert
  expect(scopes).toEqual([BLOCK, BLOCK])
})

test('a Markdown line that opens with the grep pattern stays Markdown when a flag before the pattern takes a value of its own (rg --color never)', () => {
  // Arrange: the flag takes the word after it, so the next word (two words in quotes) is the pattern, not a file
  const commands = [
    'rg --color never "release notes" src/app.ts; cat guide.md',
    'rg --color=never "release notes" src/app.ts; cat guide.md',
    'rg --colors match:fg:red "release notes" src/app.ts; cat guide.md',
    'rg -G "*.lock" --glob-not vendor "release notes" src/app.ts; cat guide.md',
    'rg --maxdepth 2 --max-filesize 1M --max-bytes 4096 "release notes" src/app.ts; cat guide.md',
    'rg --engine pcre2 --dfa-size-limit 1G --regex-size-limit 1G "release notes" src/app.ts; cat guide.md',
    'rg --context-separator .. --field-context-separator - --field-match-separator : --path-separator / "release notes" src/app.ts; cat guide.md',
    'rg --ignore-file .rgignore --type-add web:*.html --type-clear web --in paths.txt --in0 paths0.txt "release notes" src/app.ts; cat guide.md',
    'rg --hostname-bin hostname --hyperlink-format default "release notes" src/app.ts; cat guide.md',
    'grep -n --exclude-from ignored.txt --include-dir src --group-separator .. "release notes" src/app.ts; cat guide.md',
    'git grep -n --parent-basename site "release notes" src/app.ts; cat guide.md',
    'ag --nogroup -W 80 --width 80 --workers 2 "release notes" src/app.ts; cat guide.md',
    'ag --nogroup --color-line-number "1;33" --color-match "30;43" --color-path "1;32" --ackmate-dir-filter src "release notes" src/app.ts; cat guide.md',
  ]
  const lines = ['release notes:12: deploy', '# Guide']

  for (const command of commands) {
    // Act
    const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

    // Assert
    expect({ command, scopes }).toEqual({ command, scopes: [BLOCK, BLOCK] })
  }
})

test('a Markdown line that opens with the git grep pattern stays Markdown when a folder given to git is itself named grep', () => {
  // Arrange: git's own flags take a word each before the subcommand, so the first `grep` is a folder, not the subcommand
  const commands = [
    'git -C grep grep -n "release notes" src/a.ts; cat guide.md',
    'git --namespace grep --config-env core.pager=PAGER --attr-source grep grep -n "release notes" src/a.ts; cat guide.md',
  ]
  const lines = ['release notes:12: deploy', '# Guide']

  for (const command of commands) {
    // Act
    const plan = planOutput(command, lines.join('\n'))
    const scopes = assignLines(lines, plan)

    // Assert: the grep is found past git's own flags, with its file and not its pattern
    expect({ command, grepped: plan.grepped }).toEqual({ command, grepped: ['src/a.ts'] })
    expect({ command, scopes }).toEqual({ command, scopes: [BLOCK, BLOCK] })
  }
})

test('a Markdown file piped through cat -- - stays Markdown, as - is stdin after -- too, and a file named -notes.md after -- is read', () => {
  // Arrange: stdin alone, a file whose name opens with -, stdin with a file of its Language, and with one of another
  const commands = ['cat guide.md | cat -- -', 'cat -- -notes.md', 'cat guide.md | cat -- - -more.md', 'cat guide.md | cat -- - -more.txt']

  // Act
  const languages = commands.map(command => planOutput(command, '# Guide').language)

  // Assert: stdin's Markdown passes through, the named file gives its own Language, and two Languages together give none
  expect(languages).toEqual(['md', 'md', 'md', null])
})

test('the context rows grep prints around a hit keep their colours inside a TypeScript block, told by the hit beside them', () => {
  // Arrange: the row before the hit (-B) and the row after it (-A) name the hit's file and the next line number
  const command = 'cat a.ts; grep -Hn -A 1 -B 1 TODO src/x.ts; cat b.ts'
  const lines = ['const a = 1;', 'src/x.ts-2-/*', 'src/x.ts:3:// TODO', 'src/x.ts-4-*/', 'const b = 2;']

  // Act
  const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

  // Assert
  expect(scopes).toEqual([BLOCK, 'text.output.grep', 'text.output.grep', 'text.output.grep', BLOCK])
})

test('a line shaped like a grep context row stays in the Language when no hit beside it names its file and the next line', () => {
  // Arrange: prose with a number between dashes, a row of another file, and a row whose number is not the next one
  const command = 'cat notes.md; grep -Hn -A 1 TODO src/x.ts; cat guide.md'
  const lines = ['7-day trial', 'src/x.ts:3:// TODO', 'src/y.ts-4-another file', 'src/x.ts-9-not the next line', '# Guide']

  // Act
  const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

  // Assert
  expect(scopes).toEqual([BLOCK, 'text.output.grep', BLOCK, BLOCK, BLOCK])
})

test('a Markdown line that opens with a number stays Markdown when the word after it is the value of a wc flag, not a file wc counted', () => {
  // Arrange: GNU wc's --total takes the next word, which is no file
  const command = 'wc -l --total never "release notes.md"; cat guide.md'
  const lines = ['7 release notes.md', '3 never']

  // Act
  const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

  // Assert
  expect(scopes).toEqual(['text.output.wc', BLOCK])
})

test('a GNU wc count of a file named after -- (a name that opens with -) keeps its colours, and the file after it opens with its frontmatter', () => {
  // Arrange
  const command = "wc -l -- '-release notes.md'; cat -- '-release notes.md'"
  const lines = ['7 -release notes.md', '---', 'title: Release', '---']

  // Act
  const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

  // Assert
  expect(scopes).toEqual(['text.output.wc', BLOCK, BLOCK, BLOCK])
})

describe('colouring never stalls on a pathological line', () => {
  /** Builds a line of any length: `lead`, then `unit` repeated, then `end`. */
  const fill = (unit: string, lead = '', end = '') => (length: number) =>
    `${lead}${unit.repeat(Math.ceil(length / unit.length))}`.slice(0, length - end.length) + end
  const LINES = [
    // made only of dots, slashes, colons, spaces and digits
    ...['.', '/', ':', ' ', '1', '/:', '1 ', '1:', '. ', './', '1.', '1/', '.:', '/1:'].map(unit => ({ label: JSON.stringify(unit), lineOf: fill(unit) })),
    // `git status` rows whose path never ends the way one does: quotes, escapes, rename arrows
    ...['"', '\\"', 'a\\', 'a -> ', '"a" -> '].map(unit => ({ label: `?? ${JSON.stringify(unit)}`, lineOf: fill(unit, '?? ') })),
    // the same kinds of run ending in a character a regex `.` stops at, which a line can still hold: \r, U+2028
    ...['1 ', ' ', '1', '. '].flatMap(unit => ['\r', ' '].map(end => ({ label: `${JSON.stringify(unit)} then ${JSON.stringify(end)}`, lineOf: fill(unit, '', end) }))),
  ]

  // Value: protects=Claude Code's drawing never waits for a line test, as the render hook tests every line synchronously; fails_when=a regex reads a line again from each of its characters, so that one of 200,000 takes seconds; no_claim=a test that is slower by the same factor at every length
  test('every Output shape tests a line in time proportional to its length, up to the 200,000 characters that are coloured, with and without a Language', { timeoutMs: 120_000 }, () => {
    for (const shape of SHAPE_IDS) {
      for (const language of [null, 'md']) {
        for (const { label, lineOf } of LINES) {
          // Arrange
          const plan = { language, shapes: [shape], counted: ['release notes.md'], grepped: ['src/release notes.ts'] }

          // Act
          const { growth } = measureGrowth(line => assignLines([line], plan), lineOf, 200_000)

          // Assert
          expect({ shape, language, line: label, growth: growth < 3 ? 'under 3' : growth }).toEqual({ shape, language, line: label, growth: 'under 3' })
        }
      }
    }
  })
})

describe('Output shapes in a block with no Language', () => {
  // the one line test each Output shape had in 0.1.0, copied as it shipped: 0.1.1 split each into a strong and a weak
  // form, and a block with no Language must still colour exactly the lines 0.1.0 coloured
  const LINE_TESTS_IN_0_1_0 = {
    ls: /^(?:[-bcdlpsD][-rwxsStT]{9}[@+.]?\s+\d+\s|total \d|\S.*:$)/,
    plutil: /^\s*(?:"(?:[^"\\]|\\.)*"|\d+) => /,
    'git-status': /^(?:[ MTADRCU?!]{2} \S|## \S|\t(?:modified|new file|deleted|renamed|typechange|both modified|both added):\s|On branch \S)/,
    wc: /^\s*\d+(?:\s+\d+)*(?:\s+\S.*)?$/,
    grep: /^(?:[^:\s][^:]*?[:-]\d+[:-]|[^:\s]*\/[^:]*:|[^:\s/]+\.[A-Za-z0-9]+:|\d+[:-]|--$)/,
  }
  // every line the tests in this file use, the forms each shape is written for, and 200-character runs of the
  // pathological fills (short enough for 0.1.0's slower grep test)
  const LINES = [
    ...MEMORY_READ_OUTPUT,
    '--- obsidian lines', '/Users/me/.zprofile:3:# Added by Obsidian', '/Applications/Obsidian.app/Contents/MacOS/:', 'total 408',
    'drwxr-xr-x   4 me  admin     128 10 Nov 16:39 .', '-rwxr-xr-x@  1 me  admin   69632 10 Nov 16:39 Obsidian',
    '  "CFBundleName" => "Grok Bot"', '    0 => {', '--',
    '      95 developing.md', '     319 total', '# This Mac', '- One display',
    '1:export const greet = 1', '2:export function main() {}',
    '## main...origin/main [ahead 1]', ' M src/a.ts', '?? notes.md', 'Things to check:', 'src/a.ts:12:const a = 1', 'hello',
    '## Release notes', '## Usage', '## main', 'Text under them.', '2 deployments failed', '3 of them on Friday.',
    '09:30 deploy', '7-day trial before deploy', 'Shipped on 2026-11-24 after the deploy review',
    '# Notes', 'src/app.ts:12:const deploy = 1', '-rw-r--r--  1 me  staff  120 Nov 27 10:00 a.md', 'total 48', ' M src/app.ts',
    '12:const deploy = 1',
    'On branch main', '\tmodified:   src/app.ts', '   src/app.ts', 'MM src/b.ts', 'src/app.ts-11-const before = 0',
    'notes.md:deploy on Friday', '  12  48 320 README.md', '120 total', '95 Makefile', 'src/:', 'total 0',
    // lines holding a character a regex `.` stops at (\r, U+2028, U+2029), in the name and among the counts
    '1 release notes', '2 deployments failed\r', '12\r', '1 2', '1 2\rnotes.md', ' 1 notes.md', '1 x', '       7 a b',
    ...['.', '/', ':', ' ', '1', '/:', '1 ', '1:', '. ', './', '1.', '1/', '.:', '/1:'].map(fill =>
      fill.repeat(Math.ceil(200 / fill.length)).slice(0, 200),
    ),
  ]

  test('every line takes exactly the Output shapes it took in 0.1.0', () => {
    for (const [shape, lineTestIn010] of Object.entries(LINE_TESTS_IN_0_1_0)) {
      // Arrange
      const plan = { language: null, shapes: [shape] }

      // Act
      const scopes = assignLines(LINES, plan)

      // Assert
      const differing = LINES.filter((line, k) => (scopes[k] === `text.output.${shape}`) !== lineTestIn010.test(line))
      expect({ shape, differing }).toEqual({ shape, differing: [] })
    }
  })
})

describe('variables, Markdown by its text and grep context rows', () => {
  test('a file named through a variable set on an earlier line gives the block that file\'s Language', () => {
    // Arrange
    const command = "F=/tmp/CHANGELOG.md\ngrep -nE '^## ' \"$F\" | head -5\nsed -n '3,9p' \"$F\""
    const output = '3:## [1.0.0] - 2026-12-16\n## [1.0.0] - 2026-12-16\n\n- **Fixed** the `x` flag'

    // Act
    const plan = planOutput(command, output)

    // Assert
    expect(plan).toEqual({
      language: 'md',
      shapes: ['grep'],
      counted: [],
      columns: [],
      grepped: ['/tmp/CHANGELOG.md'],
      context: false,
      prefixes: ['line:'],
    })
  })

  test('a variable set twice, set from a command substitution, or used before it is set names no file', () => {
    // Arrange
    const output = 'hello'
    const setTwice = 'F=a.md; F=b.ts; cat "$F"'
    const commandSub = 'F=$(ls | head -1); cat "$F"'
    const usedBefore = 'cat "$F"; F=a.md'

    // Act
    const twicePlan = planOutput(setTwice, output)
    const subPlan = planOutput(commandSub, output)
    const beforePlan = planOutput(usedBefore, output)

    // Assert
    expect(twicePlan.language).toBeNull()
    expect(subPlan.language).toBeNull()
    expect(beforePlan.language).toBeNull()
  })

  // Value: protects=a word made of variables grows no longer than a path can be, so that variables which each repeat the one before ten times never become a word of 10^9 characters;
  //   fails_when=the values are written out in full: the word ends in `.md` then, and the block is taken for Markdown; no_claim=how long a command takes to plan
  test('variables that multiply each other are not written out past the length of a path, and a long path still is', () => {
    // Arrange: `$A` stands for 10 characters, `$B` for 100, `$C` for 1,000, and the word that `cat` gets for 10,000
    const multiplying = 'A=aaaaaaa.md; B=$A$A$A$A$A$A$A$A$A$A; C=$B$B$B$B$B$B$B$B$B$B; cat "$C$C$C$C$C$C$C$C$C$C"'
    const longPath = `F=${'folder/'.repeat(100)}guide.md; cat "$F"`

    // Act
    const multiplyingPlan = planOutput(multiplying, 'hello')
    const longPathPlan = planOutput(longPath, 'hello')

    // Assert
    expect(multiplyingPlan.language).toBeNull()
    expect(longPathPlan.language).toBe('md')
  })

  test('a variable inside single quotes or after a backslash is left as written', () => {
    // Arrange
    const output = 'hello'
    const singleQuoted = "F=a.md; cat '$F'"
    const escaped = 'F=a.md; cat \\$F'

    // Act
    const singlePlan = planOutput(singleQuoted, output)
    const escapedPlan = planOutput(escaped, output)

    // Assert
    expect(singlePlan.language).toBeNull()
    expect(escapedPlan.language).toBeNull()
  })

  test('${NAME} is read like $NAME, and ${NAME:-x} is the value when the command sets one', () => {
    // Arrange
    const output = 'hello'
    const braced = 'F=a.md; cat "${F}"'
    const fallback = 'F=a.md; cat "${F:-b.ts}"'

    // Act
    const bracedPlan = planOutput(braced, output)
    const fallbackPlan = planOutput(fallback, output)

    // Assert
    expect(bracedPlan.language).toBe('md')
    expect(fallbackPlan.language).toBe('md')
  })

  // Value: protects=a variable's name ends at the quote after it, as the shell reads it; fails_when=`"$F"md` is looked up as `Fmd`, so the file has no Language; no_claim=none beyond protects
  test('a file whose name goes on after a quoted variable has its Language', () => {
    // Arrange
    const quoted = 'F=guide.; cat "$F"md'
    const emptyQuotes = "F=guide.; cat $F''md"
    const oneName = 'F=guide.; cat $Fmd'

    // Act
    const quotedPlan = planOutput(quoted, 'hello')
    const emptyQuotesPlan = planOutput(emptyQuotes, 'hello')
    const oneNamePlan = planOutput(oneName, 'hello')

    // Assert
    expect(quotedPlan.language).toBe('md')
    expect(emptyQuotesPlan.language).toBe('md')
    expect(oneNamePlan.language).toBeNull()
  })

  // Value: protects=an unquoted variable that holds two files counts as two, a quoted one as one; fails_when=`guide.md app.ts` is one word, so both files are coloured as TypeScript; no_claim=zsh, which splits neither
  test('two files named in one unquoted variable are coloured only when they share a Language', () => {
    // Arrange
    const twoLanguages = "F='guide.md app.ts'; cat $F"
    const oneLanguage = "F='guide.md notes.md'; cat $F"
    const quoted = "F='release notes.md'; cat \"$F\""
    const assignedOn = "F='guide.md app.ts'; G=$F; cat \"$G\""

    // Act
    const twoLanguagesPlan = planOutput(twoLanguages, 'hello')
    const oneLanguagePlan = planOutput(oneLanguage, 'hello')
    const quotedPlan = planOutput(quoted, 'hello')
    const assignedOnPlan = planOutput(assignedOn, 'hello')

    // Assert
    expect(twoLanguagesPlan.language).toBeNull()
    expect(oneLanguagePlan.language).toBe('md')
    expect(quotedPlan.language).toBe('md')
    expect(assignedOnPlan.language).toBe('ts')
  })

  // Value: protects=a variable that read, unset, printf -v or a loop also sets has no known value; fails_when=the value its one assignment gave is still used, so app.ts is coloured as Markdown; no_claim=other builtins that set a variable
  test('a file named by a variable that another builtin also sets has no Language', () => {
    // Arrange
    const commands = [
      'F=notes.md; read -r F <<< app.ts; cat "$F"',
      'F=notes.md; while IFS= read -r F; do cat "$F"; done < list',
      'F=notes.md; unset F; cat "$F"',
      'F=notes.md; printf -v F %s app.ts; cat "$F"',
      'for F in app.ts; do F=notes.md; cat "$F"; done',
      '(for F in app.ts; do :; done); cat "$F"',
    ]

    // Act
    const languages = commands.map(command => planOutput(command, 'hello').language)

    // Assert
    expect(languages).toEqual([null, null, null, null, null, null])
  })

  // Value: protects=a variable set in a subshell is known there and nowhere after it; fails_when=its value outlives the closing parenthesis, or is lost inside an inner subshell; no_claim=an assignment that `&&` skips
  test('a file named by a variable of a subshell has its Language in the subshell only', () => {
    // Arrange
    const after = '(F=notes.md); cat "$F"'
    const inside = '(F=notes.md; cat "$F")'
    const inner = '(F=notes.md; (cat "$F"))'
    const afterInner = '(G=app.ts; (F=notes.md); cat "$F")'
    const chained = 'cd docs && F=notes.md; cat "$F"'

    // Act
    const languages = [after, inside, inner, afterInner, chained].map(command => planOutput(command, 'hello').language)

    // Assert
    expect(languages).toEqual([null, 'md', 'md', null, 'md'])
  })

  // Value: protects=a command of many parentheses, or of one long list used again and again, does not hold up the session; fails_when=each parenthesis reads all the open ones again, or each use of the list is split into its 200 words; no_claim=a planner that is slower by the same factor at every length
  test('12,000 open subshells, and a list of 200 files used 800 times, are planned in time proportional to the length of the command', { timeoutMs: 120_000 }, () => {
    // Arrange: a variable of its own in each subshell, and a list that grows with its uses, so that their product shows in the growth
    const subshellsOf = (count: number) => `${Array.from({ length: count }, (_, index) => `(F${index}=a.md;`).join('')}${')'.repeat(count)}; cat "$F0"`
    const usesOf = (count: number) => `F='${'a.md '.repeat(count / 4)}'; cat ${'$F '.repeat(count)}`

    // Act
    const subshells = measureGrowth(command => planOutput(command, 'hello'), subshellsOf, 12_000)
    const uses = measureGrowth(command => planOutput(command, 'hello'), usesOf, 800)

    // Assert
    expect(subshells.result.language).toBeNull()
    expect(subshells.growth).toBeLessThan(3)
    expect(uses.growth).toBeLessThan(3)
  })

  test('Markdown from a command that names no Language (curl in a for loop) is coloured as Markdown', () => {
    // Arrange
    const command = 'for p in a b c; do echo "================== $p"; curl -s "https://example.com/docs/$p.md" | head -90; done'
    const output = '---\ntitle: "A"\n---\n\n# A\n\n## What it does\n\n**Nothing is lost.** See [B](https://example.com/b.md).'

    // Act
    const plan = planOutput(command, output)

    // Assert
    expect(plan.language).toBe('md')
  })

  test('one deep heading alone, shell comments, a heading inside a code fence and text past the size limit are not Markdown', () => {
    // Arrange
    const oneHeading = '## only one heading\ntext'
    const shellComments = '# a\n# b\n- c'
    const fencedHeading = '```\n## inside fence\n## also inside\n```'
    const fenceInFence = '````\n```\n## inside fence\n- item\n```\n````'
    const headingAfterFence = '````\n```\n````\n## after the fence'
    const pastLimit = '## a\n- b\n' + 'x'.repeat(200_001 - 9)
    const markdown = '## a\n- b'

    // Act
    const oneHeadingResult = sniffMarkdown(oneHeading)
    const shellCommentsResult = sniffMarkdown(shellComments)
    const fencedHeadingResult = sniffMarkdown(fencedHeading)
    const fenceInFenceResult = sniffMarkdown(fenceInFence)
    const headingAfterFenceResult = sniffMarkdown(headingAfterFence)
    const pastLimitResult = sniffMarkdown(pastLimit)
    const markdownResult = sniffMarkdown(markdown)

    // Assert
    expect(oneHeadingResult).toBeNull()
    expect(shellCommentsResult).toBeNull()
    expect(fencedHeadingResult).toBeNull()
    // the ``` lines inside a ```` block do not end it, so its heading is not the text's
    expect(fenceInFenceResult).toBeNull()
    expect(headingAfterFenceResult).toBe('md')
    expect(pastLimitResult).toBeNull()
    expect(markdownResult).toBe('md')
  })

  // Value: protects=the branch line `git status -b` prints first is no Markdown heading; fails_when=`## main...origin/main` and a commit message with backticks make the whole block Markdown; no_claim=a branch line that a script prints without naming git status
  test('git status -sb before a git log is not Markdown, and Markdown printed after a git status is', () => {
    // Arrange
    const log = '1093f5a Fix the `x` flag of `y`\n- one'
    const notMarkdown = ['## main...origin/main', '## main...origin/main [ahead 1, behind 2]', '## fix/a.b-c', '## HEAD (no branch)', '## No commits yet on main']
    const markdown = '## main...origin/main\n M a.ts\n## What it does\n- Keeps headings coloured'

    // Act
    const languages = notMarkdown.map(branch => planOutput('git status -sb; git log --oneline -2', `${branch}\n${log}`).language)
    const issueLanguage = planOutput('git status -sb; gh issue view 1', markdown).language
    const headingLanguage = planOutput('gh issue view 1', '## Usage\n- one').language

    // Assert
    expect(languages).toEqual([null, null, null, null, null])
    expect(issueLanguage).toBe('md')
    expect(headingLanguage).toBe('md')
  })

  // Value: protects=an Output block of one long line is searched for Markdown without holding up the drawing; fails_when=a mark is looked for again from each character of the line; no_claim=a search that is slower by the same factor at every length
  test('a line of brackets, stars or backticks is searched for Markdown in time proportional to its length, up to the 200,000 characters that are searched', { timeoutMs: 120_000 }, () => {
    // Arrange: backticks that open the line are a fence, and those after a letter are in-line marks
    const outputOf = (line: string, unit: string) => (length: number) => `## a\n${line}`.padEnd(length, unit)

    // Act
    const brackets = measureGrowth(sniffMarkdown, outputOf('', '['), 200_000)
    const stars = measureGrowth(sniffMarkdown, outputOf('', '*'), 200_000)
    const fence = measureGrowth(sniffMarkdown, outputOf('', '`'), 200_000)
    const backticks = measureGrowth(sniffMarkdown, outputOf('a', '`'), 200_000)

    // Assert
    expect(brackets.result).toBeNull()
    expect(brackets.growth).toBeLessThan(3)
    expect(stars.result).toBe('md')
    expect(stars.growth).toBeLessThan(3)
    expect(fence.result).toBe('md')
    expect(fence.growth).toBeLessThan(3)
    expect(backticks.result).toBe('md')
    expect(backticks.growth).toBeLessThan(3)
  })

  test('a date or "7-day" is no grep row when the command\'s grep can print no context rows', () => {
    // Arrange
    const command = 'grep -n x notes | head -5; echo "2026-12-16 release"'
    const lines = ['3:## x', '2026-12-16 release', '7-day trial']

    // Act
    const plan = planOutput(command, lines.join('\n'))
    const scopes = assignLines(lines, plan)

    // Assert
    expect(scopes).toEqual(['text.output.grep', null, null])
  })

  // Value: protects=ag's -W is the width of a row, not context; fails_when=any program's -W counts as context, so a date is coloured as a grep row; no_claim=none beyond protects
  test('a date after an ag -W 80 is no grep row, and a context row of git grep -W is one', () => {
    // Arrange
    const agCommand = 'ag -W 80 x notes; echo "2026-12-16 release"'
    const gitCommand = 'git grep -n -W x src; echo done'

    // Act
    const agScopes = assignLines(['2026-12-16 release'], planOutput(agCommand, '2026-12-16 release'))
    const gitScopes = assignLines(['src/a.ts-3-const y = 2'], planOutput(gitCommand, 'src/a.ts-3-const y = 2'))

    // Assert
    expect(agScopes).toEqual([null])
    expect(gitScopes).toEqual(['text.output.grep'])
  })

  test('the same lines are grep rows when the grep was given -A, -B, -C, --context or -3', () => {
    // Arrange
    const commands = [
      'grep -n -A 1 x notes',
      'grep -n -B 1 x notes',
      'grep -n -C 1 x notes',
      'grep -n --context=1 x notes',
      'grep -n -3 x notes',
    ]
    const lines = ['3:## x', '2026-12-16 release', '7-day trial']

    for (const command of commands) {
      // Act
      const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

      // Assert
      expect({ command, scopes }).toEqual({
        command,
        scopes: ['text.output.grep', 'text.output.grep', 'text.output.grep'],
      })
    }
  })
})

/** The Language planned for a command that printed text which names none by itself. */
const languageOfCommand = (command: string, output = 'hello') => planOutput(command, output).language

/**
 * The Language planned for each of several commands, so a test compares them all at once and a failure names the command.
 *
 * @param commands - The shell commands.
 * @returns the Languages by command
 * @example
 * languagesOfCommands(['cat a.md', 'ls']) // => { 'cat a.md': 'md', ls: null }
 */
const languagesOfCommands = (commands: string[]) => Object.fromEntries(commands.map(command => [command, languageOfCommand(command)]))

describe('commands inside a loop or a condition', () => {
  // Value: protects=the Language of a file printed after do, then, else or {; fails_when=the keyword is read as the program; no_claim=which branch of a condition ran
  test('a file printed after do, then, else or { gives the block its Language', () => {
    // Arrange
    const languages = {
      'for f in a.ts b.ts; do cat "$f"; done': 'ts',
      'if [ -f x.yaml ]; then cat x.yaml; fi': 'yaml',
      'if [ -f x.yaml ]; then echo found; else cat notes.md; fi': 'md',
      'if true; then\n  cat x.yaml\nfi': 'yaml',
      '{ cat a.md; }': 'md',
      'do=1; echo do then else': null,
    }

    // Act
    const planned = languagesOfCommands(Object.keys(languages))

    // Assert
    expect(planned).toEqual(languages)
  })

  // Value: protects=a loop variable stands for its files' shared Language, per loop; fails_when=the first file's Language is given to a loop over several, or a loop's to the next; no_claim=files named by a command substitution
  test('a loop variable has the Language its files share, and none when they differ', () => {
    // Arrange
    const languages = {
      'for f in docs/*.md; do head -5 "$f"; done': 'md',
      'for f in "$DIR"/*.ts; do cat "$f"; done': 'ts',
      'for f in a.ts b.md; do cat "$f"; done': null,
      'for f in $(ls); do cat "$f"; done': null,
      'for f in a.ts; do cat "$f"; done; for f in b.ts c.ts; do cat "$f"; done': 'ts',
      'for f in a.ts; do echo "$f"; done; for f in $(ls); do cat "$f"; done': null,
      'for name in guide notes; do cat "docs/$name.md"; done': 'md',
      'f=a.md; for f in x.ts y.ts; do cat "$f"; done': 'ts',
    }

    // Act
    const planned = languagesOfCommands(Object.keys(languages))

    // Assert
    expect(planned).toEqual(languages)
  })

  // Value: protects=a loop, a select or a read behind a word of the shell's own sets its variable; fails_when=`f` keeps the value it had before the inner loop, so TypeScript is coloured as Markdown; no_claim=a loop inside a function or a case
  test('a loop inside another loop, a condition or a group gives its own variable to the files it prints', () => {
    // Arrange
    const languages = {
      'f=a.md; for d in 1; do for f in b.ts c.ts; do cat "$f"; done; done': 'ts',
      'for d in x y; do for f in "$d"/*.ts; do cat "$f"; done; done': 'ts',
      'for d in x; do for f in a.ts b.md; do cat "$f"; done; done': null,
      'for d in x; do for f in $(ls); do cat "${f:-n.md}"; done; done': null,
      'if true; then for f in a.ts b.ts; do cat "$f"; done; fi': 'ts',
      'if false; then ls; else for f in a.ts b.ts; do cat "$f"; done; fi': 'ts',
      '{ for f in a.ts b.ts; do cat "$f"; done; }': 'ts',
      'time for f in a.ts b.ts; do cat "$f"; done': 'ts',
      'f=a.md; for d in 1; do select f in b.ts c.ts; do cat "$f"; done; done': null,
      'f=a.md; if false; then true; elif read -r f; then cat "$f"; fi': null,
      'f=a.md; while IFS= read -r f; do cat "$f"; done < list.txt': null,
    }

    // Act
    const planned = languagesOfCommands(Object.keys(languages))

    // Assert
    expect(planned).toEqual(languages)
  })

  // Value: protects=the default of a name nothing in the command sets; fails_when=the default is taken for a name that the command sets to something unknown; no_claim=a variable of the environment, which wins over the default in the shell
  test('${NAME:-default} is the default only when the command does not set the name', () => {
    // Arrange
    const languages = {
      'cat "${F:-notes.md}"': 'md',
      'F="${F:-notes.md}"; cat "$F"': 'md',
      'F=$(pick); cat "${F:-notes.md}"': null,
      'read -r F; cat "${F:-notes.md}"': null,
      'for F in $(ls); do cat "${F:-notes.md}"; done': null,
      'cat "${F:-$OTHER.md}"': null,
      "cat '${F:-notes.md}'": null,
    }

    // Act
    const planned = languagesOfCommands(Object.keys(languages))

    // Assert
    expect(planned).toEqual(languages)
  })
})

describe('Languages named by a URL or a git object', () => {
  // Value: protects=curl's body is coloured by the URL's extension; fails_when=a query, a host (example.com) or a value of another flag is read as the extension; no_claim=what the server sends
  test('a file fetched with curl has the Language its URL names', () => {
    // Arrange
    const languages = {
      'curl -s https://example.com/conf.yaml': 'yaml',
      'curl -sL https://example.com/o/r/pull/1.diff': 'diff',
      'curl -sL https://example.com/o/r/pull/1.patch | head -40': 'diff',
      'curl -fsSL "https://example.com/a/script.py?raw=1#top"': 'py',
      'curl -s -H "Accept: text/plain" https://example.com/README.md': 'md',
      'curl -s https://example.com': null,
      'curl -s https://example.com/api/users.list': null,
      'curl -s https://example.com/a.md https://example.com/b.py': null,
      'curl -s -e https://example.com/from.md https://example.com/api': null,
    }

    // Act
    const planned = languagesOfCommands(Object.keys(languages))

    // Assert
    expect(planned).toEqual(languages)
  })

  // Value: protects=a curl that prints headers, or whose body goes to a file, names no Language; fails_when=the text it prints is coloured as the URL's Language; no_claim=options set in ~/.curlrc
  test('a curl that prints headers, or saves the file, names no Language', () => {
    // Arrange
    const languages = {
      'curl -sI https://example.com/a.yaml': null,
      'curl -si https://example.com/a.yaml': null,
      'curl -v https://example.com/a.yaml': null,
      'curl -sSLo a.yaml https://example.com/a.yaml': null,
      'curl -sO https://example.com/a.yaml': null,
      'curl -s --output a.yaml https://example.com/a.yaml': null,
      'curl -s https://example.com/a.yaml > a.yaml': null,
      'curl -s https://example.com/a.yaml > a.yaml; wc -l a.yaml': null,
    }

    // Act
    const planned = languagesOfCommands(Object.keys(languages))

    // Assert
    expect(planned).toEqual(languages)
  })

  // Value: protects=a web page at a URL that ends in .md (a repository's file view) is HTML; fails_when=its markup is coloured as Markdown; no_claim=a page that opens with something else than its doctype or <html>
  test('a web page fetched from a URL that ends in .md is HTML, and an API that answers JSON is still JSON', () => {
    // Arrange
    const webPage = '\n<!DOCTYPE html>\n<html lang="en">\n'
    const json = '{"users":[]}'

    // Act
    const page = languageOfCommand('curl -sL https://example.com/o/r/blob/main/README.md', webPage)
    const api = languageOfCommand('curl -s https://example.com/api/users.list', json)

    // Assert
    expect(page).toBe('html')
    expect(api).toBe('json')
  })

  // Value: protects=a file that git show prints whole has the file's Language, a commit stays a diff; fails_when=HEAD:README.md is read as a commit, or a commit search (:/fix) as a file; no_claim=a file whose name has a colon
  test('git show REV:path has the Language of the file, and git show of a commit is a diff', () => {
    // Arrange
    const languages = {
      'git show HEAD:README.md': 'md',
      'git -C repo show origin/main:src/app.ts | head -20': 'ts',
      'git show :2:src/app.ts': 'ts',
      'git show HEAD:Makefile': null,
      'git show HEAD': 'diff',
      'git show HEAD -- docs/a.md': 'diff',
      "git show HEAD -- . ':!tests'": 'diff',
      'git show HEAD:README.md -- docs': 'md',
      'git show ":/fix the parser.md"': 'diff',
      'git show "HEAD^{/fix: notes.md}"': 'diff',
    }

    // Act
    const planned = languagesOfCommands(Object.keys(languages))

    // Assert
    expect(planned).toEqual(languages)
  })

  // Value: protects=a command after `$(…);` on the same line is read as a command of its own; fails_when=the `;` is taken into the substitution, so `cat` is read as a word of the assignment; no_claim=a substitution inside double quotes
  test('a file printed right after a command substitution on the same line gives the block its Language', () => {
    // Arrange
    const languages = {
      'N=$(wc -l < a.md); cat notes.md': 'md',
      'N=`wc -l < a.md`; cat notes.md': 'md',
    }

    // Act
    const planned = languagesOfCommands(Object.keys(languages))

    // Assert
    expect(planned).toEqual(languages)
  })

  test('a file copied with cat into another file is not printed, so the next file gives the block its Language', () => {
    // Arrange
    const command = 'cat a.md > b.md; cat c.ts'

    // Act
    const language = languageOfCommand(command)

    // Assert
    expect(language).toBe('ts')
  })
})

describe('the prefixes a grep can print', () => {
  // Value: protects=a plan with no prefixes, as an older hooks module sent it, colours every kind of grep row; fails_when=the grammar for a grep with no prefix is picked, which leaves `12:text` plain; no_claim=what the worker draws
  test('a plan that names no prefixes gets the grep grammar that reads every kind of row', () => {
    // Arrange
    const olderPlan = { language: null, shapes: ['grep'] }

    // Act
    const scope = grammarScopeOf('text.output.grep', olderPlan)
    const scopeWithoutContext = grammarScopeOf('text.output.grep', { ...olderPlan, context: false })

    // Assert
    expect(scope).toBe('text.output.grep.path-line.path.line.context')
    expect(scopeWithoutContext).toBe('text.output.grep.path-line.path.line')
  })

  // Value: protects=a log line's time is no line number after a grep that prints no prefix; fails_when=`2026-12-16 12:30:45` takes the grep shape; no_claim=a grep that does print numbers, where a time that opens a line still reads as one
  test('a time in a log line is no grep row when the grep prints neither a path nor a line number', () => {
    // Arrange
    const commands = ['grep ERROR app.log', 'journalctl | grep ERROR', 'rg ERROR app.log', 'grep -h ERROR a.log b.log', 'journalctl | rg ERROR']
    const lines = ['2026-12-16 12:30:45 ERROR x', '12:30:45 ERROR x']

    for (const command of commands) {
      // Act
      const scopes = assignLines(lines, planOutput(command, lines.join('\n')))

      // Assert
      expect({ command, scopes }).toEqual({ command, scopes: [null, null] })
    }
  })

  // Value: protects=the forms planned for each way a grep is told, or left, to print a path or a number, as grep, rg 14, ag 2.2 and git printed them; fails_when=a form is missing, so its rows lose their colours; no_claim=numbers or paths turned on in a config file
  test('each grep is planned with the prefixes it prints', () => {
    // Arrange
    const prefixes = {
      'grep x a.log': [],
      'grep -n x a.log': ['line:'],
      'grep -Hn x a.log': ['path:line:'],
      'grep -n x a.log b.log': ['path:line:', 'line:'],
      'grep x a.log b.log': ['path:'],
      'grep -c x a.log b.log': ['path:'],
      'grep -n x *.log': ['path:line:', 'line:'],
      'grep -n x "$F"': ['path:line:', 'line:'],
      'grep -rn x src': ['path:line:', 'line:'],
      'grep -r x src': ['path:'],
      'rg x': ['path:'],
      'rg -n x src': ['path:line:', 'line:'],
      'rg -n x a.log': ['line:'],
      'rg --vimgrep x a.log': ['path:line:'],
      'cat a.log | rg -n x': ['line:'],
      'git grep x -- a.log': ['path:'],
      'git grep -n x': ['path:line:'],
      'ag x': ['path:line:'],
      'ag x a.log': ['line:'],
      'cat a.log | ag x': [],
      'grep -rn x src | grep -v y': ['path:line:', 'line:'],
    }

    for (const [command, planned] of Object.entries(prefixes)) {
      // Act
      const plan = planOutput(command, 'hello')

      // Assert
      expect({ command, planned: plan.prefixes }).toEqual({ command, planned })
    }
  })

  test('rows of each planned form keep the grep colours', () => {
    // Arrange
    const rows: Array<[string, string]> = [
      ['grep -n x a.log', '12:text'],
      ['grep -rn x .', 'Makefile:3:text'],
      ['grep -r x docs', 'docs/a.md:text'],
      ['rg x', 'a.md:text'],
      ['grep -n -A 1 x a.log', '13-text'],
      ['grep -rn -A 1 x .', 'Makefile-4-text'],
      ['grep -A 1 x a.log', '--'],
    ]

    for (const [command, row] of rows) {
      // Act
      const scopes = assignLines([row], planOutput(command, row))

      // Assert
      expect({ command, scopes }).toEqual({ command, scopes: ['text.output.grep'] })
    }
  })
})
