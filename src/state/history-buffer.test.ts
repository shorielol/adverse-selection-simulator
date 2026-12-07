import { describe, expect, test } from 'vitest'
import type { HistoryPoint } from '../engine/simulation.ts'
import { HistoryBuffer } from './history-buffer.ts'

const point = (step: number, overrides: Partial<HistoryPoint> = {}): HistoryPoint => ({
  step, mid: 100 + step, fairValue: 0, bidQuote: null, askQuote: 5, inventory: 0,
  totalPnl: 0, spreadCapture: 0, adverseSelection: 0, inventoryCarry: 0, ...overrides,
})

describe('HistoryBuffer', () => {
  test('reads back points in order, oldest first', () => {
    const buffer = new HistoryBuffer(4)
    for (const step of [1, 2, 3]) buffer.push(point(step))
    expect(buffer.length).toBe(3)
    expect([0, 1, 2].map((i) => buffer.at('mid', i))).toEqual([101, 102, 103])
  })

  test('drops the oldest points once full', () => {
    const buffer = new HistoryBuffer(3)
    for (let step = 1; step <= 8; step++) buffer.push(point(step))
    expect(buffer.length).toBe(3)
    expect([0, 1, 2].map((i) => buffer.at('step', i))).toEqual([6, 7, 8])
  })

  test('stores a missing quote as a gap', () => {
    const buffer = new HistoryBuffer(3)
    buffer.push(point(1))
    expect(buffer.at('bidQuote', 0)).toBeNaN()
    expect(buffer.at('askQuote', 0)).toBe(5)
  })

  test('finds the range of several columns while skipping gaps', () => {
    const buffer = new HistoryBuffer(5)
    buffer.push(point(1, { mid: 10, bidQuote: null, askQuote: 14 }))
    buffer.push(point(2, { mid: 9, bidQuote: 7, askQuote: 11 }))
    expect(buffer.range(['mid', 'bidQuote', 'askQuote'])).toEqual([7, 14])
    expect(new HistoryBuffer(5).range(['mid'])).toBeNull()
  })

  test('empties when cleared', () => {
    const buffer = new HistoryBuffer(3)
    buffer.push(point(1))
    buffer.clear()
    expect(buffer.length).toBe(0)
  })
})
