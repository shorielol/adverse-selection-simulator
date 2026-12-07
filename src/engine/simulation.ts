import { FairValue } from './fair-value.ts'
import { FlowGenerator } from './flow-generator.ts'
import { MarketMaker } from './market-maker.ts'
import { OrderBook } from './order-book.ts'
import { PnlLedger } from './pnl-ledger.ts'
import { OPEN_TICKS, sanitiseParams } from './presets.ts'
import { RandomStream } from './prng.ts'
import { RealisedVolatility, Vpin } from './signals.ts'
import type { MarketState, MMMetrics, Owner, SimulationParams } from './types.ts'

const DEPTH_LEVELS = 60
const IMBALANCE_LEVELS = 5
const VPIN_BUCKET_SHARES = 5_000
const VPIN_WINDOW_BUCKETS = 10
const BASIS_POINTS = 10_000

/** One row of the time-series chart. Prices in ticks, money in dollars. */
export interface HistoryPoint {
  readonly step: number
  readonly mid: number
  readonly fairValue: number
  readonly bidQuote: number | null
  readonly askQuote: number | null
  readonly inventory: number
  readonly totalPnl: number
  readonly spreadCapture: number
  readonly adverseSelection: number
  readonly inventoryCarry: number
}

/**
 * One self-contained session. The state after n steps depends only on the seed and
 * on which commands were issued at which steps, never on wall-clock time.
 */
export class Simulation {
  readonly seed: number
  private currentParams: SimulationParams
  private readonly book = new OrderBook()
  private readonly maker = new MarketMaker()
  private readonly flow: FlowGenerator
  private readonly value: FairValue
  private readonly volatility = new RealisedVolatility(OPEN_TICKS)
  private readonly vpin = new Vpin(VPIN_BUCKET_SHARES, VPIN_WINDOW_BUCKETS)
  private readonly ledger = new PnlLedger(OPEN_TICKS)
  private stepCount = 0
  private mid = OPEN_TICKS
  /** Mid without the bot's own orders, so its quotes cannot move its own signal. */
  private referenceMid = OPEN_TICKS

  constructor(seed: number, params: SimulationParams) {
    this.seed = seed
    this.currentParams = sanitiseParams(params)
    this.flow = new FlowGenerator(seed)
    this.value = new FairValue(new RandomStream(seed, 'fair-value'), OPEN_TICKS)
    this.flow.seedBook(this.book, OPEN_TICKS)
    this.quote()
    this.refreshMids()
  }

  get params(): SimulationParams {
    return this.currentParams
  }

  get inventory(): number {
    return this.ledger.inventory
  }

  setParams(params: SimulationParams): void {
    this.currentParams = sanitiseParams(params)
  }

  /** Moves the latent value at once. The public finds out through trades. */
  shock(fraction: number): void {
    this.value.shock(fraction)
  }

  step(): void {
    this.stepCount++
    const { volatility, regime, informedShare, arrivalRate } = this.currentParams
    this.value.advance(volatility, regime)

    const trades = this.flow.advance(this.book, {
      fairValue: this.value.ticks, mid: this.referenceMid, informedShare, arrivalRate,
      publicLearning: regime.publicLearning,
    }, this.stepCount)
    for (const trade of trades) {
      this.vpin.record(trade.aggressor, trade.size)
      const fill = this.maker.recordTrade(trade)
      if (fill) this.ledger.recordFill(fill.side, trade.size, trade.price, fill.quotedMid)
    }

    this.refreshMids()
    this.volatility.update(this.referenceMid)
    this.ledger.mark(this.referenceMid)
    this.quote()
    this.refreshMids()
  }

  market(): MarketState {
    const bestBid = this.book.bestBid()
    const bestAsk = this.book.bestAsk()
    const spreadTicks = bestBid === null || bestAsk === null ? null : bestAsk - bestBid
    return {
      step: this.stepCount,
      bestBid,
      bestAsk,
      mid: this.mid,
      referenceMid: this.referenceMid,
      fairValue: this.value.ticks,
      spreadTicks,
      spreadBps: spreadTicks === null ? null : (spreadTicks / this.mid) * BASIS_POINTS,
      imbalance: this.book.imbalance(IMBALANCE_LEVELS),
      realisedVol: this.volatility.value,
      vpin: this.vpin.value,
      bids: this.book.depth('BID', DEPTH_LEVELS),
      asks: this.book.depth('ASK', DEPTH_LEVELS),
    }
  }

  metrics(): MMMetrics {
    return {
      ...this.ledger.metrics(),
      bidQuote: this.maker.quotePrice('BID'),
      askQuote: this.maker.quotePrice('ASK'),
      reservationPrice: this.maker.reservationPrice,
    }
  }

  historyPoint(): HistoryPoint {
    const metrics = this.ledger.metrics()
    return {
      step: this.stepCount,
      mid: this.mid,
      fairValue: this.value.ticks,
      bidQuote: this.maker.quotePrice('BID'),
      askQuote: this.maker.quotePrice('ASK'),
      inventory: metrics.inventory,
      totalPnl: metrics.totalPnl,
      spreadCapture: metrics.spreadCapture,
      adverseSelection: metrics.adverseSelection,
      inventoryCarry: metrics.inventoryCarry,
    }
  }

  /** FNV-1a digest of everything visible, for reproducibility checks. */
  hash(): string {
    const text = JSON.stringify([this.market(), this.metrics()])
    let digest = 0x811c9dc5
    for (let i = 0; i < text.length; i++) {
      digest = Math.imul(digest ^ text.charCodeAt(i), 0x01000193)
    }
    return (digest >>> 0).toString(16).padStart(8, '0')
  }

  private quote(): void {
    const { strategy, riskAversion, latencySteps } = this.currentParams
    this.maker.advance(this.book, {
      strategy,
      riskAversion,
      referenceMid: this.referenceMid,
      inventory: this.ledger.inventory,
      realisedVol: this.volatility.value,
      vpin: this.vpin.value,
      // The opening quotes are already in the book when the session starts.
      latencySteps: this.stepCount === 0 ? 0 : latencySteps,
    }, this.stepCount)
  }

  private refreshMids(): void {
    this.mid = this.midOf() ?? this.mid
    this.referenceMid = this.midOf('MM') ?? this.referenceMid
  }

  /** null while either side is empty, in which case the last valid mid stands. */
  private midOf(exclude?: Owner): number | null {
    const bid = this.book.bestBid(exclude)
    const ask = this.book.bestAsk(exclude)
    return bid === null || ask === null ? null : (bid + ask) / 2
  }
}
