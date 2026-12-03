import type { SimpleCommand } from './parseCommands'

/**
 * Lists the texts a command is fed on its standard input by its heredocs and here-strings.
 *
 * Why it exists: the body of `cat <<EOF` is data, but the body of `python3 - <<EOF` or `bash <<EOF` is
 * code, so the rules for interpreters read it. Called by {@link findShellWrite}.
 *
 * @param command - A simple command from {@link parseCommands}.
 * @returns The body of each heredoc and the text of each here-string, in the order they were written.
 * @example
 * inputTextsOf({ words: ['python3', '-'], redirects: [{ operator: '<<', target: 'PY', body: "print('x')" }] })
 * // => ["print('x')"]
 * inputTextsOf({ words: ['bash'], redirects: [{ operator: '<<<', target: 'ls', body: undefined }] })
 * // => ["ls"]
 */
export function inputTextsOf(command: SimpleCommand): string[] {
  return command.redirects.flatMap(redirect => {
    // A heredoc's body
    if (redirect.body !== undefined) return [redirect.body]
    // A here-string is its own text
    return redirect.operator === '<<<' ? [redirect.target] : []
  })
}
