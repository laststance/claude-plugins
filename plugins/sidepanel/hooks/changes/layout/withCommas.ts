/**
 * Writes a number as the spec's texts have it.
 *
 * @param count - A whole number.
 * @example
 * withCommas(8200) // => '8,200'
 */
export const withCommas = (count: number) => String(count).replace(/\B(?=(\d{3})+$)/g, ',')
