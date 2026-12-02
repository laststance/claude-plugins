# always-expand

A Claude Code mod that adds `/expand`: a toggle that keeps every collapsed row drawn in full, the way `ctrl+o` shows it. No more `… +27 lines (ctrl+o to expand)` or `Thought for 3s (ctrl+o to expand)`.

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

Requires Claude Code 2.1.287 or later (tested with 2.1.334). Folding the rows when the mod is turned off needs 2.1.333.

## Usage

- `/expand` turns always-expanded rows on; `/expand` again folds them back.
- It runs at once, even while Claude is in the middle of a turn, and rows already on screen are redrawn.
- `ctrl+o` keeps working as before.

## How it works

`/expand` flips Claude Code's own **Verbose output** setting (the `verbose` row of `/config`), which draws tool output and thinking in full. Because the setting is Claude Code's, the choice lasts across sessions until you run `/expand` again or turn the mod off, and changing it in `/config` does the same thing. Verbose output can show a little more detail than tool output and thinking alone.

When an organization's managed settings fix Verbose output, `/expand` says it could not change it, with the reason.

## Turning it off

Turn the mod off in `/plugin` (or turn it off or uninstall it elsewhere and run `/reload-plugins`), and the rows `/expand` unfolded fold again. Verbose output is saved as off, and every session that has the mod loaded folds its own rows as it lets the mod go. Verbose output you turned on yourself in `/config` stays on, also after `/expand` folded it and turned it on again.

- This needs Claude Code 2.1.333 or later. Earlier versions do not tell a mod that it is being turned off, and no version does when an organization's policy or a crash takes the mod away.
- When Verbose output cannot be turned off (an organization's setting, or another mod keeps it on), a line in the transcript says so and why.
- A session also lets the mod go when the mod is turned off for one project only, or when `/cd` takes it to such a project. If you use the mod in some projects only, run `/expand` again where you want rows unfolded.
- A mod turned off while no session has it loaded cannot undo anything, and neither can one turned off from a shell if you quit its sessions instead of running `/reload-plugins` in them. Run `/expand` first, or turn **Verbose output** off in `/config` afterwards. What you choose in `/config` while the mod is off is not seen: what `/expand` left to undo counts again when the mod is turned on.
- Rows that version 0.1.0 unfolded are not undone, by 0.1.0 or a later version. While Verbose output is on, Claude Code shows thinking and every tool call in full by itself, so other mods that show them seem to be still on too. Run `/expand`, or turn **Verbose output** off in `/config`, once in each open session.

## Development

```sh
claude --plugin-dir ./plugins/always-expand
claude plugin validate ./plugins/always-expand
claude plugin test ./plugins/always-expand
```

## License

[MIT](../../LICENSE)
