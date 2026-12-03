/** What this mod does with a field of a Bash result record (see bash-result-fields.mjs). */
export type BashFieldRole = 'colours' | 'siblingRow' | 'drawnWhole' | 'noRow' | 'notRead'

/** The fields of a Bash result record, by the role they have for this mod. */
export const BASH_RESULT_FIELDS: Readonly<Record<BashFieldRole, readonly string[]>>

/** The role of a field, or undefined for a field the table does not know. */
export function roleOf(field: string): BashFieldRole | undefined
