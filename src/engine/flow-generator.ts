import { OrderBook } from './order-book.ts'
import { RandomStream } from './prng.ts'
import { STEP_SECONDS, type Side, type TradeExecution } from './types.ts'

export interface FlowContext {
  /** Latent value in ticks. Informed traders use it; replenishers see a faint echo. */
  readonly fairValue: number
  /** Mid of everyone's orders except the bot's, in ticks. */
  readonly mid: number
  readonly informedShare: number
  /** Noise plus informed arrivals per second. */
  readonly arrivalRate: number
  /** Share of the gap to fair value that background quotes close each step. */
  readonly publicLearning: number
}

interface NoiseOrder {
  readonly side: Side
  readonly price: number
}

type Arrival = 'NOISE' | 'INFORMED' | 'REPLENISHER'

const SIDES: readonly Side[] = ['BID', 'ASK']

const NOISE_MARKET_PROBABILITY = 0.4
const NOISE_MEDIAN_SIZE = 150
const NOISE_MAX_SIZE = 1_500
const NOISE_MIN_OFFSET = 3
const NOISE_MEAN_EXTRA_OFFSET = 4
const NOISE_MEAN_LIFETIME_SECONDS = 8
const SEED_LIFETIME_STEPS = NOISE_MEAN_LIFETIME_SECONDS / STEP_SECONDS

const INFORMED_MEDIAN_SIZE = 300
const INFORMED_MAX_SIZE = 3_000
/** Informed orders grow by one base size for each extra stretch of mispricing this wide. */
const INFORMED_EDGE_SCALE_TICKS = 20

const BAND_NEAR = 5
const BAND_FAR = 25
/** Replenisher orders outside these distances from the anchor are pulled. */
const PULL_NEAR = 3
const PULL_FAR = 30
const REPLENISH_RATE = 30
const MIN_BAND_LEVELS = 10
/** Once public news moves the anchor this far, both band edges are reposted at once. */
const NEWS_TICKS = 1

const SIZE_DISPERSION = 0.7
const SIZE_ROUNDING = 10

const targetDepth = (offset: number) => 300 + 40 * offset
const outward = (side: Side) => (side === 'BID' ? -1 : 1)
const nearestTick = (side: Side, price: number) =>
  side === 'BID' ? Math.floor(price) : Math.ceil(price)

/** The three background participant classes, each with its own random stream. */
export class FlowGenerator {
  private readonly noise: RandomStream
  private readonly informed: RandomStream
  private readonly replenisher: RandomStream
  private readonly arrivals: RandomStream
  private readonly expiries = new Map<number, number[]>()
  private readonly restingNoise = new Map<number, NoiseOrder>()
  /** Replenisher order id by price. One order per side and price. */
  private readonly band: Record<Side, Map<number, number>> = { BID: new Map(), ASK: new Map() }

  constructor(seed: number) {
    this.noise = new RandomStream(seed, 'noise')
    this.informed = new RandomStream(seed, 'informed')
    this.replenisher = new RandomStream(seed, 'replenisher')
    this.arrivals = new RandomStream(seed, 'arrivals')
  }

  seedBook(book: OrderBook, mid: number): void {
    for (const side of SIDES) {
      const inner = nearestTick(side, mid) + outward(side) * NOISE_MIN_OFFSET
      for (let i = 0; i < BAND_NEAR - NOISE_MIN_OFFSET; i++) {
        this.restNoise(book, side, inner + outward(side) * i, 2 * NOISE_MEDIAN_SIZE, 0, SEED_LIFETIME_STEPS)
      }
      this.fillBand(book, side, mid, 0)
    }
  }

  /** Runs one step of arrivals and returns every trade they caused. */
  advance(book: OrderBook, context: FlowContext, step: number): TradeExecution[] {
    this.expireNoise(book, step)
    const anchor = this.publicAnchor(context)
    const trades: TradeExecution[] = []
    for (const arrival of this.drawArrivals(context)) {
      if (arrival === 'NOISE') trades.push(...this.noiseArrival(book, context.mid, step))
      else if (arrival === 'INFORMED') trades.push(...this.informedArrival(book, context.fairValue, step))
      else this.replenisherArrival(book, anchor, step)
    }
    this.pullStaleNoise(book, anchor, step)
    const isNews = Math.abs(anchor - context.mid) >= NEWS_TICKS
    for (const side of SIDES) this.pruneBand(book, side, anchor, step)
    for (const side of SIDES) {
      if (isNews) this.topUp(book, side, anchor, BAND_NEAR, 1, step)
      if (this.band[side].size < MIN_BAND_LEVELS) this.fillBand(book, side, anchor, step)
    }
    return trades
  }

  /** Where uninformed liquidity thinks value is, given what has become public. */
  private publicAnchor({ fairValue, mid, publicLearning }: FlowContext): number {
    return mid + publicLearning * (fairValue - mid)
  }

  /** Independent Poisson counts per class, in a random order within the step. */
  private drawArrivals({ arrivalRate, informedShare }: FlowContext): Arrival[] {
    const perStep = arrivalRate * STEP_SECONDS
    const list: Arrival[] = [
      ...Array<Arrival>(this.informed.poisson(perStep * informedShare)).fill('INFORMED'),
      ...Array<Arrival>(this.noise.poisson(perStep * (1 - informedShare))).fill('NOISE'),
      ...Array<Arrival>(this.replenisher.poisson(REPLENISH_RATE * STEP_SECONDS)).fill('REPLENISHER'),
    ]
    for (let i = list.length - 1; i > 0; i--) {
      const j = this.arrivals.integer(0, i)
      const held = list[i]!
      list[i] = list[j]!
      list[j] = held
    }
    return list
  }

  private noiseArrival(book: OrderBook, mid: number, step: number): readonly TradeExecution[] {
    const side: Side = this.noise.next() < 0.5 ? 'BID' : 'ASK'
    const isMarket = this.noise.next() < NOISE_MARKET_PROBABILITY
    const size = drawSize(this.noise, NOISE_MEDIAN_SIZE, NOISE_MAX_SIZE)
    const offset = NOISE_MIN_OFFSET + Math.floor(this.noise.exponential(NOISE_MEAN_EXTRA_OFFSET))
    const lifetime = this.noise.exponential(NOISE_MEAN_LIFETIME_SECONDS / STEP_SECONDS)
    if (isMarket) return book.submit({ type: 'MARKET', side, size, owner: 'NOISE' }, step).trades

    const price = passivePrice(book, side, nearestTick(side, mid) + outward(side) * offset)
    this.restNoise(book, side, price, size, step, 1 + Math.ceil(lifetime))
    return []
  }

  /** Trades only when value is beyond the touch, and never at a price worse than value. */
  private informedArrival(
    book: OrderBook, fairValue: number, step: number,
  ): readonly TradeExecution[] {
    const baseSize = drawSize(this.informed, INFORMED_MEDIAN_SIZE, INFORMED_MAX_SIZE)
    const ask = book.bestAsk()
    const bid = book.bestBid()
    let side: Side
    let edge: number
    if (ask !== null && fairValue > ask) {
      side = 'BID'
      edge = fairValue - ask
    } else if (bid !== null && fairValue < bid) {
      side = 'ASK'
      edge = bid - fairValue
    } else {
      return []
    }
    const price = side === 'BID' ? Math.ceil(fairValue) - 1 : Math.floor(fairValue) + 1
    const scaled = baseSize * (1 + edge / INFORMED_EDGE_SCALE_TICKS)
    const size = Math.min(INFORMED_MAX_SIZE, Math.round(scaled))
    return book.submit({ type: 'LIMIT', side, price, size, owner: 'INFORMED', tif: 'IOC' }, step).trades
  }

  private replenisherArrival(book: OrderBook, anchor: number, step: number): void {
    const side: Side = this.replenisher.next() < 0.5 ? 'BID' : 'ASK'
    const offset = this.replenisher.integer(BAND_NEAR, BAND_FAR)
    const scale = 0.5 + this.replenisher.next()
    this.topUp(book, side, anchor, offset, scale, step)
  }

  private fillBand(book: OrderBook, side: Side, anchor: number, step: number): void {
    for (let offset = BAND_NEAR; offset <= BAND_FAR; offset++) {
      this.topUp(book, side, anchor, offset, 1, step)
    }
  }

  private topUp(
    book: OrderBook, side: Side, anchor: number, offset: number, scale: number, step: number,
  ): void {
    const size = Math.round((targetDepth(offset) * scale) / SIZE_ROUNDING) * SIZE_ROUNDING
    const price = passivePrice(book, side, nearestTick(side, anchor) + outward(side) * offset)
    const existing = this.band[side].get(price)
    if (existing !== undefined) {
      const remaining = book.order(existing)?.remaining ?? 0
      if (remaining >= size / 2) return
      book.submit({ type: 'CANCEL', orderId: existing }, step)
    }
    const { orderId } = book.submit(
      { type: 'LIMIT', side, price, size, owner: 'REPLENISHER', tif: 'GTC' }, step,
    )
    if (orderId !== null) this.band[side].set(price, orderId)
  }

  private pruneBand(book: OrderBook, side: Side, anchor: number, step: number): void {
    for (const [price, orderId] of this.band[side]) {
      const distance = outward(side) * (price - anchor)
      const isLive = book.order(orderId) !== undefined
      if (isLive && distance >= PULL_NEAR && distance <= PULL_FAR) continue
      if (isLive) book.submit({ type: 'CANCEL', orderId }, step)
      this.band[side].delete(price)
    }
  }

  private restNoise(
    book: OrderBook, side: Side, price: number, size: number, step: number, lifetime: number,
  ): void {
    const { orderId } = book.submit(
      { type: 'LIMIT', side, price, size, owner: 'NOISE', tif: 'GTC' }, step,
    )
    if (orderId === null) return
    this.restingNoise.set(orderId, { side, price })
    const expiry = step + lifetime
    const due = this.expiries.get(expiry)
    if (due) due.push(orderId)
    else this.expiries.set(expiry, [orderId])
  }

  private expireNoise(book: OrderBook, step: number): void {
    for (const orderId of this.expiries.get(step) ?? []) {
      book.submit({ type: 'CANCEL', orderId }, step)
      this.restingNoise.delete(orderId)
    }
    this.expiries.delete(step)
  }

  /** Noise traders withdraw orders that public news has put on the wrong side of value. */
  private pullStaleNoise(book: OrderBook, anchor: number, step: number): void {
    for (const [orderId, { side, price }] of this.restingNoise) {
      if (outward(side) * (price - anchor) >= 0) continue
      book.submit({ type: 'CANCEL', orderId }, step)
      this.restingNoise.delete(orderId)
    }
  }
}

/** Moves a price behind the opposite touch so that it rests instead of trading. */
function passivePrice(book: OrderBook, side: Side, price: number): number {
  const touch = side === 'BID' ? book.bestAsk() : book.bestBid()
  if (touch === null) return Math.max(1, price)
  return Math.max(1, side === 'BID' ? Math.min(price, touch - 1) : Math.max(price, touch + 1))
}

/** Log-normal order size, rounded to ten shares. */
function drawSize(random: RandomStream, median: number, max: number): number {
  const raw = median * Math.exp(SIZE_DISPERSION * random.normal())
  const rounded = Math.round(raw / SIZE_ROUNDING) * SIZE_ROUNDING
  return Math.min(max, Math.max(SIZE_ROUNDING, rounded))
}
