/**
 * Avellaneda and Stoikov (2008) quoting, in ticks and seconds.
 * Inventory is counted in clips (multiples of the quote size), volatility in ticks
 * per square-root second, and the horizon (T - t) is a constant risk window.
 */

/** VPIN that balanced flow shows by chance with these trade and bucket sizes. */
const VPIN_BASELINE = 0.25
/** Ticks of extra spread per unit of volatility when flow is fully one-sided. */
const TOXICITY_WEIGHT = 4

export interface ReservationInput {
  readonly mid: number
  readonly inventory: number
  readonly gamma: number
  readonly sigma: number
  readonly horizon: number
}

export interface SpreadInput {
  readonly gamma: number
  readonly sigma: number
  readonly horizon: number
  /** How quickly fill probability decays with distance from the mid, per tick. */
  readonly k: number
  readonly penalty: number
}

/** r = s - q * gamma * sigma^2 * (T - t) */
export function reservationPrice(input: ReservationInput): number {
  const { mid, inventory, gamma, sigma, horizon } = input
  return mid - inventory * gamma * sigma * sigma * horizon
}

/** Total spread: gamma * sigma^2 * (T - t) + (2 / gamma) * ln(1 + gamma / k) + penalty */
export function optimalSpread(input: SpreadInput): number {
  const { gamma, sigma, horizon, k, penalty } = input
  const fillTerm = gamma === 0 ? 2 / k : (2 / gamma) * Math.log1p(gamma / k)
  return gamma * sigma * sigma * horizon + fillTerm + penalty
}

export function toxicityPenalty(vpin: number, sigma: number): number {
  const excess = Math.max(0, vpin - VPIN_BASELINE) / (1 - VPIN_BASELINE)
  return TOXICITY_WEIGHT * sigma * excess
}
