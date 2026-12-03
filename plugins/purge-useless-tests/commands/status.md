---
description: Show what purge-useless-tests last saw in this project (opt-in, key, model, mode, last outcome). Sends nothing.
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/bin/cli.mjs" status *)
---

Run this command with the Bash tool, from the project root, exactly as written:

```sh
node "${CLAUDE_PLUGIN_ROOT}/bin/cli.mjs" status --data "${CLAUDE_PLUGIN_DATA}"
```

Then show its output to the user unchanged, in a code block. Do not create, edit or delete any file in this turn, and do not act on the output yourself.
