import { describe, expect, test } from 'claude-code/testing'

import { layoutRows } from '../hooks/utils/layoutRows'
import type { SwarmView, WorkerView } from '../types'

/** A worker in its second minute; each test changes what it is about. */
const RUNNING: WorkerView = { name: 'scout', model: 'gemini-4-hydrogen', state: 'running', detail: 'ls', startedAt: 0, seconds: 5, tokens: 41_200 }
const EMPTY: SwarmView = { isOn: true, workers: [], heldCount: 0, now: 72_000 }

describe('the rows under the prompt', () => {
  test('they show what needs a look first, and count the workers that do not fit', () => {
    // Arrange
    const view: SwarmView = {
      ...EMPTY,
      quota: { window: '5h', left: 82 },
      workers: [
        { ...RUNNING, name: 'a', state: 'idle', detail: 'reported' },
        { ...RUNNING, name: 'b' },
        { ...RUNNING, state: 'waiting', detail: 'QUESTION: which fruit?' },
        { ...RUNNING, name: 'd' },
        { ...RUNNING, name: 'e', state: 'failed', detail: 'agy ended' },
      ],
    }

    // Act
    const texts = layoutRows(view, { rows: 4, columns: 100 }).map(row => row.text)

    // Assert
    expect(texts).toEqual([
      'agy · 1 waiting · 1 failed · 2 running · 1 idle · Gemini 5h 82% left',
      ' ◐ scout  hydrogen  QUESTION: which fruit? · 5s · 41k',
      ' ✗ e      hydrogen  agy ended · 5s · 41k',
      ' +3 more · /swarm-agy status',
    ])
  })

  test('a narrow terminal keeps the time and cuts what the worker does', () => {
    // Arrange
    const view: SwarmView = { ...EMPTY, workers: [{ ...RUNNING, detail: 'rg --files --hidden src packages tests' }] }

    // Act
    const [, row] = layoutRows(view, { rows: 5, columns: 60 })

    // Assert
    expect(row?.text).toBe(' ● scout  hydrogen  rg --files --hidden src package… · 1m12s')
  })

  test("a control character in a worker's words does not cost the whole drawing", () => {
    // Arrange
    const view: SwarmView = { ...EMPTY, workers: [{ ...RUNNING, state: 'waiting', detail: 'QUESTION: a\u001b[31m\nb?' }] }

    // Act
    const [, row] = layoutRows(view, { rows: 5, columns: 100 })

    // Assert
    expect(row?.text).toBe(' ◐ scout  hydrogen  QUESTION: a [31m b? · 5s · 41k')
  })

  test('held reports tell the person how to get them', () => {
    // Arrange
    const view: SwarmView = { ...EMPTY, heldCount: 2 }

    // Act
    const rows = layoutRows(view, { rows: 5, columns: 100 })

    // Assert
    expect(rows).toEqual([{ text: 'agy · 2 reports held · /swarm-agy delivers' }])
  })

  test('with no worker nothing is drawn', () => {
    // Arrange
    const view: SwarmView = EMPTY

    // Act
    const rows = layoutRows(view, { rows: 5, columns: 100 })

    // Assert
    expect(rows).toEqual([])
  })
})
