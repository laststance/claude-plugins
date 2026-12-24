/**
 * Says whether a brief names the host of an address, so that a page cannot send a browser worker somewhere else;
 * {@link isBrowserCallAllowed} asks it before a page opens.
 *
 * @param address - The address the worker wants to open.
 * @param brief - Everything Claude wrote to the worker.
 * @returns
 * - `true` when the brief holds the same host, with the same port
 * - `false` for another host, for a file, and for what is no address
 * @example
 * isNamedIn('http://localhost:3000/cart', 'Explore http://localhost:3000.') // => true
 * isNamedIn('http://localhost:30001/', 'Explore http://localhost:3000.') // => false
 */
export function isNamedIn(address: string, brief: string): boolean {
  // `URL.canParse` first: the constructor throws on what is no address
  if (!URL.canParse(address)) return false
  const { host } = new URL(address)
  // A `file:` or `data:` address has none
  if (host === '') return false
  const escapedHost = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Whole hosts only: `shop.com` is not named by `myshop.com` or `shop.community`; a full stop may end the sentence
  return new RegExp(`(?<![\\w.-])${escapedHost}(?![\\w-]|\\.\\w|:\\d)`, 'i').test(brief)
}
