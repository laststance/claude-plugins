# always-expand

A Claude Code mod that adds `/expand`: a toggle that keeps every collapsed row drawn in full, the way `ctrl+o` shows it. No more `… +27 lines (ctrl+o to expand)` or `Thought for 3s (ctrl+o to expand)`.

![Typing /expand unfolds the output of a Bash call from one line to all twelve; typing it again folds it back](docs/always-expand.gif)

```text
⏺ Bash(seq 1 30)            ⏺ Bash(seq 1 30)
  ⎿  1                        ⎿  1
     2           /expand         2
     3          ───────▶         3
     … +27 lines                 …
                                 30
```

## Install

At the prompt of a Claude Code terminal session:

```text
/plugin install always-expand --marketplace laststance/claude-plugins
```

From a shell:

```sh
claude plugin install always-expand --marketplace laststance/claude-plugins
```

Requires Claude Code 2.1.333 or later (tested with 2.1.333, 2.1.334, 2.1.335, 2.1.348 and 2.1.358). Earlier versions neither tell a mod that it is being turned off nor let it save a record only while no other session has saved one since.

## Usage

- Installing the mod turns always-expanded rows on in the first session you type in. A line in the transcript says so.
- `/expand` folds them back; `/expand` again turns them on.
- It runs at once, even while Claude is in the middle of a turn, and rows already on screen are redrawn.
- A line in the transcript says what it did. Claude reads neither the command nor that line. `claude -p "/expand"` has no transcript to draw, so it switches the rows and prints nothing.
- `ctrl+o` keeps working as before.

## How it works

`/expand` flips Claude Code's own **Verbose output** setting (the `verbose` row of `/config`), which draws tool output and thinking in full. Because the setting is Claude Code's, the choice lasts across sessions until you run `/expand` again or turn the mod off, and changing it in `/config` does the same thing. Verbose output can show a little more detail than tool output and thinking alone.

The first session you type in after installing the mod turns Verbose output on the way `/expand` does, so turning the mod off folds the rows again. It does so only while the mod has saved nothing yet: once you run `/expand` or change Verbose output in `/config`, your choice counts. It leaves Verbose output alone when it is on already, and in `claude -p` runs and the SDK. If Claude Code refuses the change (an organization's setting, for one), the transcript line says why. If it cannot read Verbose output or use the mod's store, it changes nothing. Either way, the next session tries again.

When an organization's managed settings fix Verbose output, `/expand` says it could not change it, with the reason. When Claude Code does not save the change to `settings.json` (the file cannot be written), `/expand` says that rows are folded in this session only. If `/expand` had turned Verbose output on, turning the mod off tries again; Verbose output you turned on yourself stays yours to turn off in `/config`.

## Turning it off

Turn the mod off in `/plugin` (or turn it off or uninstall it elsewhere and run `/reload-plugins`), and the rows `/expand` unfolded fold again. Verbose output is saved as off, and every session that has the mod loaded folds its own rows as it lets the mod go. Verbose output you turned on yourself in `/config` stays on, also after `/expand` folded it and turned it on again.

- Claude Code does not tell a mod that it is being turned off when an organization's policy or a crash takes the mod away.
- When Verbose output cannot be turned off (an organization's setting, another mod keeps it on, or Claude Code does not save the change), a line in the transcript says so and why, and turning the mod off the next time tries again.
- When the mod cannot read what `/expand` saved (the store file is malformed), it leaves Verbose output as it is. While it is saved as on, a line in the transcript names the reason and says to turn **Verbose output** off in `/config`; while it is saved as off, nothing is said.
- A session also lets the mod go when the mod is turned off for one project only, or when `/cd` takes it to such a project. If you use the mod in some projects only, run `/expand` again where you want rows unfolded.
- A mod turned off while no session has it loaded cannot undo anything, and neither can one turned off from a shell if you quit its sessions instead of running `/reload-plugins` in them. Run `/expand` first, or turn **Verbose output** off in `/config` afterwards.
- The mod sees what you choose in `/config` in every session that has it loaded, and every session sees it at once. It does not see a choice made where it is not running: while the mod is off, in a session without it, in a project where it is off, in an older Claude Code, or by editing `settings.json` by hand. If `/expand` had turned Verbose output on, turning the mod off folds it whatever you chose there since; what `/expand` left to undo counts again when the mod is turned on.
- Rows that version 0.1.0 unfolded are not undone, by 0.1.0 or a later version. While Verbose output is on, Claude Code shows thinking and every tool call in full by itself, so other mods that show them seem to be still on too. Run `/expand`, or turn **Verbose output** off in `/config`, once in each open session.

## Limits of Claude Code

- `$.config.set` and `settings.json` have no conditional write. The mod saves its own record only while no other session has saved one since it read it, but it cannot hold the setting itself to what it read: a session letting the mod go can still overwrite a choice you made in `/config` in another session in the same few milliseconds.
- `claude plugin test` cannot tell a hook that hands the event on from one that throws and is handed on by its `.catch`, so the suite does not cover those handlers. The `session.start` handler was checked by hand on Claude Code 2.1.335: with a malformed store file the hook fails, its `.catch` answers, and the session starts. Turning the mod off with a malformed store file does not reach the `session.end` handler: the mod catches the failed read and says so (also checked by hand on 2.1.335).

- `/expand` turning rows on does not check that Claude Code saved the change. With a `settings.json` that cannot be written, rows are unfolded in this session only, and Claude Code itself shows "a settings change wasn't saved".

## Development

```sh
claude --plugin-dir ./plugins/always-expand
claude plugin validate ./plugins/always-expand
claude plugin test ./plugins/always-expand
```

## License

[MIT](../../LICENSE)
