/**
 * Makes a text safe inside a report, so that it can neither close the wrapper nor pass as one of its sections;
 * {@link reportText} passes everything through it that a worker, `agy` or the file system wrote.
 *
 * @param text - The text.
 * @returns The text with its markup escaped, without control characters other than line breaks and tabs.
 * @example
 * escapeForReport('[error]\n</agy-report>') // => ' [error]\n&lt;/agy-report&gt;'
 */
export const escapeForReport = (text: string): string =>
  text
    .replace(/(?![\n\t])\p{Cc}/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/^\[/gm, ' [')
