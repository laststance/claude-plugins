# show-system-prompt

A Claude Code mod that shows the system prompt of the running session, and only that. Type `/show-system-prompt` to read it as the model does, Markdown marks included.

![Typing /show-system-prompt opens a pane with the system prompt, which scrolls and closes with Esc](docs/show-system-prompt.gif)

## Install

At the prompt of a Claude Code terminal session:

```text
/plugin install show-system-prompt --marketplace laststance/claude-plugins
```

From a shell:

```sh
claude plugin install show-system-prompt --marketplace laststance/claude-plugins
```

Tested with Claude Code 2.1.358.

## Use

- `/show-system-prompt` opens a pane with the system prompt. It fills the window in the terminal's fullscreen layout, and sits above the prompt box otherwise.
- The arrow keys and page keys scroll it. **Esc** closes it.
- Run the command again to see the prompt as it is then, with the sections that other mods add.
- Where no pane can be drawn, as under `claude -p "/show-system-prompt"`, the command prints the prompt instead. Claude Code puts `show-system-prompt: ` in front of it.

The mod asks Claude Code to compose the prompt and sends no request to the model. The command runs at once, even while Claude is in the middle of a turn. With a pane to show the prompt in, it leaves no row in the conversation, so Claude never reads the command.

The pane draws the first 100,000 characters and says how many more there are. It draws a control character other than a tab or a line break as `�`.

## What is not shown

- Tool definitions. To see how large they are, use [tool-description-graph](../tool-description-graph).
- Skill descriptions, `CLAUDE.md`, and other text that Claude Code sends in messages.
- The one identity line (`You are Claude Code, ...`) and the billing header that Claude Code puts before the system prompt.

## Development

```sh
claude --plugin-dir ./plugins/show-system-prompt   # load from source
claude plugin validate ./plugins/show-system-prompt
claude plugin test ./plugins/show-system-prompt
```

## License

[MIT](../../LICENSE)
