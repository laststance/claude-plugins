/** What Claude Code calls each permission mode under the prompt; `$.state` has the spelling of the settings. */
const MODE_NAMES: Record<string, string> = {
  default: 'manual mode',
  acceptEdits: 'accept edits',
  plan: 'plan mode',
  auto: 'auto mode',
  bypassPermissions: 'bypass permissions',
  dontAsk: "don't ask",
}

/**
 * Names a permission mode as the main prompt does.
 *
 * @param mode - The mode in the spelling of the settings.
 * @returns Claude Code's words for it, or the mode itself when it is a new one.
 * @example
 * modeName('bypassPermissions') // => 'bypass permissions'
 */
export const modeName = (mode: string) => MODE_NAMES[mode] ?? mode

/**
 * Names a model as Claude Code does.
 *
 * @param id - The model's id as the request names it.
 * @returns Family and version, or the id itself when it is spelled another way.
 * @example
 * modelName('claude-opus-5-6') // => 'Opus 5.6'
 * modelName('claude-sonnet-4-5-20250929[1m]') // => 'Sonnet 4.5'
 */
export function modelName(id: string): string {
  const [, family, major, minor] = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(id) ?? []
  if (family === undefined || major === undefined) return id
  return `${family[0]?.toUpperCase()}${family.slice(1)} ${[major, minor].filter(part => part !== undefined).join('.')}`
}
