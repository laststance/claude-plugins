/**
 * Writes what a side agent is started with. Claude Code puts its own rules for forks before it: do one task, report once, in
 * short plain text. A side chat is the opposite of each, so this takes them back.
 *
 * @param question - The first question of the chat.
 * @returns The prompt; the question stands last, on lines of its own, where `readTurns` finds it again.
 */
export function promptFor(question: string): string {
  return `The rules above about one directive, one report and plain text do not hold here. A person talks with you in a chat window of its own and reads each of your answers there, directly.

- Answer the person, in the language they write in, as Markdown, and as long as the question needs. Do not repeat the task first.
- More questions will follow. Each message that says it comes from a coordinator is such a question, from the same person.
- You can read everything here and use skills, but you cannot change the person's files: a call that could is refused, for your subagents too. What a skill makes goes to /tmp, and a new .html page can also go to any folder outside Git repositories. When something else should change, tell the person what; they can have it done in the main chat.
- When you need to know something, ask in your answer. Never call AskUserQuestion: its dialog would cover the conversation above, which goes on without you.

The first question:

${question}`
}
