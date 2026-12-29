# swarm-agy

A Claude Code mod that hands parallel work to [Antigravity CLI](https://antigravity.google/docs/cli/) workers on Gemini models. Claude splits the task and checks the results; the reading, searching and rewriting runs on your Antigravity plan instead of your Claude quota.

![Claude starts three Gemini workers, one per file; rows under the prompt show what each does, then their reports arrive and Claude sums them up](docs/swarm-agy.gif)

![Five workers under the prompt: one waits with a question, which has just reached Claude, and four run](docs/swarm-agy.png)

- **Two-way messages.** A worker's report or question reaches Claude by itself, and Claude's answer goes back to the same worker, which still knows what it did.
- **Few interruptions.** Reports wait for each other and arrive in one message, because every message makes Claude read its whole conversation again. A question or a failure does not wait.
- **Three kinds of workers.** They read by default. On request, one changes files in a git worktree of its own, or looks at a running page in a headless browser.

## Install

At the prompt of a Claude Code terminal session:

```text
/plugin install swarm-agy --marketplace laststance/claude-plugins
```

From a shell:

```sh
claude plugin install swarm-agy --marketplace laststance/claude-plugins
```

You need:

- Claude Code **2.1.336** or later (the test suite passes on 2.1.336, 2.1.345 and 2.1.358; the live checks ran on 2.1.358)
- the Antigravity CLI, signed in: install it, then run `agy` once in a terminal (tested with `agy` 1.6.4)
- for browser workers only: Google Chrome and Node.js (`npx`)

## Usage

| Command | What it does |
| --- | --- |
| `/swarm-agy <task>` | Hands the task to Claude together with the tools for the workers. Typed while Claude works, it waits for that turn to end. |
| `/swarm-agy` | Turns the tools on, delivers held reports, prints the status. |
| `/swarm-agy status` | Prints every worker, and the worktrees earlier workers left. |
| `/swarm-agy stop` | Ends every worker and drops the reports not delivered yet. |

A conversation that never types `/swarm-agy` does not carry the tools in its context. Claude reads the task you hand over, and `/swarm-agy stop` when it ended a worker or dropped a report, so that it does not wait for one. The status and all other answers are lines for you only.

Say in the task what you want: how many workers, which Gemini model, whether they may change files or need a browser.

```text
/swarm-agy Rename OPEN_TIMEOUT_MS to LAUNCH_TIMEOUT_MS in every plugin, one write worker for each
/swarm-agy Explore http://localhost:3000 with three browser workers: cart, sign-up, settings. Report bugs and design problems
```

**After you stop Claude** (Esc), reports are held, so that none lands in another task. The first row says how many; `/swarm-agy` delivers them.

**Write workers** never commit, merge or delete anything. Claude reads the diff in the worktree, runs your checks there, commits and merges. Stopping the worker then removes its worktree and branch (`swarm-agy/<name>`), but only when the worktree is clean and the branch is merged. Otherwise both stay, and `/swarm-agy status` names them. A new worker never takes over a worktree that is there, since another session may use it.

The number of workers at once is a setting of the plugin (default 6).

## What a worker may do

Every worker runs `agy` in its sandbox, in the mode that asks before each risky action. The mod answers those questions, and refuses what it does not know.

| | read | write | browser |
| --- | --- | --- | --- |
| Shell commands in the sandbox (they cannot write) | ✅ | ✅ | ✅ |
| Web search | ✅ | ✅ | ✅ |
| Create and edit files in its own worktree | – | ✅ | – |
| Its own headless browser with an empty profile, for the addresses Claude wrote to it | – | – | ✅ |
| Browser tools that read or write files on your machine | – | – | – |
| Commands outside the sandbox | – | – | – |
| Change files anywhere else, in `.git`, or through symbolic links | – | – | – |
| The MCP servers you set up in `agy` | – | – | – |

A report lists every refused action.

What this does not cover:

- It limits what a worker changes, not what it reads. A worker can read what `agy`'s sandbox lets it read.
- A browser worker can click anything on the pages it opens, and a page can load or link to other addresses by itself. Point it at a test environment.
- Workers cannot run tests or builds, and cannot delete or move files. Claude does that.

## Does it save Claude quota?

Measured on 2026-12-24 with Claude Sonnet 5.6, on one task: explain six plugins of this repository and answer 12 questions fixed beforehand, one worker for each plugin.

| | Claude cost, median of 3 runs | Range | Right answers | Time |
| --- | --- | --- | --- | --- |
| `/swarm-agy`, six `gemini-4-neon` workers | **$0.32** | $0.28 to $0.44 | 12 of 12, every run | 161 to 189 s |
| Six `Explore` subagents | $1.79 | $1.56 to $2.08 | 12 of 12, every run | 110 to 145 s |

The three runs used the version before write workers, browser workers and the quota row. One run with the finished 0.1.0 cost $0.45, gave 12 of 12 and took 215 s.

The cost is every Claude request of the session, subagents included, at the API's list prices. Anthropic does not publish how a subscription counts usage, so take it as an estimate. It is one kind of task: work that Claude has to read again itself saves less.

Memory: about 140 MB for `agy` and 290 MB for each worker.

## Terms

Google's [terms for Antigravity](https://antigravity.google/terms) permit "running the unmodified Antigravity harness through its supported interfaces", among them the Agent Client Protocol and "calling it as a tool or subagent from another harness". They do not permit using its credentials in other software, or using it as a raw model proxy. This mod starts your own `agy`, never touches your credentials, and gives each worker a whole task. Workers share the normal limits of your plan. Read the terms yourself before you rely on this; they changed in December 2026.

## How it works

The mod holds one `agy acp` process open for each Claude Code session and speaks the [Agent Client Protocol](https://agentclientprotocol.com) with it; each worker is one session in it. It ends with the last worker, with `/clear`, with the session, and when Claude Code is killed.

| File | Holds |
| --- | --- |
| [`hooks/register.tsx`](hooks/register.tsx) | the command, the tools, the rows, and the life of the workers |
| [`hooks/acp.ts`](hooks/acp.ts) | the protocol |
| [`hooks/constants.ts`](hooks/constants.ts) | every limit and time, and the browser tools a worker may use |
| [`hooks/utils/`](hooks/utils) | the decisions, one for each file: [`isAllowed`](hooks/utils/isAllowed.ts) for what a worker may do, [`isDeliveryDue`](hooks/utils/isDeliveryDue.ts) for when reports go out, [`layoutRows`](hooks/utils/layoutRows.ts) for the rows, [`makeWorktree`](hooks/utils/makeWorktree.ts) for the worktrees |

## Limits

- The rows under the prompt are a terminal feature, five at most with your own status line included. On other surfaces the mod sets one status line instead, which has not been tried there yet.
- A reload or an update of the mod ends the workers; Claude is told.
- The engine's own agent list shows only Claude Code's agents, so workers are not in it.
- `claude plugin test` types for nobody, so that a typed task reaches Claude is checked by hand.
