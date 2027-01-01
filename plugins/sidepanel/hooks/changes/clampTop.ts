/**
 * Keeps the first row of a list where its last row still ends at the lower edge; the drawing and the wheel call it.
 *
 * @param top - The row that is wanted.
 * @param rows - How many there are.
 * @param height - How many fit.
 * @example
 * clampTop(95, 100, 20) // => 80
 */
export const clampTop = (top: number, rows: number, height: number) => Math.max(0, Math.min(top, rows - height))
