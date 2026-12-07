import { beforeEach, describe, expect, test } from 'vitest'
import { OrderBook } from './order-book.ts'
import { RandomStream } from './prng.ts'
import type { Owner, Side, TimeInForce } from './types.ts'

let book: OrderBook

const limit = (
  side: Side, price: number, size: number, owner: Owner = 'NOISE', tif: TimeInForce = 'GTC',
) => book.submit({ type: 'LIMIT', side, price, size, owner, tif }, 0)
const market = (side: Side, size: number, owner: Owner = 'NOISE') =>
  book.submit({ type: 'MARKET', side, size, owner }, 0)
const fills = (result: ReturnType<typeof market>) =>
  result.trades.map((t) => [t.makerOrderId, t.price, t.size])

beforeEach(() => {
  book = new OrderBook()
})

describe('resting orders', () => {
  test('sorts bids descending and asks ascending', () => {
    for (const p of [98, 99, 97]) limit('BID', p, 10)
    for (const p of [102, 101, 103]) limit('ASK', p, 10)
    expect(book.depth('BID', 10).map((l) => l.price)).toEqual([99, 98, 97])
    expect(book.depth('ASK', 10).map((l) => l.price)).toEqual([101, 102, 103])
    expect([book.bestBid(), book.bestAsk()]).toEqual([99, 101])
  })

  test('aggregates a level and separates the market maker size', () => {
    limit('BID', 99, 10)
    limit('BID', 99, 25, 'MM')
    expect(book.depth('BID', 1)).toEqual([
      { price: 99, totalSize: 35, mmSize: 25, orderCount: 2 },
    ])
  })

  test('finds the best price while ignoring one owner', () => {
    limit('BID', 99, 10, 'MM')
    limit('BID', 97, 10)
    limit('ASK', 101, 10, 'MM')
    limit('ASK', 101, 10)
    expect(book.bestBid('MM')).toBe(97)
    expect(book.bestAsk('MM')).toBe(101)
  })
})

describe('matching', () => {
  test('fills the earliest order first within a level', () => {
    const first = limit('ASK', 101, 10).orderId
    const second = limit('ASK', 101, 10).orderId
    expect(fills(market('BID', 15))).toEqual([[first, 101, 10], [second, 101, 5]])
    expect(book.order(second!)?.remaining).toBe(5)
  })

  test('keeps queue position after a partial fill', () => {
    const first = limit('ASK', 101, 10).orderId
    limit('ASK', 101, 10)
    market('BID', 4)
    expect(fills(market('BID', 3))).toEqual([[first, 101, 3]])
  })

  test('sweeps through levels at the resting prices, best first', () => {
    const far = limit('ASK', 103, 10).orderId
    const near = limit('ASK', 101, 10).orderId
    const result = market('BID', 15)
    expect(fills(result)).toEqual([[near, 101, 10], [far, 103, 5]])
    expect(result).toMatchObject({ status: 'FILLED', filled: 15, unfilled: 0 })
    expect(book.bestAsk()).toBe(103)
  })

  test('records who traded and which side was aggressive', () => {
    limit('BID', 99, 10, 'MM')
    expect(market('ASK', 5, 'INFORMED').trades[0]).toMatchObject({
      aggressor: 'ASK', makerOwner: 'MM', takerOwner: 'INFORMED', price: 99, size: 5,
    })
  })

  test('rests the remainder of a crossing limit order at its own price', () => {
    limit('ASK', 101, 10)
    limit('ASK', 103, 10)
    const result = limit('BID', 102, 25)
    expect(result).toMatchObject({ status: 'RESTING', filled: 10, unfilled: 15 })
    expect([book.bestBid(), book.bestAsk()]).toEqual([102, 103])
  })

  test('discards the remainder of an immediate-or-cancel order', () => {
    limit('ASK', 101, 10)
    const result = limit('BID', 102, 25, 'INFORMED', 'IOC')
    expect(result).toMatchObject({ status: 'EXPIRED', filled: 10, unfilled: 15 })
    expect(book.bestBid()).toBeNull()
  })

  test('rejects a post-only order that would trade', () => {
    limit('ASK', 101, 10)
    expect(limit('BID', 101, 5, 'MM', 'POST_ONLY').status).toBe('REJECTED')
    expect(limit('BID', 100, 5, 'MM', 'POST_ONLY').status).toBe('RESTING')
    expect(book.depth('ASK', 1)[0]?.totalSize).toBe(10)
  })

  test('reports the unfilled part of a market order when the side runs out', () => {
    limit('ASK', 101, 10)
    expect(market('BID', 30)).toMatchObject({ status: 'EXPIRED', filled: 10, unfilled: 20 })
    expect(market('BID', 30)).toMatchObject({ status: 'EXPIRED', filled: 0, unfilled: 30 })
    expect(book.bestAsk()).toBeNull()
  })
})

describe('cancelling', () => {
  test('removes an order from the middle of a queue', () => {
    const a = limit('ASK', 101, 10).orderId!
    const b = limit('ASK', 101, 10).orderId!
    const c = limit('ASK', 101, 10).orderId!
    expect(book.submit({ type: 'CANCEL', orderId: b }, 0)).toMatchObject({
      status: 'CANCELLED', unfilled: 10,
    })
    expect(fills(market('BID', 20)).map((f) => f[0])).toEqual([a, c])
  })

  test('removes a level once it is empty', () => {
    const id = limit('ASK', 101, 10).orderId!
    limit('ASK', 105, 10)
    book.submit({ type: 'CANCEL', orderId: id }, 0)
    expect(book.bestAsk()).toBe(105)
  })

  test('rejects an unknown or already filled order', () => {
    const id = limit('ASK', 101, 10).orderId!
    market('BID', 10)
    expect(book.submit({ type: 'CANCEL', orderId: id }, 0).status).toBe('REJECTED')
    expect(book.submit({ type: 'CANCEL', orderId: 999 }, 0).status).toBe('REJECTED')
  })
})

describe('validation and edge cases', () => {
  test.each([0, -5, 1.5, NaN, Infinity])('rejects a size of %d', (size) => {
    expect(limit('BID', 99, size).status).toBe('REJECTED')
    expect(market('BID', size).status).toBe('REJECTED')
  })

  test.each([0, -1, 99.5, NaN])('rejects a price of %d', (price) => {
    expect(limit('BID', price, 10).status).toBe('REJECTED')
  })

  test('measures imbalance over the top levels and is zero when empty', () => {
    expect(book.imbalance(5)).toBe(0)
    limit('BID', 99, 30)
    expect(book.imbalance(5)).toBe(1)
    limit('ASK', 101, 10)
    limit('ASK', 102, 500)
    expect(book.imbalance(1)).toBe(0.5)
  })
})

/** Deliberately slow book: one flat array, re-sorted for every match. */
class ReferenceBook {
  orders: { id: number; side: Side; price: number; left: number }[] = []

  submit(id: number, side: Side, price: number | null, size: number, rest: boolean) {
    const trades: number[][] = []
    const better = (a: { price: number; id: number }, b: { price: number; id: number }) =>
      (side === 'BID' ? a.price - b.price : b.price - a.price) || a.id - b.id
    let left = size
    for (const maker of this.orders.filter((o) => o.side !== side).sort(better)) {
      const crosses = price === null || (side === 'BID' ? maker.price <= price : maker.price >= price)
      if (left === 0 || !crosses) break
      const traded = Math.min(left, maker.left)
      maker.left -= traded
      left -= traded
      trades.push([maker.id, maker.price, traded])
    }
    this.orders = this.orders.filter((o) => o.left > 0)
    if (rest && left > 0 && price !== null) this.orders.push({ id, side, price, left })
    return trades
  }

  levels(side: Side) {
    const sums = new Map<number, number>()
    for (const o of this.orders) {
      if (o.side === side) sums.set(o.price, (sums.get(o.price) ?? 0) + o.left)
    }
    return [...sums].sort((a, b) => (side === 'BID' ? b[0] - a[0] : a[0] - b[0]))
  }
}

test('agrees with a brute-force book over 20,000 random operations', () => {
  const rng = new RandomStream(11, 'fuzz')
  const reference = new ReferenceBook()
  let submitted = 0
  let cancelled = 0
  let traded = 0
  let discarded = 0
  for (let i = 0; i < 20_000; i++) {
    const roll = rng.next()
    const side: Side = rng.next() < 0.5 ? 'BID' : 'ASK'
    const size = rng.integer(1, 40)
    if (roll < 0.25 && reference.orders.length > 0) {
      const target = reference.orders[rng.integer(0, reference.orders.length - 1)]!
      cancelled += target.left
      reference.orders = reference.orders.filter((o) => o !== target)
      expect(book.submit({ type: 'CANCEL', orderId: target.id }, i).status).toBe('CANCELLED')
    } else {
      const isMarket = roll > 0.85
      const tif: TimeInForce = roll > 0.75 ? 'IOC' : 'GTC'
      const price = rng.integer(90, 110)
      const result = isMarket
        ? book.submit({ type: 'MARKET', side, size, owner: 'NOISE' }, i)
        : book.submit({ type: 'LIMIT', side, price, size, owner: 'NOISE', tif }, i)
      const expected = reference.submit(
        result.orderId!, side, isMarket ? null : price, size, !isMarket && tif === 'GTC',
      )
      expect(fills(result)).toEqual(expected)
      submitted += size
      traded += result.filled
      if (result.status === 'EXPIRED') discarded += result.unfilled
    }
    const bid = book.bestBid()
    const ask = book.bestAsk()
    if (bid !== null && ask !== null) expect(bid).toBeLessThan(ask)
    if (i % 50 === 0) {
      for (const s of ['BID', 'ASK'] as const) {
        expect(book.depth(s, 100).map((l) => [l.price, l.totalSize])).toEqual(reference.levels(s))
      }
    }
  }
  const resting = reference.orders.reduce((sum, o) => sum + o.left, 0)
  expect(submitted).toBe(2 * traded + discarded + cancelled + resting)
})
