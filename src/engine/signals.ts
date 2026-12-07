import { STEP_SECONDS, type Side } from './types.ts'

/** Sampling once a second keeps bid-ask bounce from dominating the estimate. */
const SAMPLE_STEPS = Math.round(1 / STEP_SECONDS)
const HALF_LIFE_SAMPLES = 20
const DECAY = 0.5 ** (1 / HALF_LIFE_SAMPLES)
const INITIAL_VOLATILITY = 1
const MIN_VOLATILITY = 0.1

/** Exponentially weighted realised volatility, in ticks per square-root second. */
export class RealisedVolatility {
  private variance = INITIAL_VOLATILITY ** 2
  private lastSample: number
  private steps = 0

  constructor(openTicks: number) {
    this.lastSample = openTicks
  }

  get value(): number {
    return Math.max(MIN_VOLATILITY, Math.sqrt(this.variance))
  }

  update(price: number): void {
    this.steps++
    if (this.steps % SAMPLE_STEPS !== 0) return
    const change = price - this.lastSample
    this.variance = DECAY * this.variance + (1 - DECAY) * change * change
    this.lastSample = price
  }
}

/**
 * Volume-synchronised order flow imbalance: mean |buys - sells| / volume over the
 * last complete buckets. The engine knows each trade's sign, so none is inferred.
 */
export class Vpin {
  private readonly bucketSize: number
  private readonly window: number
  private imbalances: readonly number[] = []
  private buys = 0
  private sells = 0

  constructor(bucketSize: number, window: number) {
    this.bucketSize = bucketSize
    this.window = window
  }

  get value(): number {
    if (this.imbalances.length === 0) return 0
    return this.imbalances.reduce((sum, x) => sum + x, 0) / this.imbalances.length
  }

  record(aggressor: Side, size: number): void {
    let left = size
    while (left > 0) {
      const part = Math.min(left, this.bucketSize - this.buys - this.sells)
      if (aggressor === 'BID') this.buys += part
      else this.sells += part
      left -= part
      if (this.buys + this.sells === this.bucketSize) this.closeBucket()
    }
  }

  private closeBucket(): void {
    const imbalance = Math.abs(this.buys - this.sells) / this.bucketSize
    this.imbalances = [...this.imbalances, imbalance].slice(-this.window)
    this.buys = 0
    this.sells = 0
  }
}
