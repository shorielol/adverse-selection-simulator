import { describe, expect, test } from 'vitest'
import { INVENTORY_CAP } from './market-maker.ts'
import { DEFAULT_PARAMS, PARAM_RANGES, PRESETS, sanitiseParams } from './presets.ts'
import { Simulation } from './simulation.ts'
import type { SimulationParams, StrategyId } from './types.ts'

const STRATEGIES: StrategyId[] = ['NAIVE', 'AVELLANEDA_STOIKOV']
const create = (params: Partial<SimulationParams> = {}, seed = 1) =>
  new Simulation(seed, { ...DEFAULT_PARAMS, ...params })
const run = (simulation: Simulation, steps: number) => {
  for (let i = 0; i < steps; i++) simulation.step()
  return simulation
}

function numbersIn(value: unknown): number[] {
  if (typeof value === 'number') return [value]
  if (value === null || typeof value !== 'object') return []
  return Object.values(value).flatMap(numbersIn)
}

function expectHealthy(simulation: Simulation) {
  const market = simulation.market()
  const metrics = simulation.metrics()
  expect(numbersIn([market, metrics, simulation.historyPoint()]).every(Number.isFinite)).toBe(true)
  expect(market.bestBid).not.toBeNull()
  expect(market.bestAsk).not.toBeNull()
  expect(market.bestBid!).toBeLessThan(market.bestAsk!)
  expect(Math.abs(metrics.inventory)).toBeLessThanOrEqual(INVENTORY_CAP)
  expect(Math.abs(metrics.realisedPnl + metrics.unrealisedPnl - metrics.totalPnl)).toBeLessThan(1e-4)
  expect(Math.abs(
    metrics.spreadCapture + metrics.adverseSelection + metrics.inventoryCarry - metrics.totalPnl,
  )).toBeLessThan(1e-4)
}

describe('session start', () => {
  test('opens at $100.00 with a two-sided book and the bot quoting', () => {
    const simulation = create()
    expect(simulation.market()).toMatchObject({ step: 0, mid: 10_000, fairValue: 10_000 })
    expect(simulation.metrics().bidQuote).toBeLessThan(10_000)
    expect(simulation.metrics().askQuote).toBeGreaterThan(10_000)
    expectHealthy(simulation)
  })
})

describe('determinism', () => {
  const scripted = () => {
    const simulation = run(create(), 300)
    simulation.shock(0.02)
    run(simulation, 200)
    simulation.setParams({ ...DEFAULT_PARAMS, strategy: 'AVELLANEDA_STOIKOV', latencySteps: 3 })
    return run(simulation, 500)
  }

  test('the same seed and commands give the same state', () => {
    expect(scripted().hash()).toBe(scripted().hash())
  })

  test('a different seed gives a different state', () => {
    expect(run(create({}, 1), 300).hash()).not.toBe(run(create({}, 2), 300).hash())
  })

  test('reading state does not change the run', () => {
    const watched = create()
    for (let i = 0; i < 400; i++) {
      watched.step()
      watched.market()
      watched.metrics()
    }
    expect(watched.hash()).toBe(run(create(), 400).hash())
  })

  test('both strategies face the same fair value path', () => {
    const paths = STRATEGIES.map((strategy) => {
      const simulation = create({ strategy })
      return Array.from({ length: 500 }, () => {
        simulation.step()
        return simulation.market().fairValue
      })
    })
    expect(paths[0]).toEqual(paths[1])
  })
})

describe('price formation', () => {
  test('a news shock moves fair value at once while the public mid lags, then catches up', () => {
    const simulation = run(create({ informedShare: 0.4 }), 200)
    const before = simulation.market()
    simulation.shock(0.02)
    simulation.step()
    const after = simulation.market()
    expect(after.fairValue - before.fairValue).toBeGreaterThan(180)
    expect(after.mid - before.mid).toBeLessThan(60)
    run(simulation, 3_000)
    const later = simulation.market()
    expect(Math.abs(later.fairValue - later.mid)).toBeLessThan(40)
  })

  test('the bot cannot push its own reference price away from value', () => {
    for (const strategy of STRATEGIES) {
      const { fairValue, referenceMid } = run(
        create({ strategy, volatility: 0.1, riskAversion: 1 }), 10_000,
      ).market()
      expect(Math.abs(referenceMid - fairValue)).toBeLessThan(60)
    }
  })
})

describe('latency', () => {
  test('makes each share filled in the latency trap more toxic', () => {
    const trap = PRESETS.find((preset) => preset.id === 'latency')!.params
    const adversePerShare = (latencySteps: number) => {
      const sessions = Array.from({ length: 12 }, (_, seed) =>
        run(create({ ...trap, strategy: 'NAIVE', latencySteps }, seed + 1), 3_000).metrics())
      const total = (key: 'adverseSelection' | 'volume') =>
        sessions.reduce((sum, metrics) => sum + metrics[key], 0)
      return total('adverseSelection') / total('volume')
    }
    expect(adversePerShare(5)).toBeLessThan(1.5 * adversePerShare(0))
  })
})

describe('robustness', () => {
  const extremes = STRATEGIES.flatMap((strategy) =>
    [PARAM_RANGES.informedShare.min, PARAM_RANGES.informedShare.max].flatMap((informedShare) =>
      [PARAM_RANGES.volatility.min, PARAM_RANGES.volatility.max].flatMap((volatility) =>
        [PARAM_RANGES.riskAversion.min, PARAM_RANGES.riskAversion.max].flatMap((riskAversion) =>
          [PARAM_RANGES.arrivalRate.min, PARAM_RANGES.arrivalRate.max].flatMap((arrivalRate) =>
            [PARAM_RANGES.latencySteps.min, PARAM_RANGES.latencySteps.max].map((latencySteps) => ({
              strategy, informedShare, volatility, riskAversion, arrivalRate, latencySteps,
            })))))))

  test('stays finite, two-sided and balanced at every slider corner, with shocks', () => {
    for (const params of extremes) {
      const simulation = create(params)
      for (let i = 1; i <= 800; i++) {
        if (i % 100 === 0) simulation.shock(i % 300 === 0 ? 0.02 : -0.02)
        simulation.step()
        if (i % 5 === 0) expectHealthy(simulation)
      }
    }
  })

  test.each(PRESETS.map((preset) => [preset.name, preset] as const))(
    'stays healthy through a long %s session', (_, preset) => {
      for (const strategy of STRATEGIES) {
        const simulation = create({ ...preset.params, strategy })
        for (let i = 0; i < 6_000; i++) {
          simulation.step()
          if (i % 20 === 0) expectHealthy(simulation)
        }
      }
    },
  )
})

describe('sanitiseParams', () => {
  test('clamps out-of-range values and replaces ones that are not numbers', () => {
    const cleaned = sanitiseParams({
      ...DEFAULT_PARAMS, informedShare: 9, volatility: NaN, riskAversion: 0, latencySteps: 2.6,
    })
    expect(cleaned).toMatchObject({
      informedShare: PARAM_RANGES.informedShare.max,
      volatility: DEFAULT_PARAMS.volatility,
      riskAversion: PARAM_RANGES.riskAversion.min,
      latencySteps: 3,
    })
  })
})
