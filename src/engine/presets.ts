import type { MarketRegime, SimulationParams } from './types.ts'

export type SliderKey =
  'informedShare' | 'volatility' | 'riskAversion' | 'arrivalRate' | 'latencySteps'

export interface ParamRange {
  readonly min: number
  readonly max: number
  readonly step: number
}

export const PARAM_RANGES: Readonly<Record<SliderKey, ParamRange>> = {
  informedShare: { min: 0, max: 0.6, step: 0.01 },
  volatility: { min: 0.1, max: 4, step: 0.1 },
  riskAversion: { min: 0.01, max: 1, step: 0.01 },
  arrivalRate: { min: 2, max: 40, step: 1 },
  latencySteps: { min: 0, max: 5, step: 1 },
}

export const SHOCK_FRACTION = 0.02
export const OPEN_TICKS = 10_000

const PRIVATE_INFORMATION = 0.02
const PUBLIC_NEWS = 0.5

const STANDARD_REGIME: MarketRegime = {
  drift: 0,
  meanReversion: 0,
  jumpsPerMinute: 1,
  jumpTicks: 10,
  downJumpProbability: 0.5,
  publicLearning: PRIVATE_INFORMATION,
}

export const DEFAULT_PARAMS: SimulationParams = {
  strategy: 'NAIVE',
  informedShare: 0.2,
  volatility: 1,
  riskAversion: 0.1,
  arrivalRate: 15,
  latencySteps: 1,
  regime: STANDARD_REGIME,
}

export interface Preset {
  readonly id: 'calm' | 'crash' | 'latency'
  readonly name: string
  readonly summary: string
  /** Presets set the market. Only the latency trap also picks a strategy. */
  readonly params: Partial<SimulationParams>
}

export const PRESETS: readonly Preset[] = [
  {
    id: 'calm',
    name: 'Calm Mean-Reverting Market',
    summary: 'Little informed flow, so the spread is mostly kept',
    params: {
      informedShare: 0.05,
      volatility: 0.5,
      riskAversion: 0.1,
      arrivalRate: 15,
      latencySteps: 0,
      regime: { ...STANDARD_REGIME, meanReversion: 0.05, jumpsPerMinute: 0 },
    },
  },
  {
    id: 'crash',
    name: 'Flash Crash / Information Cascade',
    summary: 'Value falls in bursts while informed sellers hit every bid',
    params: {
      informedShare: 0.45,
      volatility: 2.5,
      riskAversion: 0.1,
      arrivalRate: 25,
      latencySteps: 1,
      regime: {
        ...STANDARD_REGIME, jumpsPerMinute: 4, jumpTicks: 25, downJumpProbability: 0.8,
      },
    },
  },
  {
    id: 'latency',
    name: 'Latency Arbitrage Trap',
    summary: 'Quotes reach the book 500 ms late and fast traders get there first',
    params: {
      strategy: 'NAIVE',
      informedShare: 0.5,
      volatility: 1.5,
      riskAversion: 0.1,
      arrivalRate: 20,
      latencySteps: 5,
      regime: {
        ...STANDARD_REGIME, jumpsPerMinute: 30, jumpTicks: 9, publicLearning: PUBLIC_NEWS,
      },
    },
  },
]

function clampToRange(key: SliderKey, value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PARAMS[key]
  const { min, max } = PARAM_RANGES[key]
  return Math.min(max, Math.max(min, value))
}

/** Guards the engine against anything the interface or a message might send. */
export function sanitiseParams(params: SimulationParams): SimulationParams {
  return {
    ...params,
    informedShare: clampToRange('informedShare', params.informedShare),
    volatility: clampToRange('volatility', params.volatility),
    riskAversion: clampToRange('riskAversion', params.riskAversion),
    arrivalRate: clampToRange('arrivalRate', params.arrivalRate),
    latencySteps: Math.round(clampToRange('latencySteps', params.latencySteps)),
  }
}
