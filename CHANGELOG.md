# Changelog

What each plugin version changed for the person using it, newest first.
Each line gives the version, the date it reached `main`, and the change.
Add a line here in the same pull request that bumps a version in `plugin.json`.

## always-expand

- **0.1.5** (2026-12-28): Claude no longer sees `/expand` or its answer, which is now a line in the transcript (#86)
- **0.1.4** (2026-12-16): always-expand 0.1.4: installing the mod turns always-expanded rows on in the first interactive session (#56)
- **0.1.3** (2026-12-03): always-expand 0.1.3: /expand and turning the mod off say when Verbose output could not be folded (#42)
- **0.1.2** (2026-12-03): always-expand 0.1.2: sessions acting at the same moment keep each other's record (#35)
- **0.1.1** (2026-12-03): Turning off always-expand now folds the rows it unfolded (#22)
- **0.1.0** (2026-11-22): feat: add always-expand mod (/expand toggles always-expanded rows)

## blackout

- **0.2.0** (2026-11-22): feat: add blackout and thinking-log mods

## desktop-notification

- **0.1.0** (2026-11-22): feat: add serena-activate mod and desktop-notification hook plugin

## disallow-todos-md

- **0.1.0** (2026-12-03): Add the disallow-todos-md mod (#39)

## lsp-serena

- **0.1.0** (2026-12-26): Add the lsp-serena plugin: Serena with its language server tools only, no memory tools (#75)

## move-project

- **0.1.1** (2026-12-10): move-project 0.1.1: fish shell integration (#54)
- **0.1.0** (2026-11-28): feat: move a Claude Code conversation to another project (#3)

## open-in-editor

- **0.1.1** (2026-12-28): Claude no longer sees `/zed` and the other editor commands: they leave no row in the conversation, and a toast says what opened (#84)
- **0.1.0** (2026-11-22): feat: add open-in-editor mod and laststance plugin marketplace

## open-repo

- **0.1.0** (2026-12-28): Add the open-repo mod: `/repo` opens the session's GitHub repository in your default browser and leaves nothing in the conversation (#83)

## purge-useless-tests

- **0.1.4** (2026-12-05): purge-useless-tests 0.1.4: default model perplexity/pplx-decider-v1.3 (#11)
- **0.1.3** (2026-12-04): purge-useless-tests 0.1.3: the guard fails closed, the on command is given for one key, queued prompts measured (#43, #44, #45)
- **0.1.2** (2026-12-04): Add a Codex CLI version of purge-useless-tests (#37)
- **0.1.1** (2026-12-03): purge-useless-tests 0.1.1: fixes from the final review of the first version (#36)
- **0.1.0** (2026-12-03): feat(purge-useless-tests): ask Claude to delete low-value test files it created (#13)

## secret-guard

- **0.2.0** (2026-12-04): secret-guard 0.2.0: keep each masked value in a private file so that a command can use it (#46)
- **0.1.2** (2026-12-03): secret-guard: follow the shape changes of the desktop-walkthrough copy (#27)
- **0.1.1** (2026-11-22): fix(secret-guard): read code that assigns to a secret-named variable as it is
- **0.1.0** (2026-11-22): feat: add secret-guard mod

## serena-activate

- **0.2.0** (2026-12-26): Briefs Claude on a Serena server that a plugin bundles too, such as lsp-serena, and reads the manual from the running server, so the `serena` CLI no longer has to be on the `PATH` (#75)
- **0.1.1** (2026-11-22): fix(serena-activate): confirm with a one-time toast instead of a ⚠-pinned status line
- **0.1.0** (2026-11-22): feat: add serena-activate mod and desktop-notification hook plugin

## show-system-prompt

- **0.1.1** (2026-12-28): Claude no longer sees `/show-system-prompt` when a pane shows the prompt, and the pane also says why the prompt cannot be shown (#86)
- **0.1.0** (2026-12-24): Add the show-system-prompt mod (#65)

## sidepanel

- **0.1.3** (2027-01-02): Branch and Unstaged no longer write or lock the Git index while they read, so a `git commit` of that moment does not fail. When a side chat's answer fails while a subagent or a workflow still works, its report goes to the side chat and no longer to the main chat. `■` also stops the subagents, and `×` closes a failed chat whose subagent still works, which 0.1.2 refused (#115)
- **0.1.2** (2027-01-02): The Branch menu of Changes has two more entries: **Commit** shows the diff of one commit, and **Last turn** shows what Claude's newest turn changed, with whatever tool. Changes reads nothing while another plugin's pane covers the panel, the error of a failed refresh stays under an open menu, and a side chat keeps its answers over a compaction, stops a question that arrives late, and stays open when Claude Code refuses to stop it (#113)
- **0.1.1** (2027-01-01): A side chat can no longer change your files, in any permission mode. Skills still work and can save an HTML page outside your projects, and a command that could write can do so in temporary folders only (#99)
- **0.1.0** (2027-01-01): Add the sidepanel mod: the Git diff and side chats in a panel beside the chat, run by mouse (#98)

## swarm-agy

- **0.1.2** (2026-12-28): Claude no longer sees `/swarm-agy status` and what the command answers. It still sees `/swarm-agy stop` when that ended a worker or dropped a report (#86)
- **0.1.1** (2026-12-24): The worker rows also show under a status line of your own that has colours (#72)
- **0.1.0** (2026-12-24): Add the swarm-agy mod (#70)

## syntax-highlight

- **0.2.0** (2027-01-02): Claude no longer gets the `show_code` tool, so the mod adds nothing to what is sent to the model (it took about 267 tokens of every request). The `codeStrength` option went with it, and a `show_code` call in an old conversation is drawn as any other MCP call (#104)
- **0.1.6** (2026-12-28): A time in a log line is no longer read as a grep hit, and a number in a file name (`adr-0003-rows.md:5:`) no longer as its line; files printed in a loop or a condition, fetched with `curl` or read with `git show REV:path` are coloured; the output of `git status -sb` is no longer read as Markdown (#81)
- **0.1.5** (2026-12-28): A command taller than the screen is coloured from its first row and laid out as Claude Code lays it out; Markdown read through a shell variable, fetched with `curl` or returned by an MCP tool is coloured; a date is no longer read as a grep row (#77)
- **0.1.4** (2026-12-03): syntax-highlight 0.1.4: worker failure notice and retry, Claude Code upgrade check, resumed-session colouring (#38)
- **0.1.3** (2026-11-28): Show and colour the output of grouped Bash calls in syntax-highlight 0.1.3 (#6) (#7)
- **0.1.2** (2026-11-28): Colour grep, wc and piped output correctly in mixed Bash blocks (syntax-highlight 0.1.2) (#5)
- **0.1.1** (2026-11-28): feat: colour the whole output of Bash commands, from the first line to the last (#4)
- **0.1.0** (2026-11-22): feat: add syntax-highlight mod (colours Bash commands and what they print) (#2)

## task-list

- **0.1.2** (2027-01-01): A blank row parts the task list from the row above it; a low terminal leaves it out before it leaves out a step (#100)
- **0.1.1** (2027-01-01): The task list starts two columns in, under the text of the rows above it, instead of at the left edge (#95)
- **0.1.0** (2027-01-01): Add the task-list mod: Claude's task list stands above the prompt while it works (#94)

## thinking-log

- **0.1.0** (2026-11-22): feat: add blackout and thinking-log mods

## tool-description-graph

- **0.5.2** (2027-01-02): Claude Code no longer sends the skill's description to the model, about 264 tokens in every session. Type `/tool-description-graph` to run it; asking in your own words does not start it any more
- **0.5.1** (2027-01-02): A section longer than the window starts with a link to each of its items, and the name and tokens of the item you read stand in the row at the top; a capture stopped while agent-proxy starts leaves no process behind on Linux (#110)
- **0.5.0** (2027-01-02): A click on any section of the graph shows every item in it with its name, tokens and original text. The cards below Whole request are gone, text behind the last MCP server no longer counts toward that server, and a text cut inside an emoji no longer stops the script (#107)
- **0.4.0** (2027-01-01): The graph shows where every token of the request goes and gives every size in tokens, and a plugin that registers its own tools no longer shows as 0 (#92)
- **0.3.1** (2026-12-28): Two runs in the same second each keep their own files, and the raw log of a run that was killed is deleted by the next run (#79)
- **0.3.0** (2026-12-25): tool-description-graph 0.3.0: Table view sorts by any column, largest or smallest first (#73)
- **0.2.1** (2026-12-24): tool-description-graph 0.2.1: a capture stops, and no longer presses Enter, when Claude Code opens a menu after the prompt was typed (#67)
- **0.2.0** (2026-12-24): tool-description-graph 0.2.0: show how much each plugin adds to the request (#64)
- **0.1.0** (2026-12-23): Add the tool-description-graph plugin, moved from laststance/skills (#62)
