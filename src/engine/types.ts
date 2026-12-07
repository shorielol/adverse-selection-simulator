/** Prices are integer ticks and sizes are integer shares throughout the engine. */

export const TICK_SIZE = 0.01
export const STEP_SECONDS = 0.1

export type Side = 'BID' | 'ASK'
export type Owner = 'MM' | 'NOISE' | 'INFORMED' | 'REPLENISHER'
export type TimeInForce = 'GTC' | 'IOC' | 'POST_ONLY'
export type StrategyId = 'NAIVE' | 'AVELLANEDA_STOIKOV'

export interface LimitRequest {
  readonly type: 'LIMIT'
  readonly side: Side
  readonly price: number
  readonly size: number
  readonly owner: Owner
  readonly tif: TimeInForce
}

export interface MarketRequest {
  readonly type: 'MARKET'
  readonly side: Side
  readonly size: number
  readonly owner: Owner
}

export interface CancelRequest {
  readonly type: 'CANCEL'
  readonly orderId: number
}

export type OrderRequest = LimitRequest | MarketRequest | CancelRequest

export interface Order {
  readonly id: number
  readonly side: Side
  readonly price: number
  readonly size: number
  readonly remaining: number
  readonly owner: Owner
  readonly step: number
  readonly sequence: number
}

export interface PriceLevel {
  readonly price: number
  readonly totalSize: number
  readonly mmSize: number
  readonly orderCount: number
}

export interface TradeExecution {
  readonly id: number
  readonly step: number
  readonly price: number
  readonly size: number
  readonly aggressor: Side
  readonly makerOrderId: number
  readonly takerOrderId: number
  readonly makerOwner: Owner
  readonly takerOwner: Owner
}

/**
 * RESTING: some or all of the order is now in the book.
 * FILLED: nothing is left. EXPIRED: an unfilled remainder was discarded.
 */
export type SubmitStatus = 'RESTING' | 'FILLED' | 'EXPIRED' | 'CANCELLED' | 'REJECTED'

export interface SubmitResult {
  readonly status: SubmitStatus
  readonly orderId: number | null
  readonly filled: number
  readonly unfilled: number
  readonly trades: readonly TradeExecution[]
}

/** null means the quantity is undefined right now, never NaN. */
export interface MarketState {
  readonly step: number
  readonly bestBid: number | null
  readonly bestAsk: number | null
  readonly mid: number
  readonly referenceMid: number
  readonly fairValue: number
  readonly spreadTicks: number | null
  readonly spreadBps: number | null
  readonly imbalance: number
  readonly realisedVol: number
  readonly vpin: number
  readonly bids: readonly PriceLevel[]
  readonly asks: readonly PriceLevel[]
}

/** Money fields are in dollars, prices in ticks, inventory and volume in shares. */
export interface MMMetrics {
  readonly inventory: number
  readonly averageCost: number
  readonly cash: number
  readonly realisedPnl: number
  readonly unrealisedPnl: number
  readonly totalPnl: number
  readonly spreadCapture: number
  readonly adverseSelection: number
  readonly inventoryCarry: number
  readonly volume: number
  readonly pnlPerShare: number | null
  readonly sharpe: number | null
  readonly bidQuote: number | null
  readonly askQuote: number | null
  readonly reservationPrice: number | null
}

/** How the latent value moves and how fast it becomes public, set by the presets. */
export interface MarketRegime {
  /** Ticks per second. */
  readonly drift: number
  /** Pull back towards the opening price, per second. */
  readonly meanReversion: number
  readonly jumpsPerMinute: number
  /** Mean absolute jump, in ticks. */
  readonly jumpTicks: number
  /** Probability that a jump is downward. */
  readonly downJumpProbability: number
  /**
   * Share of the gap to fair value that background quotes close each step. Near zero,
   * information is private and leaks out through trades. High, it is public news and
   * the only question is who reacts first.
   */
  readonly publicLearning: number
}

export interface SimulationParams {
  readonly strategy: StrategyId
  /** Share of taker and noise arrivals that are informed, 0 to 0.6. */
  readonly informedShare: number
  /** Fair value volatility in ticks per square-root second. */
  readonly volatility: number
  readonly riskAversion: number
  /** Noise plus informed arrivals per second. */
  readonly arrivalRate: number
  /** Steps before a bot message reaches the book. */
  readonly latencySteps: number
  readonly regime: MarketRegime
}
