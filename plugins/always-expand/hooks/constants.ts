/** The built-in `/config` row ("Verbose output") that draws every row in full, as ctrl+o does. */
export const VERBOSE_CONFIG_KEY = 'verbose'

/** The slash command that toggles it, without the slash. */
export const EXPAND_COMMAND = 'expand'

/**
 * The `$.store` key for what the mod did to Verbose output: `true` while it is saved as on because of `/expand`, what
 * turning the mod off has to undo, and the time of the fold once the mod has saved it as off.
 */
export const EXPANDED_BY_MOD_KEY = 'expandedByMod'

/**
 * How long a fold the mod saved counts over a session's own copy of the settings, which shows another session's write
 * 1 to 1.5 s late; past it, what the person chose in `/config` since counts.
 */
export const FOLD_TRUST_MS = 5_000
