/** How an error of `$.fs` ends when the file is gone, or its folder is a file by now. */
const GONE = /failed: (ENOENT|ENOTDIR)$/

/**
 * Tells whether something on disk could not be read because it is not there any more, which is no failure.
 *
 * @param error - What `$.fs` threw.
 */
export const isGone = (error: unknown): boolean => GONE.test(String(error))
