import { STEP_SECONDS, TICK_SIZE, type MMMetrics, type Side } from './types.ts'

/** Moves within this long of a fill count as adverse selection; later ones as carry. */
const ADVERSE_WINDOW_SECONDS = 5
export const ADVERSE_WINDOW_STEPS = Math.round(ADVERSE_WINDOW_SECONDS / STEP_SECONDS)
const SAMPLE_STEPS = Math.round(1 / STEP_SECONDS)
const MIN_SHARPE_SAMPLES = 30
const SECONDS_PER_HOUR = 3600
/** Relative variance below this is rounding error, not risk. */
const VARIANCE_EPSILON = 1e-12

export type LedgerMetrics = Omit<MMMetrics, 'bidQuote' | 'askQuote' | 'reservationPrice'>

/**
 * Books the bot's fills and splits its P&L. Amounts are held in tick-shares, where
 * every price is a multiple of half a tick, and only converted to dollars on output.
 *
 * total = spread capture + adverse selection + inventory carry, exactly.
 */
export class PnlLedger {
  private inventoryShares = 0
  private cash = 0
  private averageCost = 0
  private realised = 0
  private spreadCapture = 0
  private adverseSelection = 0
  private inventoryCarry = 0
  private volume = 0
  private lastMark: number

  /** Signed shares filled in each of the last ADVERSE_WINDOW_STEPS steps. */
  private readonly recentFills = new Float64Array(ADVERSE_WINDOW_STEPS)
  private recentShares = 0
  private steps = 0

  private sampleCount = 0
  private sampleMean = 0
  private sampleSquares = 0
  private lastSampledTotal = 0

  constructor(openMark: number) {
    this.lastMark = openMark
  }

  get inventory(): number {
    return this.inventoryShares
  }

  /** `quotedMid` is the reference mid the bot saw when it chose this price. */
  recordFill(side: Side, size: number, price: number, quotedMid: number): void {
    const signed = side === 'BID' ? size : -size
    this.spreadCapture += signed * (quotedMid - price)
    this.adverseSelection += signed * (this.lastMark - quotedMid)
    this.updateAverageCost(signed, price)
    this.cash -= signed * price
    this.inventoryShares += signed
    this.volume += size
    const slot = this.steps % ADVERSE_WINDOW_STEPS
    this.recentFills[slot] = this.recentFills[slot]! + signed
    this.recentShares += signed
  }

  /** Closes a step by moving the mark and ageing the recent fills. */
  mark(price: number): void {
    const change = price - this.lastMark
    this.adverseSelection += this.recentShares * change
    this.inventoryCarry += (this.inventoryShares - this.recentShares) * change
    this.lastMark = price

    this.steps++
    const expiring = this.steps % ADVERSE_WINDOW_STEPS
    this.recentShares -= this.recentFills[expiring]!
    this.recentFills[expiring] = 0
    if (this.steps % SAMPLE_STEPS === 0) this.sampleReturn()
  }

  metrics(): LedgerMetrics {
    const total = this.total()
    const dollars = (tickShares: number) => tickShares * TICK_SIZE
    return {
      inventory: this.inventoryShares,
      averageCost: this.averageCost,
      cash: dollars(this.cash),
      realisedPnl: dollars(this.realised),
      unrealisedPnl: dollars(this.inventoryShares * (this.lastMark - this.averageCost)),
      totalPnl: dollars(total),
      spreadCapture: dollars(this.spreadCapture),
      adverseSelection: dollars(this.adverseSelection),
      inventoryCarry: dollars(this.inventoryCarry),
      volume: this.volume,
      pnlPerShare: this.volume === 0 ? null : dollars(total) / this.volume,
      sharpe: this.sharpe(),
    }
  }

  private total(): number {
    return this.cash + this.inventoryShares * this.lastMark
  }

  private updateAverageCost(signed: number, price: number): void {
    const held = this.inventoryShares
    const next = held + signed
    const isReducing = held !== 0 && Math.sign(signed) !== Math.sign(held)
    if (!isReducing) {
      this.averageCost = (this.averageCost * held + price * signed) / next
      return
    }
    const closed = Math.min(Math.abs(signed), Math.abs(held)) * Math.sign(held)
    this.realised += closed * (price - this.averageCost)
    if (next === 0) this.averageCost = 0
    else if (Math.sign(next) !== Math.sign(held)) this.averageCost = price
  }

  /** Welford update on one-second changes in total P&L. */
  private sampleReturn(): void {
    const total = this.total()
    const change = total - this.lastSampledTotal
    this.lastSampledTotal = total
    this.sampleCount++
    const delta = change - this.sampleMean
    this.sampleMean += delta / this.sampleCount
    this.sampleSquares += delta * (change - this.sampleMean)
  }

  /** Mean over standard deviation of one-second P&L, scaled to a simulated hour. */
  private sharpe(): number | null {
    if (this.sampleCount < MIN_SHARPE_SAMPLES) return null
    const variance = this.sampleSquares / (this.sampleCount - 1)
    if (variance <= VARIANCE_EPSILON * (1 + this.sampleMean ** 2)) return null
    return (this.sampleMean / Math.sqrt(variance)) * Math.sqrt(SECONDS_PER_HOUR)
  }
}
