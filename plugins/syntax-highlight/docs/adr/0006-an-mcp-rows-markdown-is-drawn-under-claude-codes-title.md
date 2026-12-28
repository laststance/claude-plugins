# An MCP row's Markdown is drawn under Claude Code's title row

Up to 0.1.4 only Bash rows were coloured. A Markdown note that an MCP tool returns (a memory note, a documentation page) stayed plain ([#57](https://github.com/laststance/claude-plugins/issues/57)). In 14 days of one person's transcripts, 985 of 23,998 MCP results of one text block read as Markdown.

From 0.1.5 the `ToolUse` hook draws such a result itself: it asks Claude Code for the row with the result taken out, which draws the title row alone, and puts the coloured text under it.

## What was measured

On Claude Code 2.1.350, on the main screen with Verbose output on:

- An MCP call is a row of a `ToolGroup`. It raises `ToolGroup` and `ToolUse` events and no `ToolResult`; the result is `ToolUse`'s `props.output`, as `[{ type: 'text', text }]`.
- `next` called with the props without `output` draws the title row alone, as it looks when the call has finished: a green dot and `server - tool (MCP)(input)`. With `output: []`, or a text that is empty, it also draws `⎿  (No content)`.
- Claude Code draws every line of the text, blank lines at its start and end too. It draws each block of a result with two text blocks behind its own `⎿`, and a text that is valid JSON re-indented over several rows.

## Considered Options

- **Put ANSI colours in a rewritten `output`.** Claude Code refuses a rewrite that holds a control character ([0001](0001-fork-syntax-cmd-and-draw-output-blocks.md)).
- **Draw the title row in the mod.** The title holds the tool's display name (`Read Memory` for `read_memory`), which the API does not give a mod.
- **Ask Claude Code for the row without its result, and draw the result under it** (chosen).

## Consequences

- **Markdown only.** A result is drawn by the mod when its text reads as Markdown by `sniffMarkdown`. A JSON result stays Claude Code's, which re-indents it; a mod that never changes a character could not.
- **One text block only.** A result with several blocks, or a block that is not text, is Claude Code's.
- **Expanded groups on the main screen only.** In fullscreen the ctrl+o transcript may draw the same call with a `ToolResult` of its own, and no event tells that view from the main one ([0003](0003-grouped-rows-draw-their-output.md)). A group this mod unfolded (Verbose output off) keeps its MCP rows as Claude Code draws them, in full.
- **The result is asked for last.** A hook that fails after it called `next` leaves that answer standing, and here it is the row without its result. So the hook checks everything first (the characters a drawn Text refuses, the bounds of one tree) and calls `next` as its last step that can fail.
- **The text is not trimmed.** Every line is a row, so the mod's row is as tall as Claude Code's, and a row drawn plain first is redrawn in the same cells.
- **A standalone result is Claude Code's.** A `ToolResult` raised for a recorded call removes the record, as for a Bash call, so the result is not drawn twice.
- **The order of events is Claude Code's.** A release that raises a `ToolResult` for grouped MCP rows, or draws a row without `output` differently, changes this. `tests/fixtures/mcp-notes.mjs` and the live check in the README show it.
