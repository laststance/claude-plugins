# A Command row is drawn in Claude Code's layout, and waits for its colours

Up to 0.1.4 the `ToolUse` hook answered `next(e)` while a command's colours were being made, so Claude Code painted its own plain row, and about 0.1 s later the mod's coloured row replaced it. The two rows had different shapes: Claude Code starts later lines and wrapped rows at column 6, and `drawCommand` started later lines at column 7 and wrapped rows at column 0. On the terminal's main screen a row that has scrolled off cannot be repainted, and a `ToolUse` event carries no `onScreen` there. So a command taller than the room left on the screen kept its plain top, the coloured rows below it did not line up with it, and one row showed twice ([#57](https://github.com/laststance/claude-plugins/issues/57)). With Verbose output on, every long command is drawn in full, and this happened to most of them.

From 0.1.5 the hook waits for the colours, at most 1.5 s (`ROW_WAIT_MS`), before it answers, and `drawCommand` draws Claude Code's layout: `⏺ `, `Bash`, then a column that holds the command's lines, the first opening with the bracket.

## What was measured

On Claude Code 2.1.350, with a probe mod and tmux:

- While a `ToolUse` hook has not answered, Claude Code paints nothing of the row's new state. With a hook that waited 150, 400, 900, 1500 and 2500 ms before it answered, a 32-row command in a 24-row window had no plain row. The call itself is not held: its command runs meanwhile.
- The hook is first asked while the call's input still streams, with no command, and again when the command is whole. Only the second ask waits.
- The new tree puts the same text in the same cells as Claude Code's own row: the 31 rows of `tests/fixtures/long-command.txt` at 117 columns were identical with the mod on and off (`tmux capture-pane -p -S -300`), and all 31 had colour in a 24-row window.
- With a worker slowed to 2.5 s, the same command stayed as Claude Code drew it, and a one-line command was drawn plain and then in colour.
- A resumed session at 117×40 whose 31-row command began 20 rows above the screen kept those 20 rows plain and coloured the 11 on screen, with no row out of place.

## Considered Options

- **Keep a row that Claude Code drew first as it is when it is too tall**, as an Output block is kept (`isTooTallToRedraw`). The row's height is known, but not the room under it, and every long command would stay plain.
- **Draw the row plain in the mod's own layout first**, then in colour, as a grouped row does. The rows that scrolled off would stay plain above coloured ones.
- **Wait in the hook, and draw Claude Code's layout** (chosen). The first drawing of the whole command is the coloured one. The layout matters when the wait runs out or the session was resumed: a later coloured drawing then changes colours only, never where the text sits.

## Consequences

- A command's text appears once its colours are made, about 0.1 s after Claude Code has it. A worker that fails or takes longer than `ROW_WAIT_MS` hands the row to Claude Code. While three payloads in a row have failed (`LASTING_FAILURES`), no row waits.
- A row Claude Code did draw first because the wait ran out is drawn in colour later only when it fits the main screen; a taller one stays Claude Code's, as a tall Output block does ([0004](0004-resumed-transcripts-are-drawn-before-mods-can-colour-them.md)). The count knows the row's own height, not what is drawn under it.
- A resumed call's row is never waited for: Claude Code painted it before the mod was loaded. It is coloured only when the whole row fits the main screen, as in the point above. Of one that fits, the part that has already scrolled off stays plain.
- A grouped row waits for its command too, so a long grouped command is coloured and no longer kept plain.
- The dot is dim until the call has a result. A row whose top scrolls off while the call runs keeps a dim dot, as Claude Code's own row does, and not a green one.
- Lines after the first start at column 6, one column left of where they were. The layout is Claude Code's as read from 2.1.350: a release that changes it makes the two drawings differ again, and the live check in the README shows it.
