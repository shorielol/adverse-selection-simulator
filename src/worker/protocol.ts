import type { HistoryPoint } from '../engine/simulation.ts'
import type { MarketState, MMMetrics, SimulationParams } from '../engine/types.ts'

export type Speed = 1 | 5 | 20
export const SPEEDS: readonly Speed[] = [1, 5, 20]

export type WorkerCommand =
  | { readonly type: 'START'; readonly session: number; readonly seed: number; readonly params: SimulationParams }
  | { readonly type: 'PARAMS'; readonly params: SimulationParams }
  | { readonly type: 'PLAYING'; readonly playing: boolean }
  | { readonly type: 'SPEED'; readonly speed: Speed }
  | { readonly type: 'STEP' }
  | { readonly type: 'SHOCK'; readonly fraction: number }

export interface ChartEvent {
  readonly step: number
  readonly label: string
}

/** Everything the interface needs, sent at most once per worker tick. */
export interface Frame {
  readonly session: number
  readonly market: MarketState
  readonly metrics: MMMetrics
  readonly points: readonly HistoryPoint[]
  readonly events: readonly ChartEvent[]
}
