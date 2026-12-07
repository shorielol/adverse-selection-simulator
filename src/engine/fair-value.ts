import type { RandomStream } from './prng.ts'
import { STEP_SECONDS, type FairValueRegime } from './types.ts'

const SQRT_STEP = Math.sqrt(STEP_SECONDS)
const SECONDS_PER_MINUTE = 60
/** Keeps the whole quoting band at positive prices, whatever the user does. */
const MIN_TICKS = 500
const MAX_TICKS = 1_000_000

const clamp = (ticks: number) => Math.min(MAX_TICKS, Math.max(MIN_TICKS, ticks))

/** The latent value V. Only informed traders observe it. */
export class FairValue {
  private readonly random: RandomStream
  private readonly open: number
  private current: number

  constructor(random: RandomStream, openTicks: number) {
    this.random = random
    this.open = openTicks
    this.current = openTicks
  }

  get ticks(): number {
    return this.current
  }

  /** Always consumes the same draws, so a parameter change never shifts later noise. */
  advance(volatility: number, regime: FairValueRegime): void {
    const diffusion = volatility * SQRT_STEP * this.random.normal()
    const jumpRoll = this.random.next()
    const directionRoll = this.random.next()
    const jumpSize = this.random.exponential(1) * regime.jumpTicks

    const jumpProbability = (regime.jumpsPerMinute / SECONDS_PER_MINUTE) * STEP_SECONDS
    const direction = directionRoll < regime.downJumpProbability ? -1 : 1
    const jump = jumpRoll < jumpProbability ? direction * jumpSize : 0
    const reversion = regime.meanReversion * (this.open - this.current) * STEP_SECONDS
    this.current = clamp(
      this.current + regime.drift * STEP_SECONDS + reversion + diffusion + jump,
    )
  }

  shock(fraction: number): void {
    this.current = clamp(this.current * (1 + fraction))
  }
}
