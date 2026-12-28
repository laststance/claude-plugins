/** The built-in `/config` row ("Verbose output") that draws every row in full, as ctrl+o does. */
export const VERBOSE_CONFIG_KEY = 'verbose'

/** The slash command that toggles it, without the slash. */
export const EXPAND_COMMAND = 'expand'

/**
 * The `$.store` key for what the mod knows about the saved Verbose output, shared by every session:
 * - `true` while it is saved as on because of `/expand`, what turning the mod off has to undo
 * - the time of the write once it is saved as off, by the mod or by the person in `/config`
 * - the time of the write once the person's own Verbose output is saved as on
 */
export const EXPANDED_BY_MOD_KEY = 'expandedByMod'

/**
 * How long a write the store knows of (a fold by the mod, or a choice the person made in `/config`) counts over a session's
 * own copy of the settings, which shows another session's write 1 to 1.5 s late; past it, what the person chose since counts.
 */
export const SAVE_TRUST_MS = 5_000

/**
 * How many times in all `/expand` reads the store and decides, before it says so and gives up: it reads again only when
 * another session wrote between its read and its record, so at most twice.
 */
export const RECORD_ATTEMPTS = 3

/**
 * How long a fold (`/expand` turning rows off, or turning the mod off) waits for the settings to show it, which they show
 * about 60 ms after `$.config.set` answers (measured on 2.1.335) and never when the file cannot be written. Short enough for
 * the 1.5 s the whole of a `session.end` has.
 */
export const FOLD_CONFIRM_MS = 500

/** How often a fold reads the settings while it waits for them to show it. */
export const FOLD_CONFIRM_POLL_MS = 50

/**
 * What `/expand` answers when it folded this session's rows but the saved Verbose output did not read back as off, which
 * is what an unwritable `settings.json` looks like from the mod.
 */
export const FOLD_NOT_SAVED_TEXT =
  'Always expand: off in this session only. Claude Code did not save it: the saved Verbose output still reads on, so new sessions draw rows in full. Turn Verbose output off in /config.'

/**
 * How many characters of an engine message a transcript line quotes: enough for a store path and a parse error, short
 * enough that a store file quoted in its own parse error does not fill the screen.
 */
export const MAX_LOGGED_REASON_CHARS = 300
