# Source once in an interactive fish to let /move-project replace the foreground CLI.
set -g _claude_move_project_launcher (path dirname (path dirname (path resolve (status current-filename))))/scripts/launcher.py

function claude
    # An upgraded or removed plugin must not break Claude in an already-open shell.
    if not test -r "$_claude_move_project_launcher"; or not isatty stdin; or not isatty stdout
        command claude $argv
        return
    end
    switch "$argv[1]"
        case agents attach auth auto-mode daemon doctor gateway import install logs mcp plugin plugins purge respawn rm setup-token stop kill ultrareview update upgrade
            command claude $argv
            return
    end
    for argument in $argv
        switch $argument
            case --
                break
            case -p --print -h --help -v --version --bg --background --cloud --desktop
                command claude $argv
                return
        end
    end
    command python3 -I $_claude_move_project_launcher run -- $argv
end
