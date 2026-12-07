/**
 * Runs both strategies on the same seeds under every preset and prints the results.
 *
 *   npm run study                      reporting seeds (the ones quoted in the readme)
 *   npm run study -- --tuning          the separate seeds used while setting parameters
 *   npm run study -- --seeds 50 --minutes 10
 */
import { parseArgs } from 'node:util'
import { DEFAULT_PARAMS, PRESETS } from '../src/engine/presets.ts'
import { Simulation } from '../src/engine/simulation.ts'
import { STEP_SECONDS, type SimulationParams, type StrategyId } from '../src/engine/types.ts'

const TUNING_FIRST_SEED = 1
const REPORTING_FIRST_SEED = 100_001
const Z_95 = 1.96
const LATENCIES = [0, 1, 2, 3, 4, 5]

interface SessionResult {
  readonly pnl: number
  readonly spread: number
  readonly adverse: number
  readonly carry: number
  readonly volume: number
  readonly peakInventory: number
}

const { values } = parseArgs({
  options: {
    seeds: { type: 'string', default: '200' },
    minutes: { type: 'string', default: '10' },
    tuning: { type: 'boolean', default: false },
  },
})
const seedCount = Number(values.seeds)
const steps = Math.round((Number(values.minutes) * 60) / STEP_SECONDS)
if (!Number.isSafeInteger(seedCount) || seedCount < 2 || !(steps > 0)) {
  throw new Error('--seeds must be an integer of at least 2 and --minutes must be positive')
}
const firstSeed = values.tuning ? TUNING_FIRST_SEED : REPORTING_FIRST_SEED

function runSession(seed: number, params: SimulationParams): SessionResult {
  const simulation = new Simulation(seed, params)
  let peakInventory = 0
  for (let i = 0; i < steps; i++) {
    simulation.step()
    peakInventory = Math.max(peakInventory, Math.abs(simulation.inventory))
  }
  const metrics = simulation.metrics()
  return {
    pnl: metrics.totalPnl,
    spread: metrics.spreadCapture,
    adverse: metrics.adverseSelection,
    carry: metrics.inventoryCarry,
    volume: metrics.volume,
    peakInventory,
  }
}

const runAll = (params: SimulationParams) =>
  Array.from({ length: seedCount }, (_, i) => runSession(firstSeed + i, params))
const mean = (xs: readonly number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length
const deviation = (xs: readonly number[]) => {
  const centre = mean(xs)
  return Math.sqrt(xs.reduce((sum, x) => sum + (x - centre) ** 2, 0) / (xs.length - 1))
}
const margin = (xs: readonly number[]) => (Z_95 * deviation(xs)) / Math.sqrt(xs.length)
const whole = (x: number) => Math.round(x).toLocaleString('en-US')
const interval = (xs: readonly number[]) => `${whole(mean(xs))} ± ${whole(margin(xs))}`

function summarise(results: readonly SessionResult[]) {
  const pick = (key: keyof SessionResult) => results.map((result) => result[key])
  return {
    'P&L $ (95% CI)': interval(pick('pnl')),
    'std dev': whole(deviation(pick('pnl'))),
    'losing %': whole((100 * pick('pnl').filter((x) => x < 0).length) / results.length),
    spread: whole(mean(pick('spread'))),
    adverse: whole(mean(pick('adverse'))),
    carry: whole(mean(pick('carry'))),
    volume: whole(mean(pick('volume'))),
    'peak |q|': whole(mean(pick('peakInventory'))),
  }
}

console.log(`${seedCount} seeds from ${firstSeed}, ${values.minutes} simulated minutes each\n`)

const markets = [
  { name: 'Default', params: {} },
  ...PRESETS.map(({ name, params }) => ({ name, params })),
]
for (const { name, params } of markets) {
  const results = (strategy: StrategyId) => runAll({ ...DEFAULT_PARAMS, ...params, strategy })
  const naive = results('NAIVE')
  const skewed = results('AVELLANEDA_STOIKOV')
  console.log(name)
  console.table({ Naive: summarise(naive), 'A-S': summarise(skewed) })
  console.log(`Paired A-S minus naive: $${interval(skewed.map((r, i) => r.pnl - naive[i]!.pnl))}\n`)
}

console.log('Naive quoter in the latency trap market, by latency')
const trap = PRESETS.find((preset) => preset.id === 'latency')!.params
console.table(Object.fromEntries(LATENCIES.map((latencySteps) => {
  const results = runAll({ ...DEFAULT_PARAMS, ...trap, strategy: 'NAIVE', latencySteps })
  return [`${Math.round(latencySteps * STEP_SECONDS * 1000)} ms`, summarise(results)]
})))
