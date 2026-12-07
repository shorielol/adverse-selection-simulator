import { optimalSpread, reservationPrice, toxicityPenalty } from './avellaneda-stoikov.ts'
import { OrderBook } from './order-book.ts'
import type { Side, StrategyId, TradeExecution } from './types.ts'

export const QUOTE_SIZE = 500
/** Hard position limit in shares. It applies to both strategies. */
export const INVENTORY_CAP = 10_000
/** (T - t): a constant steady-state risk window instead of a closing bell. */
export const RISK_HORIZON_SECONDS = 10
/** Fill probability decay per tick from the mid. */
export const FILL_DECAY = 0.5

const MAX_HALF_SPREAD = 50
const MAX_SKEW = 100
const REFERENCE_RISK_AVERSION = 0.1
const REFERENCE_VOLATILITY = 1

/** The Avellaneda-Stoikov half-spread when flat in calm conditions, then never changed. */
export const NAIVE_HALF_SPREAD = optimalSpread({
  gamma: REFERENCE_RISK_AVERSION,
  sigma: REFERENCE_VOLATILITY,
  horizon: RISK_HORIZON_SECONDS,
  k: FILL_DECAY,
  penalty: 0,
}) / 2

export interface QuoteContext {
  readonly strategy: StrategyId
  readonly referenceMid: number
  /** Net position in shares. */
  readonly inventory: number
  readonly realisedVol: number
  readonly vpin: number
  readonly riskAversion: number
  readonly latencySteps: number
}

/** "Replace whatever I have on this side with this." A null price only cancels. */
interface QuoteMessage {
  readonly sequence: number
  readonly dueStep: number
  readonly side: Side
  readonly price: number | null
  readonly quotedMid: number
}

interface LiveQuote {
  readonly orderId: number
  readonly price: number
  readonly remaining: number
  /** The reference mid when the bot last chose, or chose to keep, this price. */
  readonly quotedMid: number
}

interface SideState {
  readonly live: LiveQuote | null
  readonly requested: number | null
  readonly landedSequence: number
}

export interface MakerFill {
  readonly side: Side
  readonly quotedMid: number
}

const SIDES: readonly Side[] = ['BID', 'ASK']
const EMPTY_SIDE: SideState = { live: null, requested: null, landedSequence: 0 }
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value))

export class MarketMaker {
  private sides: Readonly<Record<Side, SideState>> = { BID: EMPTY_SIDE, ASK: EMPTY_SIDE }
  private inFlight: readonly QuoteMessage[] = []
  private nextSequence = 1
  private reservation: number | null = null

  get reservationPrice(): number | null {
    return this.reservation
  }

  quotePrice(side: Side): number | null {
    return this.sides[side].live?.price ?? null
  }

  orderId(side: Side): number | null {
    return this.sides[side].live?.orderId ?? null
  }

  /** Updates the bot's view of its own order. Returns null if the trade was not its own. */
  recordTrade(trade: TradeExecution): MakerFill | null {
    if (trade.makerOwner !== 'MM') return null
    const side: Side = trade.aggressor === 'BID' ? 'ASK' : 'BID'
    const live = this.sides[side].live
    if (live?.orderId !== trade.makerOrderId) return null
    const remaining = live.remaining - trade.size
    this.update(side, { live: remaining > 0 ? { ...live, remaining } : null })
    return { side, quotedMid: live.quotedMid }
  }

  /** Decides on quotes at the end of a step, then lands every message that is due. */
  advance(book: OrderBook, context: QuoteContext, step: number): void {
    const target = this.targetQuotes(context)
    for (const side of SIDES) this.request(side, target[side], context, step)
    this.land(book, context, step)
  }

  private targetQuotes(context: QuoteContext): Record<Side, number | null> {
    const { centre, halfSpread } = this.centreAndWidth(context)
    const bid = Math.floor(centre - halfSpread)
    const ask = Math.ceil(centre + halfSpread)
    return {
      BID: bid > 0 && capacity('BID', context.inventory) > 0 ? bid : null,
      ASK: ask > 0 && capacity('ASK', context.inventory) > 0 ? ask : null,
    }
  }

  private centreAndWidth(context: QuoteContext): { centre: number; halfSpread: number } {
    const { strategy, referenceMid, inventory, realisedVol, vpin, riskAversion } = context
    if (strategy === 'NAIVE') {
      this.reservation = null
      return { centre: referenceMid, halfSpread: NAIVE_HALF_SPREAD }
    }
    const model = { gamma: riskAversion, sigma: realisedVol, horizon: RISK_HORIZON_SECONDS }
    const raw = reservationPrice({ ...model, mid: referenceMid, inventory: inventory / QUOTE_SIZE })
    const centre = referenceMid + clamp(raw - referenceMid, MAX_SKEW)
    const spread = optimalSpread({
      ...model, k: FILL_DECAY, penalty: toxicityPenalty(vpin, realisedVol),
    })
    this.reservation = centre
    return { centre, halfSpread: Math.min(MAX_HALF_SPREAD, spread / 2) }
  }

  private request(side: Side, price: number | null, context: QuoteContext, step: number): void {
    const { live, requested } = this.sides[side]
    const isPending = this.inFlight.some((message) => message.side === side)
    const isMissing = price !== null && live === null && !isPending
    if (price === requested && !isMissing) {
      if (live && !isPending) this.update(side, { live: { ...live, quotedMid: context.referenceMid } })
      return
    }
    this.update(side, { requested: price })
    this.inFlight = [...this.inFlight, {
      sequence: this.nextSequence++,
      dueStep: step + context.latencySteps,
      side,
      price,
      quotedMid: context.referenceMid,
    }]
  }

  /** Cancels first, then places, so the bot's new bid never meets its own old ask. */
  private land(book: OrderBook, context: QuoteContext, step: number): void {
    const due = this.inFlight.filter((message) => message.dueStep <= step)
    if (due.length === 0) return
    this.inFlight = this.inFlight.filter((message) => message.dueStep > step)

    const latest = SIDES.flatMap((side) => {
      const newest = due.filter((message) => message.side === side).at(-1)
      return newest && newest.sequence > this.sides[side].landedSequence ? [newest] : []
    })
    for (const { side, sequence } of latest) {
      const { live } = this.sides[side]
      if (live) book.submit({ type: 'CANCEL', orderId: live.orderId }, step)
      this.update(side, { live: null, landedSequence: sequence })
    }
    for (const message of latest) this.place(book, message, context.inventory, step)
  }

  private place(book: OrderBook, message: QuoteMessage, inventory: number, step: number): void {
    const size = Math.min(QUOTE_SIZE, capacity(message.side, inventory))
    if (message.price === null || size <= 0) return
    const price = behindTouch(book, message.side, message.price)
    const { orderId } = book.submit(
      { type: 'LIMIT', side: message.side, price, size, owner: 'MM', tif: 'POST_ONLY' }, step,
    )
    if (orderId === null) return
    this.update(message.side, {
      live: { orderId, price, remaining: size, quotedMid: message.quotedMid },
    })
  }

  private update(side: Side, change: Partial<SideState>): void {
    this.sides = { ...this.sides, [side]: { ...this.sides[side], ...change } }
  }
}

/** Shares the bot may still add on a side before it reaches the cap. */
function capacity(side: Side, inventory: number): number {
  return side === 'BID' ? INVENTORY_CAP - inventory : INVENTORY_CAP + inventory
}

function behindTouch(book: OrderBook, side: Side, price: number): number {
  const touch = side === 'BID' ? book.bestAsk() : book.bestBid()
  if (touch === null) return price
  return side === 'BID' ? Math.min(price, touch - 1) : Math.max(price, touch + 1)
}
