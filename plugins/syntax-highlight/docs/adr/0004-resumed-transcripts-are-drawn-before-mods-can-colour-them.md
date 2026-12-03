# A resumed transcript is drawn before the mod can colour it

A resumed session draws its old rows at once. An expanded block taller than the main screen that is drawn before its colours are ready cannot be coloured later: the screen cannot rewrite rows that scrolled off, so a coloured redraw would double them, and the `ToolResult` hook keeps such a block as Claude Code drew it (`isTooTallToRedraw`; [#29](https://github.com/laststance/claude-plugins/issues/29)). 0.1.4 looked for a way to have the colours ready before that first draw. On Claude Code 2.1.335, measured with `--plugin-dir` mods that logged to the debug log, and with the raw terminal stream of a session run in a PTY, there is none:

- **The conversation can be read at `session.start`.** `$.session.messages({ last })` returns the resumed rows, and a Bash tool use in them carries its `tool_use_id`, `input.command` and the stored `result` record (`stdout`, `stderr`, ...).
- **The first draw does not wait for it.** The first `ToolGroup` render hook was asked in the same millisecond `session.start` began. A `ToolResult` hook that answered 4 ms after it was asked still came after the engine's own drawing: the raw stream holds Claude Code's 60 rows, then the hook's. A render hook that sleeps 8 s does not keep its row off the screen either.
- **`/resume` runs `session.load` ahead of the swap, but the rows cannot be read there.** `e` holds the session `id` only, and `$.session.messages({ id })` is refused: "it passes as `$.fs.read`, and its hooks module does not call it (host rule)". After `next(e)` the rows are readable, but the first `ToolUse` and `ToolResult` render hooks run 8 to 11 ms later, without waiting for the rest of the `session.load` hook (tried with a 2 s wait).

So the mod reads the conversation at `session.start` and starts colouring the commands and Output blocks of its newest twelve Bash calls, without waiting for them. Blocks that fit the screen are coloured at once when drawn, and every command is known before its row is drawn. A tall expanded block of a resumed call stays as Claude Code drew it even when its colours are ready by the time it is asked for: that drawing came first, so the colours would double its scrolled-off rows (every Bash call read from the conversation is noted, `resumedCalls`). Only the first drawing measured on the main screen decides, per block and per grouped row (`resumedDecided`), in whichever fold state it is: a block that fitted and was coloured is not taken back when the terminal shrinks later, and one first drawn folded had no tall expanded drawing of Claude Code's above it, so expanding it later colours it, as 0.1.3 did.

## Considered Options

- **Wait for the colours in `session.start`** (up to 1.5 s). The first draw does not wait for it, and the wait holds up the other plugins' `session.start` and the first turn.
- **Hook `session.load` and read the target by `id`.** Refused, as above. Passing the host rule means a `$.fs.read` call the mod has no use for, which would let a mod that only colours output read any file: a larger capability to unlock a smaller one.
- **Wait for the colours inside the `ToolResult` hook.** The drawing does not wait for a hook.
- **Draw a tall block plain in the mod's own tree, and colour it later.** Any redraw of a block taller than the screen doubles its rows, whatever they hold.
- **Start the colours at `session.start`, not awaited** (chosen).

## Consequences

- **What is still missing in the Mod API** for [#29](https://github.com/laststance/claude-plugins/issues/29): a hook point that is awaited before a resumed conversation's first draw and from which its rows can be read. Any one of: Claude Code loads mods and finishes `session.start` before it draws the resumed transcript; the first answer of a render hook is awaited for rows already in the transcript; `session.load` carries the target's rows on `e`, or lets `$.session.messages({ id })` through for a mod that calls `$.session.messages`.
- A session with nobody at the prompt (`-p`, the SDK) reads nothing.
- A grouped row (verbose mode) of a resumed call takes the same rule: its plain-styling guard for a row too tall for the screen applies at its first drawing, whether its colours are ready or pending.
- A conversation that cannot be read leaves every row to be coloured as it is drawn, as in 0.1.3.
- The newest twelve calls are a bound on the work done at start, not a claim about which rows are visible: colouring older rows goes on as they are drawn.
