import { beforeEach, describe, expect, test } from 'vitest'
import { INVENTORY_CAP, MarketMaker, NAIVE_HALF_SPREAD, QUOTE_SIZE, type QuoteContext } from './market-maker.ts'
import { OrderBook } from './order-book.ts'

const MID = 10_000
let book: OrderBook
let maker: MarketMaker

const context = (overrides: Partial<QuoteContext> = {}): QuoteContext => ({
  strategy: 'NAIVE', referenceMid: MID, inventory: 0, realisedVol: 1, vpin: 0,
  riskAversion: 0.1, latencySteps: 0, ...overrides,
})
const wall = (bid: number, ask: number) => {
  book.submit({ type: 'LIMIT', side: 'BID', price: bid, size: 900, owner: 'NOISE', tif: 'GTC' }, 0)
  book.submit({ type: 'LIMIT', side: 'ASK', price: ask, size: 900, owner: 'NOISE', tif: 'GTC' }, 0)
}
const quotes = () => [maker.quotePrice('BID'), maker.quotePrice('ASK')]
const restingSize = () =>
  [...book.depth('BID', 99), ...book.depth('ASK', 99)].reduce((sum, l) => sum + l.mmSize, 0)

beforeEach(() => {
  book = new OrderBook()
  maker = new MarketMaker()
})

describe('naive strategy', () => {
  test('quotes the same distance either side of the mid, whatever the state', () => {
    const expected = [Math.floor(MID - NAIVE_HALF_SPREAD), Math.ceil(MID + NAIVE_HALF_SPREAD)]
    maker.advance(book, context(), 1)
    expect(quotes()).toEqual(expected)
    maker.advance(book, context({ inventory: 4_000, realisedVol: 9, vpin: 1 }), 2)
    expect(quotes()).toEqual(expected)
  })
})

describe('Avellaneda-Stoikov strategy', () => {
  const strategy = 'AVELLANEDA_STOIKOV' as const

  test('skews both quotes down when long and up when short', () => {
    maker.advance(book, context({ strategy }), 1)
    const [flatBid, flatAsk] = quotes() as [number, number]
    maker.advance(book, context({ strategy, inventory: 4 * QUOTE_SIZE }), 2)
    const [longBid, longAsk] = quotes() as [number, number]
    expect([longBid - flatBid, longAsk - flatAsk]).toEqual([-4, -4])
    maker.advance(book, context({ strategy, inventory: -4 * QUOTE_SIZE }), 3)
    expect(quotes()).toEqual([flatBid + 4, flatAsk + 4])
  })

  test('widens with volatility and with toxic flow', () => {
    const width = (overrides: Partial<QuoteContext>) => {
      maker.advance(book, context({ strategy, ...overrides }), 1)
      const [bid, ask] = quotes() as [number, number]
      return ask - bid
    }
    const calm = width({})
    expect(width({ realisedVol: 3 })).toBeGreaterThan(calm)
    expect(width({ vpin: 1 })).toBeGreaterThan(calm)
  })

  test('keeps valid prices at the parameter extremes', () => {
    for (const inventory of [-INVENTORY_CAP, INVENTORY_CAP]) {
      maker.advance(book, context({
        strategy, inventory, riskAversion: 1, realisedVol: 500, vpin: 1, referenceMid: 500,
      }), 1)
      for (const quote of quotes()) {
        if (quote !== null) expect(Number.isSafeInteger(quote) && quote > 0).toBe(true)
      }
    }
  })
})

describe('order handling', () => {
  test('leaves orders alone, and keeps queue position, when the target is unchanged', () => {
    maker.advance(book, context(), 1)
    const before = maker.orderId('BID')
    maker.advance(book, context(), 2)
    expect(maker.orderId('BID')).toBe(before)
  })

  test('replaces both orders when the target moves a tick, leaving no strays', () => {
    maker.advance(book, context(), 1)
    const before = maker.orderId('BID')
    maker.advance(book, context({ referenceMid: MID + 1 }), 2)
    expect(maker.orderId('BID')).not.toBe(before)
    expect(restingSize()).toBe(2 * QUOTE_SIZE)
  })

  test('requotes a side after it is fully filled', () => {
    maker.advance(book, context(), 1)
    const { trades } = book.submit({ type: 'MARKET', side: 'ASK', size: QUOTE_SIZE, owner: 'NOISE' }, 2)
    expect(maker.recordTrade(trades[0]!)).toEqual({ side: 'BID', quotedMid: MID })
    expect(maker.quotePrice('BID')).toBeNull()
    maker.advance(book, context({ inventory: QUOTE_SIZE }), 2)
    expect(maker.quotePrice('BID')).not.toBeNull()
  })

  test('ignores trades between other participants', () => {
    wall(9_990, 10_010)
    const { trades } = book.submit({ type: 'MARKET', side: 'ASK', size: 10, owner: 'NOISE' }, 1)
    expect(maker.recordTrade(trades[0]!)).toBeNull()
  })

  test('slides a quote that would cross to just behind the touch', () => {
    wall(9_990, 9_995)
    maker.advance(book, context(), 1)
    expect(maker.quotePrice('BID')).toBe(9_994)
    expect(book.depth('ASK', 1)[0]!.totalSize).toBe(900)
  })

  test('never takes inventory past the cap on either strategy', () => {
    for (const strategy of ['NAIVE', 'AVELLANEDA_STOIKOV'] as const) {
      maker.advance(book, context({ strategy, inventory: INVENTORY_CAP }), 1)
      expect(maker.quotePrice('BID')).toBeNull()
      expect(maker.quotePrice('ASK')).not.toBeNull()
    }
    maker.advance(book, context({ inventory: INVENTORY_CAP - 120 }), 2)
    expect(book.order(maker.orderId('BID')!)?.remaining).toBe(120)
  })
})

describe('latency', () => {
  test('leaves the stale quote exposed until the message lands', () => {
    maker.advance(book, context(), 1)
    const stale = quotes()
    const moved = context({ referenceMid: MID + 20, latencySteps: 3 })
    for (const step of [2, 3, 4]) {
      maker.advance(book, moved, step)
      expect(quotes()).toEqual(stale)
    }
    maker.advance(book, moved, 5)
    expect(quotes()).toEqual(stale.map((price) => price! + 20))
    expect(restingSize()).toBe(2 * QUOTE_SIZE)
  })

  test('does not resend the same quote while it is in flight', () => {
    for (let step = 1; step <= 20; step++) maker.advance(book, context({ latencySteps: 5 }), step)
    const first = maker.orderId('BID')
    for (let step = 21; step <= 30; step++) maker.advance(book, context({ latencySteps: 5 }), step)
    expect(maker.orderId('BID')).toBe(first)
  })

  test('a shorter latency never lets an old message overwrite a newer one', () => {
    maker.advance(book, context({ referenceMid: MID - 30, latencySteps: 5 }), 1)
    for (let step = 2; step <= 9; step++) maker.advance(book, context(), step)
    expect(quotes()).toEqual([
      Math.floor(MID - NAIVE_HALF_SPREAD), Math.ceil(MID + NAIVE_HALF_SPREAD),
    ])
  })
})
