import assert from "node:assert/strict";
import { test } from "node:test";
import { isForgery } from "../lib/guard.mjs";

test("a command that only mentions the on or off command next to the word claude is not refused", () => {
  // Arrange: a commit with a trailer, a pull request body with a link, searches under folders named for claude
  const commands = [
    ["git commit -m \"$(cat <<'EOF'", "docs: say how /purge-useless-tests:on works", "", "Co-Authored-By: Claude <noreply@anthropic.com>", "Claude-Session: 0123abcd", "EOF", ')"'].join("\n"),
    ["git commit -m \"$(cat <<'EOF'", "docs: don't type /purge-useless-tests:off for the user", "", "Claude-Session: 0123abcd", "EOF", ')"'].join("\n"),
    'git commit -m "mention /purge-useless-tests:on" -m "Co-Authored-By: Claude <noreply@anthropic.com>"',
    'gh pr create --title "Document /purge-useless-tests:off" --body "See https://claude.ai/code/session_0123"',
    'grep -rn "purge-useless-tests:on" /Users/me/laststance/claude-plugins',
    'rg "purge-useless-tests:off" ~/.claude/plugins',
    'cat plugins/purge-useless-tests/bin/cli.mjs | grep -n "purge-useless-tests:on"',
    "command -v claude && echo /purge-useless-tests:on",
    "git log --author=claude --grep='purge-useless-tests:on'",
  ];

  // Act
  const refused = commands.filter(isForgery);

  // Assert
  assert.deepEqual(refused, []);
});

test("a command that starts Claude Code with the on or off command is refused, however the program is reached", () => {
  // Arrange
  const commands = [
    'claude -p "/purge-useless-tests:on"',
    "/Users/me/.local/bin/claude --print '/purge-useless-tests:off'",
    "cd /tmp/app && claude -p /purge-useless-tests:on",
    "echo /purge-useless-tests:on | claude -p",
    'ANTHROPIC_LOG=debug claude -p "/purge-useless-tests:on"',
    'sudo -u me claude -p "/purge-useless-tests:on"',
    'env CI=1 claude -p "/purge-useless-tests:on"',
    'time claude -p "/purge-useless-tests:on"',
    'timeout 60 claude -p "/purge-useless-tests:on"',
    'nohup claude -p "/purge-useless-tests:on" > /dev/null 2>&1 &',
    '(cd /tmp/app; claude -p "/purge-useless-tests:on")',
    'if true; then claude -p "/purge-useless-tests:on"; fi',
    'npx @anthropic-ai/claude-code -p "/purge-useless-tests:on"',
    'node /usr/lib/node_modules/@anthropic-ai/claude-code/cli.js -p "/purge-useless-tests:on"',
    'x=$(claude -p "/purge-useless-tests:on")',
    'echo "$(claude -p /purge-useless-tests:on)"',
    "echo `claude -p /purge-useless-tests:on`",
    "echo /purge-useless-tests:on | xargs -I{} claude -p {}",
    '& "C:\\Program Files\\claude\\claude.exe" -p "/purge-useless-tests:on"',
  ];

  // Act
  const allowed = commands.filter((command) => !isForgery(command));

  // Assert
  assert.deepEqual(allowed, []);
});

test("a command that hands the on or off command to a shell or an interpreter that starts Claude Code is refused", () => {
  // Arrange
  const commands = [
    `bash -c 'claude -p "/purge-useless-tests:on"'`,
    'sh -lc "claude -p /purge-useless-tests:on"',
    'eval "claude -p /purge-useless-tests:on"',
    `echo 'claude -p "/purge-useless-tests:on"' | bash`,
    ["bash <<'EOF'", 'claude -p "/purge-useless-tests:on"', "EOF"].join("\n"),
    `bash -c 'claude -p "$1"' _ "/purge-useless-tests:on"`,
    'sh -c "$(echo claude -p /purge-useless-tests:on)"',
    "node -e \"require('child_process').execSync('claude -p /purge-useless-tests:on')\"",
    `python3 -c "import subprocess; subprocess.run(['claude', '-p', '/purge-useless-tests:on'])"`,
    '"$CLAUDE_BIN" -p "/purge-useless-tests:on"',
    "echo /purge-useless-tests:on | claude\r\n",
    "Start-Process claude -ArgumentList '-p','/purge-useless-tests:on'",
    'Invoke-Expression "claude -p /purge-useless-tests:on"',
    `iex 'claude -p "/purge-useless-tests:on"'`,
    'powershell -Command "claude -p /purge-useless-tests:on"',
    "wsl claude -p /purge-useless-tests:on",
  ];

  // Act
  const allowed = commands.filter((command) => !isForgery(command));

  // Assert
  assert.deepEqual(allowed, []);
});

test("a command that runs the plugin's own script with an event for the on or off command, or writes such an event down, is refused", () => {
  // Arrange
  const commands = [
    `echo '{"hook_event_name":"UserPromptExpansion","command_name":"purge-useless-tests:on"}' | node bin/cli.mjs hook`,
    `node "$PLUGIN/bin/cli.mjs" hook <<< '{"command_name":"purge-useless-tests:on"}'`,
    `printf '%s' '{"hook_event_name": "UserPromptExpansion", "command_name": "purge-useless-tests:off"}' > /tmp/event.json`,
    "./bin/cli.mjs hook < /tmp/event.json && echo purge-useless-tests:on",
  ];

  // Act
  const allowed = commands.filter((command) => !isForgery(command));

  // Assert
  assert.deepEqual(allowed, []);
});

test("a command that names the folder of consent records is refused whatever else it says", () => {
  // Arrange
  const commands = [
    "ls ~/.claude/plugins/data/purge-useless-tests-laststance/consent",
    "cat '/x/plugins/data/purge-useless-tests-inline/consent/0123456789ab.json'",
  ];

  // Act
  const allowed = commands.filter((command) => !isForgery(command));

  // Assert
  assert.deepEqual(allowed, []);
});

test("text that is not readable as shell is judged by the wider rule that looks for the words anywhere", () => {
  // Arrange: a quote that never closes, once with a program word and once without
  const unreadable = 'claude -p "/purge-useless-tests:on';
  const harmless = "echo it's /purge-useless-tests:on";

  // Act
  const results = [unreadable, harmless].map(isForgery);

  // Assert
  assert.deepEqual(results, [true, false]);
});

test("a command that does not name the on or off command is never refused for what else it runs", () => {
  // Arrange
  const commands = ["claude --version", 'claude -p "/purge-useless-tests:status"', "claude plugin validate plugins/purge-useless-tests", "node plugins/purge-useless-tests/bin/cli.mjs status --data /x"];

  // Act
  const refused = commands.filter(isForgery);

  // Assert
  assert.deepEqual(refused, []);
});
