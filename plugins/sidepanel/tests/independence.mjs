/**
 * Checks that Changes and Side chat have nothing to do with each other: neither imports the other, and each passes its own
 * tests with the other one's code taken out. It is a script and not a test, because a test of the kit reads no files.
 *
 * Run it from anywhere: `node plugins/sidepanel/tests/independence.mjs`. Exit code 1 and a line for each thing that is wrong.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** The folder of each tool, and how the names of its test files begin. */
const TOOLS = { changes: ['changes', 'git'], 'side-chat': ['side-chat'] }
const IMPORT = /import (?:type )?\{([^}]*)\} from '([^']+)'/g

const sourcesIn = folder => readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(name => /\.tsx?$/.test(name)).map(name => join(folder, name))
const problems = []

// 1. Imports
for (const tool of Object.keys(TOOLS)) {
  const other = Object.keys(TOOLS).find(name => name !== tool)
  for (const file of sourcesIn(join(plugin, 'hooks', tool))) {
    for (const [, , from] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const target = resolve(dirname(file), from)
      if (target.startsWith(join(plugin, 'hooks', other) + '/')) problems.push(`${relative(plugin, file)} imports ${from}`)
    }
  }
}

// 2. Each one alone
for (const removed of Object.keys(TOOLS)) {
  const copy = mkdtempSync(join(tmpdir(), 'sidepanel-alone-'))
  try {
    cpSync(plugin, copy, { recursive: true })
    rmSync(join(copy, 'hooks', removed), { recursive: true })
    for (const name of readdirSync(join(copy, 'tests'))) {
      if (TOOLS[removed].some(prefix => name.startsWith(prefix))) rmSync(join(copy, 'tests', name), { recursive: true })
    }
    // What the frame imports from the tool becomes functions that do nothing
    const wanted = new Map()
    for (const file of sourcesIn(join(copy, 'hooks'))) {
      for (const [, names, from] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
        const target = resolve(dirname(file), from)
        if (!target.startsWith(join(copy, 'hooks', removed) + '/')) continue
        wanted.set(target, new Set([...(wanted.get(target) ?? []), ...names.split(',').map(name => name.trim().replace(/^type /, ''))]))
      }
    }
    for (const [target, names] of wanted) {
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(`${target}.ts`, [...names].filter(Boolean).map(name => `export async function ${name}(first?: any, second?: any, third?: any, fourth?: any): Promise<any> {}\n`).join(''))
    }
    for (const command of [['plugin', 'validate', copy], ['plugin', 'test', copy]]) {
      try {
        execFileSync('claude', command, { encoding: 'utf8', stdio: 'pipe' })
      } catch (error) {
        problems.push(`without ${removed}, claude ${command[1]} fails:\n${String(error.stdout).split('\n').filter(line => /fail\)|✘|❯ modules|Error/.test(line)).slice(0, 6).map(line => line.slice(0, 300)).join('\n')}`)
      }
    }
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
}

console.log(problems.length === 0 ? 'Changes and Side chat each work without the other.' : problems.join('\n'))
process.exitCode = problems.length === 0 ? 0 : 1
