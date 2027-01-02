/** How many times as long as the short command the long one is. */
const LENGTH_FACTOR = 16

/** How often both sides are timed; the least time of each side counts, since load only ever adds to a time. */
const ROUND_COUNT = 4

/**
 * How often they are timed when they are quick. When the system gives the processor to another program for a moment, a
 * read of 3 ms takes 10 to 250 ms: on a busy machine that hits every second or third read, and at times four in a row.
 */
const QUICK_ROUND_COUNT = 20

/** From this growth on a reader counts as slow: the tests expect less. */
const SLOW_GROWTH = 3

/** The sides are quick when the least time of either is under this: one side alone may have been held up in each round so far. */
const QUICK_SIDE_MS = 50

/** What {@link measureGrowth} answers. */
export type GrowthMeasurement<Result> = {
  /** What the reader answered for the long command. */
  result: Result
  /** The time of one long read divided by the time of sixteen short ones. */
  growth: number
}

/**
 * Times one side of a comparison. {@link compareSides} calls it for the short reads and for the long one, in each round.
 *
 * @param run - What to time.
 * @returns The milliseconds of real time that `run` took, load of the machine included.
 * @example
 * millisecondsOf(() => planOutput(longCommand, 'hello')) // => 3.2
 */
function millisecondsOf(run: () => void): number {
  // gstack-timing-ok: only compared with another time taken right beside it, never with a fixed limit
  const startedAtMs = performance.now()
  run()
  return performance.now() - startedAtMs
}

/** What {@link compareSides} answers. */
type SideComparison = {
  /** The least time of the long side divided by the least time of the short one. */
  growth: number
  /** The least time of the quicker side. */
  leastMs: number
}

/**
 * Times both sides of a comparison in turn, several times, and compares the least time of each. Called by
 * {@link measureGrowth}, a second time when the first answer is in doubt.
 *
 * @param readShort - Reads the short command sixteen times.
 * @param readLong - Reads the long command once.
 * @returns The growth, and how long the quicker side took.
 * @example
 * compareSides(readShort, readLong) // => { growth: 1.02, leastMs: 3.2 }
 */
function compareSides(readShort: () => void, readLong: () => void): SideComparison {
  let leastShortMs = Infinity
  let leastLongMs = Infinity
  let roundCount = ROUND_COUNT
  // One round may be held up by another program; the least time over several rounds is the reader's own
  for (let round = 0; round < roundCount; round += 1) {
    leastShortMs = Math.min(leastShortMs, millisecondsOf(readShort))
    leastLongMs = Math.min(leastLongMs, millisecondsOf(readLong))
    // More rounds for quick sides, whatever the growth is so far: stopping at a good one could hide a slow reader
    if (Math.min(leastShortMs, leastLongMs) < QUICK_SIDE_MS) roundCount = QUICK_ROUND_COUNT
  }

  return { growth: leastLongMs / leastShortMs, leastMs: Math.min(leastShortMs, leastLongMs) }
}

/**
 * Tells how the time of a reader grows with the length of what it reads, whatever the speed and the load of the machine.
 *
 * Why it exists: a limit in milliseconds fails when the machine is busy and nothing is wrong. Here one read of a long
 * command is timed against sixteen reads of a command a sixteenth as long. Both sides last equally long when the time is in
 * proportion to the length, so load slows both. Called by the tests of commands, lines and outputs that could hold up the
 * drawing, which expect a growth of less than 3.
 *
 * It is the helper of plugins/disallow-todos-md/tests, and compares quick sides a second time when they look slow. Each plugin
 * is installed alone, so they share no code.
 *
 * @param read - The reader under test.
 * @param commandOf - Builds a command (or a line, or an output) from a count. When the reader must not pay for the product of two lengths, both grow with the count.
 * @param count - The count of the long command, a multiple of sixteen.
 * @returns
 * - `result`: what the reader answered for the long command
 * - `growth`: about 1 for a time in proportion to the length, up to 16 for a time that grows with its square
 * @example
 * measureGrowth(command => planOutput(command, 'hello').language, count => `${'true; '.repeat(count)}cat a.md`, 8_000)
 * // => { result: 'md', growth: 1.02 }
 */
export function measureGrowth<Result>(
  read: (command: string) => Result,
  commandOf: (count: number) => string,
  count: number,
): GrowthMeasurement<Result> {
  const shortCommand = commandOf(count / LENGTH_FACTOR)
  const longCommand = commandOf(count)
  const readShort = () => {
    // Sixteen short commands are as much text as the long one
    for (let readCount = 0; readCount < LENGTH_FACTOR; readCount += 1) read(shortCommand)
  }
  const readLong = () => {
    read(longCommand)
  }
  // Not timed: the first read also pays for compiling the reader
  const result = read(longCommand)

  const { growth, leastMs } = compareSides(readShort, readLong)
  if (growth < SLOW_GROWTH || leastMs >= QUICK_SIDE_MS) return { result, growth }

  // Either the reader is slow, or a busy machine held up one quick side in every round: a pause of 7 ms makes a read of 2 ms
  // look four times as long. So both are read again and again until each lasts long enough for a pause to weigh little
  const repeatCount = Math.ceil(QUICK_SIDE_MS / leastMs)
  const repeated = compareSides(
    () => {
      for (let repeat = 0; repeat < repeatCount; repeat += 1) readShort()
    },
    () => {
      for (let repeat = 0; repeat < repeatCount; repeat += 1) readLong()
    },
  )
  return { result, growth: repeated.growth }
}
