import { beforeEach, describe, expect, test } from 'vitest'
import { FlowGenerator, type FlowContext } from './flow-generator.ts'
import { OrderBook } from './order-book.ts'
import type { TradeExecution } from './types.ts'

const OPEN = 10_000
let book: OrderBook
let flow: FlowGenerator

const context = (overrides: Partial<FlowContext> = {}): FlowContext => ({
  fairValue: OPEN, mid: OPEN, informedShare: 0, arrivalRate: 10, publicLearning: 0.02, ...overrides,
})
const run = (steps: number, overrides: Partial<FlowContext> = {}, from = 1) => {
  const trades: TradeExecution[] = []
  for (let step = from; step < from + steps; step++) {
    trades.push(...flow.advance(book, context(overrides), step))
  }
  return trades
}

beforeEach(() => {
  book = new OrderBook()
  flow = new FlowGenerator(42)
  flow.seedBook(book, OPEN)
})

describe('seeding', () => {
  test('starts with a deep two-sided book around the open', () => {
    expect(book.levelCount('BID')).toBeGreaterThanOrEqual(20)
    expect(book.levelCount('ASK')).toBeGreaterThanOrEqual(20)
    expect((book.bestBid()! + book.bestAsk()!) / 2).toBe(OPEN)
  })
})

describe('noise traders', () => {
  test('buy and sell about equally, and never as informed', () => {
    const trades = run(5_000)
    const buys = trades.filter((t) => t.aggressor === 'BID').length
    expect(trades.length).toBeGreaterThan(500)
    expect(Math.abs(buys / trades.length - 0.5)).toBeLessThan(0.07)
    expect(trades.every((t) => t.takerOwner === 'NOISE')).toBe(true)
  })

  test('do not let resting orders build up for ever', () => {
    run(2_000)
    const early = book.levelCount('BID') + book.levelCount('ASK')
    run(6_000, {}, 2_001)
    expect(book.levelCount('BID') + book.levelCount('ASK')).toBeLessThan(early * 2)
  })
})

describe('informed traders', () => {
  test('only buy when value is above the ask, and never pay more than value', () => {
    const fairValue = OPEN + 15
    const trades = run(300, { informedShare: 0.6, fairValue })
      .filter((t) => t.takerOwner === 'INFORMED')
    expect(trades.length).toBeGreaterThan(5)
    expect(trades.every((t) => t.aggressor === 'BID' && t.price < fairValue)).toBe(true)
  })

  test('only sell when value is below the bid', () => {
    const trades = run(300, { informedShare: 0.6, fairValue: OPEN - 15 })
      .filter((t) => t.takerOwner === 'INFORMED')
    expect(trades.length).toBeGreaterThan(5)
    expect(trades.every((t) => t.aggressor === 'ASK' && t.price > OPEN - 15)).toBe(true)
  })

  test('stay out when value is inside the spread', () => {
    const fresh = new OrderBook()
    const quiet = new FlowGenerator(1)
    quiet.seedBook(fresh, OPEN)
    const trades = quiet.advance(fresh, context({ informedShare: 1, arrivalRate: 200 }), 1)
    expect(trades).toEqual([])
  })
})

describe('liquidity replenishers', () => {
  test('rebuild both sides after a sweep', () => {
    book.submit({ type: 'MARKET', side: 'BID', size: 10_000_000, owner: 'INFORMED' }, 0)
    expect(book.bestAsk()).toBeNull()
    run(1)
    expect(book.levelCount('ASK')).toBeGreaterThanOrEqual(10)
    expect(book.bestBid()!).toBeLessThan(book.bestAsk()!)
  })

  test('move with the mid instead of leaving depth behind', () => {
    run(100, { mid: OPEN + 60, fairValue: OPEN + 60 })
    const prices = book.depth('BID', 100).map((level) => level.price)
    expect(Math.min(...prices)).toBeGreaterThan(OPEN)
  })
})

describe('public learning', () => {
  const midAfter = (publicLearning: number) => {
    let mid = OPEN
    for (let step = 1; step <= 10; step++) {
      flow.advance(book, context({ fairValue: OPEN + 20, mid, publicLearning }), step)
      mid = (book.bestBid()! + book.bestAsk()!) / 2
    }
    return mid - OPEN
  }

  test('reprices the background within a second when news is public', () => {
    expect(midAfter(0.5)).toBeGreaterThan(14)
  })

  test('barely moves the background when news is private', () => {
    expect(midAfter(0.02)).toBeLessThan(6)
  })
})

test('repeats exactly for the same seed', () => {
  const first = run(500, { informedShare: 0.3, fairValue: OPEN + 8 })
  book = new OrderBook()
  flow = new FlowGenerator(42)
  flow.seedBook(book, OPEN)
  expect(run(500, { informedShare: 0.3, fairValue: OPEN + 8 })).toEqual(first)
})
