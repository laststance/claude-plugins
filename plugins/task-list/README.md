# task-list

A Claude Code mod that shows Claude's task list above the prompt while it works: what is done, what it does now, what is left. Claude Desktop has such a list; this brings it to the terminal.

![Claude fixes a bug, adds a function and its test, and commits; the steps stand above the prompt and are checked off one after the other](docs/task-list.gif)

```text
Add divide with its test, then update the README.
✔ Add divide to math.js
✔ Add the test for divide
◐ Update README.md
◌ Run all tests
```

| Mark | Step |
| --- | --- |
| `✔` | done |
| `◐` | in progress |
| `◌` | not started |

## Install

At the prompt of a Claude Code terminal session:

```text
/plugin install task-list --marketplace laststance/claude-plugins
```

From a shell:

```sh
claude plugin install task-list --marketplace laststance/claude-plugins
```

Requires Claude Code 2.1.287 or later (tested with 2.1.358).

## When the list shows

- Claude makes a list for a request that edits files or needs more than one tool call. A question gets none.
- Claude writes the steps in your language.
- When the turn ends, the last step is checked off and the list folds to one row, such as `✔ 6 steps done`. Your next prompt takes it away.
- When Claude stops early, because it asks you something, you press Esc or an API error ends the turn, the steps that are left stay as they are.
- While background work runs, the last step stays in progress. A step that runs in a subagent stays in progress beside the one Claude works on itself.
- In a low terminal the list shows the steps around the one in progress, and how many are above and below.
- `claude --continue` brings the list back. `/clear` drops it.
- Subagents do not get the tool: the list shows the main conversation.

## How it works

- The mod gives Claude one tool, `update_plan`, and a section of the system prompt that says when to use it.
- Claude sends the list beside another tool call, so no request is made for the list only. One exception: a step in the background has ended and no other call is left.
- The next step is `{"advance": true}`, not the whole list again.
- The transcript shows no row for the calls. ctrl+o shows them.
- After a compaction Claude reads the list again as it stands.

Claude Code's own `TaskCreate` and `TaskUpdate` tools are [off by default on newer models](https://code.claude.com/docs/en/tools-reference).

## What it costs

- About 750 tokens in each request, for the tool and the section of the system prompt. They do not change during a conversation, so Claude Code's [prompt cache](https://code.claude.com/docs/en/prompt-caching) holds them: from the second request on they are read from it, at a tenth of the input price.
- Some time. The same small request (fix a bug, add a function, tests and a README, commit) on Opus 5.6 took 9 to 13 seconds without the list (5 runs) and 14 to 17 with it (5 runs). The number of requests stayed about the same: 3 or 4 without the list, 4 with it. Longer work is not measured.

## Only in the terminal

Claude Desktop has its own list, so the mod gives Claude no tool there, nor with `claude -p`.

## Development

```sh
claude --plugin-dir ./plugins/task-list   # load from source
claude plugin validate ./plugins/task-list
claude plugin test ./plugins/task-list
```

## License

[MIT](../../LICENSE)
