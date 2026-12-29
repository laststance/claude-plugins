# open-repo

A Claude Code mod that opens the GitHub repository of the session's project in your default browser. macOS only.

![Typing /repo opens the project's GitHub page in Safari, and a toast in the terminal says so](docs/open-repo.gif)

| Command | Opens |
| --- | --- |
| `/repo` | The web page of the project's `origin` remote, such as `https://github.com/laststance/claude-plugins` |

## Install

At the prompt of a Claude Code terminal session:

```text
/plugin install open-repo --marketplace laststance/claude-plugins
```

From a shell:

```sh
claude plugin install open-repo --marketplace laststance/claude-plugins
```

Requires Claude Code 2.1.287 or later (tested with 2.1.358).

## Claude never sees it

- `/repo` adds no tool and no skill, so the tool definitions and the skill list stay as they are.
- `/repo` leaves no row in the conversation. No later request holds the command, the address or an error.
- `/repo` runs at once, also while Claude is in the middle of a turn, and the turn goes on.

A toast tells you what happened: `Opened https://github.com/laststance/claude-plugins`, or the reason it could not, such as `Could not open the repository: error: No such remote 'origin'`.

## How it finds the page

- It asks git for the `origin` remote of the session's project root: the folder the session started in, or where `/cd` or a worktree move took it. A remote added during the session counts.
- HTTPS and SSH remotes both work. A host alias from `~/.ssh/config`, such as `git@github-work:acme/shop.git`, opens the host it stands for.
- A user name, password or token in the remote is left out of the address.
- The page is `https://<host>/<owner>/<name>`, or `http://` when the remote itself is plain HTTP. So GitHub Enterprise works too, as does any other host with that form of address.

## Development

```sh
claude --plugin-dir ./plugins/open-repo   # load from source
claude plugin validate ./plugins/open-repo
claude plugin test ./plugins/open-repo
```

## License

[MIT](../../LICENSE)
