import type {
  LimitRequest, MarketRequest, Order, OrderRequest, Owner, PriceLevel, Side, SubmitResult,
  SubmitStatus, TradeExecution,
} from './types.ts'

/**
 * Internals are mutated in place because this is the hot path. Nothing mutable
 * leaves the class: callers get fresh results, levels and order copies.
 */
interface RestingOrder {
  readonly id: number
  readonly side: Side
  readonly price: number
  readonly size: number
  readonly owner: Owner
  readonly step: number
  readonly sequence: number
  readonly level: Level
  remaining: number
  previous: RestingOrder | null
  next: RestingOrder | null
}

/** One price with its FIFO queue, held as a doubly linked list for O(1) cancels. */
interface Level {
  readonly price: number
  head: RestingOrder | null
  tail: RestingOrder | null
  totalSize: number
  mmSize: number
  orderCount: number
}

const isPositiveInteger = (value: number) => Number.isSafeInteger(value) && value > 0
export const oppositeSide = (side: Side): Side => (side === 'BID' ? 'ASK' : 'BID')

export class OrderBook {
  /** Best price first on both sides. */
  private readonly levels: Record<Side, Level[]> = { BID: [], ASK: [] }
  private readonly orders = new Map<number, RestingOrder>()
  private nextOrderId = 1
  private nextTradeId = 1
  private nextSequence = 1

  submit(request: OrderRequest, step: number): SubmitResult {
    if (request.type === 'CANCEL') return this.cancel(request.orderId)
    if (!this.isValid(request)) return result('REJECTED', null, 0, 0, [])
    if (request.type === 'LIMIT' && request.tif === 'POST_ONLY' && this.wouldTrade(request)) {
      return result('REJECTED', null, 0, request.size, [])
    }

    const orderId = this.nextOrderId++
    const trades = this.match(orderId, request, step)
    const filled = trades.reduce((sum, trade) => sum + trade.size, 0)
    const unfilled = request.size - filled
    if (unfilled === 0) return result('FILLED', orderId, filled, 0, trades)
    if (request.type === 'MARKET' || request.tif === 'IOC') {
      return result('EXPIRED', orderId, filled, unfilled, trades)
    }
    this.rest(orderId, request, unfilled, step)
    return result('RESTING', orderId, filled, unfilled, trades)
  }

  /** Best bid in ticks, optionally ignoring one owner's orders. */
  bestBid(exclude?: Owner): number | null {
    return this.best('BID', exclude)
  }

  bestAsk(exclude?: Owner): number | null {
    return this.best('ASK', exclude)
  }

  depth(side: Side, count: number): PriceLevel[] {
    return this.levels[side].slice(0, count).map((level) => ({
      price: level.price,
      totalSize: level.totalSize,
      mmSize: level.mmSize,
      orderCount: level.orderCount,
    }))
  }

  levelCount(side: Side): number {
    return this.levels[side].length
  }

  sizeAt(side: Side, price: number): number {
    const level = this.levels[side][this.findIndex(side, price)]
    return level?.price === price ? level.totalSize : 0
  }

  /** (bid size - ask size) / total over the top levels. Zero for an empty book. */
  imbalance(count: number): number {
    const bid = this.topSize('BID', count)
    const ask = this.topSize('ASK', count)
    return bid + ask === 0 ? 0 : (bid - ask) / (bid + ask)
  }

  order(id: number): Order | undefined {
    const found = this.orders.get(id)
    if (!found) return undefined
    const { side, price, size, remaining, owner, step, sequence } = found
    return { id, side, price, size, remaining, owner, step, sequence }
  }

  private isValid(request: LimitRequest | MarketRequest): boolean {
    return (
      isPositiveInteger(request.size) &&
      (request.type === 'MARKET' || isPositiveInteger(request.price))
    )
  }

  private wouldTrade(request: LimitRequest): boolean {
    const touch = this.best(oppositeSide(request.side))
    return touch !== null && crosses(request.side, request.price, touch)
  }

  private match(
    takerOrderId: number, request: LimitRequest | MarketRequest, step: number,
  ): TradeExecution[] {
    const trades: TradeExecution[] = []
    const opposite = this.levels[oppositeSide(request.side)]
    let remaining = request.size
    while (remaining > 0) {
      const level = opposite[0]
      const maker = level?.head
      if (!level || !maker) break
      if (request.type === 'LIMIT' && !crosses(request.side, request.price, level.price)) break

      const size = Math.min(remaining, maker.remaining)
      trades.push({
        id: this.nextTradeId++,
        step,
        price: level.price,
        size,
        aggressor: request.side,
        makerOrderId: maker.id,
        takerOrderId,
        makerOwner: maker.owner,
        takerOwner: request.owner,
      })
      remaining -= size
      this.reduce(maker, size)
    }
    return trades
  }

  private reduce(order: RestingOrder, size: number): void {
    order.remaining -= size
    order.level.totalSize -= size
    if (order.owner === 'MM') order.level.mmSize -= size
    if (order.remaining === 0) this.unlink(order)
  }

  private cancel(orderId: number): SubmitResult {
    const order = this.orders.get(orderId)
    if (!order) return result('REJECTED', null, 0, 0, [])
    const unfilled = order.remaining
    this.reduce(order, unfilled)
    return result('CANCELLED', orderId, 0, unfilled, [])
  }

  private unlink(order: RestingOrder): void {
    const { level } = order
    if (order.previous) order.previous.next = order.next
    else level.head = order.next
    if (order.next) order.next.previous = order.previous
    else level.tail = order.previous
    level.orderCount--
    this.orders.delete(order.id)
    if (level.orderCount === 0) {
      this.levels[order.side].splice(this.findIndex(order.side, level.price), 1)
    }
  }

  private rest(id: number, request: LimitRequest, remaining: number, step: number): void {
    const level = this.levelFor(request.side, request.price)
    const order: RestingOrder = {
      id,
      side: request.side,
      price: request.price,
      size: request.size,
      owner: request.owner,
      step,
      sequence: this.nextSequence++,
      level,
      remaining,
      previous: level.tail,
      next: null,
    }
    if (level.tail) level.tail.next = order
    else level.head = order
    level.tail = order
    level.totalSize += remaining
    if (order.owner === 'MM') level.mmSize += remaining
    level.orderCount++
    this.orders.set(id, order)
  }

  private levelFor(side: Side, price: number): Level {
    const index = this.findIndex(side, price)
    const existing = this.levels[side][index]
    if (existing?.price === price) return existing
    const level: Level = {
      price, head: null, tail: null, totalSize: 0, mmSize: 0, orderCount: 0,
    }
    this.levels[side].splice(index, 0, level)
    return level
  }

  /** Binary search for the level at a price, or where it would be inserted. */
  private findIndex(side: Side, price: number): number {
    const levels = this.levels[side]
    let low = 0
    let high = levels.length
    while (low < high) {
      const middle = (low + high) >>> 1
      const candidate = levels[middle]!.price
      const isBetter = side === 'BID' ? candidate > price : candidate < price
      if (isBetter) low = middle + 1
      else high = middle
    }
    return low
  }

  private best(side: Side, exclude?: Owner): number | null {
    for (const level of this.levels[side]) {
      if (exclude === undefined || hasOtherOwner(level, exclude)) return level.price
    }
    return null
  }

  private topSize(side: Side, count: number): number {
    const levels = this.levels[side]
    let total = 0
    for (let i = 0; i < Math.min(count, levels.length); i++) total += levels[i]!.totalSize
    return total
  }
}

/** True when an order on `side` limited at `price` can trade against `touch`. */
function crosses(side: Side, price: number, touch: number): boolean {
  return side === 'BID' ? price >= touch : price <= touch
}

function hasOtherOwner(level: Level, exclude: Owner): boolean {
  for (let order = level.head; order; order = order.next) {
    if (order.owner !== exclude) return true
  }
  return false
}

function result(
  status: SubmitStatus, orderId: number | null, filled: number, unfilled: number,
  trades: readonly TradeExecution[],
): SubmitResult {
  return { status, orderId, filled, unfilled, trades }
}
