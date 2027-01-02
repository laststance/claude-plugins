import { cellsOf } from '../../utils/cellsOf'
import { cutToCells } from '../../utils/cutToCells'

/** The fewest cells a cut name of a base or of a changed file keeps, its `…` included. */
const SHORTEST_NAME = 6

/** The cells that stay free between both ends of the row while anything in it is longer than it has to be. */
const FREE_CELLS = 8

/** What the scope row has to say. */
export type ScopeInput = {
  /** The entry, such as `Branch`. */
  label: string
  /** `+499 -226`; `null` before the first reading. */
  counts: { added: number; removed: number } | null
  /**
   * The branch that is checked out, and what it is compared with. For a commit no branch, and the commit in the place of the
   * base. `null` for the entries that have neither.
   */
  branches: { branch: string | null; base: string } | null
  /** What `▥` has beside it: the number of files, or what just changed. `name` is the part that can be cut. */
  files: { before: string; name: string; after: string }
  /** Whether `⟳ ◧ ≡ ▥` have a row of their own, as in a wide panel, where the parts stand farther apart too. */
  isWide: boolean
}

/** The parts of the scope row that fit. */
export type ScopeLayout = {
  /** The branch before `→`; `null` when it went. */
  branch: string | null
  /** The base, or the commit in its place; `null` when it went. */
  base: string | null
  pullRequest: 'Open PR' | 'PR' | null
  /** What stands beside `▥`. */
  files: string
  isStyleShown: boolean
  isCollapseShown: boolean
  /** The cells between both ends of the row. */
  free: number
  /** Where the name of the base or commit begins, for its menu. */
  baseLeft: number
}

/** Which parts are there; `icons` counts `◧` and `≡`. */
type Step = { isBranchShown: boolean; pullRequest: ScopeLayout['pullRequest']; isBaseShown: boolean; isBaseWhole: boolean; icons: 0 | 1 | 2 }

/** What goes, one thing after the other. */
const STEPS: readonly Step[] = [
  { isBranchShown: true, pullRequest: 'Open PR', isBaseShown: true, isBaseWhole: true, icons: 2 },
  { isBranchShown: false, pullRequest: 'Open PR', isBaseShown: true, isBaseWhole: true, icons: 2 },
  { isBranchShown: false, pullRequest: 'PR', isBaseShown: true, isBaseWhole: false, icons: 2 },
  { isBranchShown: false, pullRequest: 'PR', isBaseShown: true, isBaseWhole: false, icons: 1 },
  { isBranchShown: false, pullRequest: 'PR', isBaseShown: true, isBaseWhole: false, icons: 0 },
  { isBranchShown: false, pullRequest: 'PR', isBaseShown: false, isBaseWhole: false, icons: 0 },
]

/** What always stays. */
const LEAST: Step = { isBranchShown: false, pullRequest: null, isBaseShown: false, isBaseWhole: false, icons: 0 }

/**
 * Fits the scope row into the panel. In this order things go: the branch, `Open PR` becomes `PR`, the base is cut, then `◧`
 * and `≡`. The entry, the counts, `⟳` and `▥` stay.
 *
 * @param columns - The cells there are.
 * @param input - What the row has to say.
 * @returns What of it is drawn.
 * @example
 * layoutScope(58, { label: 'Branch', counts: { added: 499, removed: 226 }, branches: { branch: 'main', base: 'origin/main' }, files: { before: '13', name: '', after: '' }, isWide: false })
 * // => { branch: null, base: 'origin/main', pullRequest: 'PR', files: '13', isStyleShown: true, isCollapseShown: true, free: 10, baseLeft: 18 }
 */
export function layoutScope(columns: number, input: ScopeInput): ScopeLayout {
  return fitStep(columns, input, STEPS.find(step => fitStep(columns, input, step).free >= (step.isBaseWhole ? FREE_CELLS : 0)) ?? LEAST)
}

/** Lays the row out with the parts of one step; `free` is below 0 when they do not fit. */
function fitStep(columns: number, { label, counts, branches, files, isWide }: ScopeInput, step: Step): ScopeLayout {
  const branch = step.isBranchShown && branches !== null ? branches.branch : null
  const base = step.isBaseShown && branches !== null ? branches.base : null
  // `Branch⌄` and `origin/main⌄` with a blank before the second; a wide panel has a blank before `⌄` and three between them
  const scopeCells = cellsOf(label) + (isWide ? 2 : 1) + (counts === null ? 0 : 1 + `+${counts.added} -${counts.removed}`.length)
  const baseFrame = base === null ? 0 : isWide ? 5 : 2
  const branchCells = branch === null ? 0 : cellsOf(branch) + 3
  const iconCells = isWide ? 0 : 5 + cellsOf(files.before) + cellsOf(files.after) + step.icons * 2
  const buttonCells = step.pullRequest === null ? 0 : step.pullRequest.length + 5
  const room = columns - scopeCells - baseFrame - branchCells - iconCells - buttonCells
  const nameCells = cellsOf(files.name)
  // The base gives way to the name of a file that just changed, since that one stands there for five seconds only
  const baseCells = base === null ? 0 : step.isBaseWhole ? cellsOf(base) : Math.min(cellsOf(base), Math.max(SHORTEST_NAME, room - nameCells))
  const fileCells = step.isBaseWhole ? nameCells : Math.min(nameCells, Math.max(SHORTEST_NAME, room - baseCells))
  return {
    branch,
    base: base === null ? null : cutToCells(base, baseCells),
    pullRequest: step.pullRequest,
    files: `${files.before}${cutToCells(files.name, fileCells, 'middle')}${files.after}`,
    isStyleShown: step.icons === 2,
    isCollapseShown: step.icons >= 1,
    free: room - baseCells - fileCells,
    baseLeft: scopeCells + (isWide ? 3 : 1) + branchCells,
  }
}
