import { describe, expect, test } from 'vitest'
import { FairValue } from './fair-value.ts'
import { RandomStream } from './prng.ts'
import type { MarketRegime } from './types.ts'

const QUIET: MarketRegime = {
  drift: 0, meanReversion: 0, jumpsPerMinute: 0, jumpTicks: 0, downJumpProbability: 0.5,
  publicLearning: 0,
}
const create = (seed = 1) => new FairValue(new RandomStream(seed, 'value'), 10_000)
const run = (value: FairValue, steps: number, volatility: number, regime: MarketRegime) =>
  Array.from({ length: steps }, () => {
    value.advance(volatility, regime)
    return value.ticks
  })

describe('FairValue', () => {
  test('stays at the open with no volatility, drift or jumps', () => {
    expect(new Set(run(create(), 100, 0, QUIET))).toEqual(new Set([10_000]))
  })

  test('diffuses at the requested volatility per square-root second', () => {
    const path = run(create(), 50_000, 2, QUIET)
    const changes = path.slice(1).map((v, i) => v - path[i]!)
    const perSecond = (changes.reduce((s, c) => s + c * c, 0) / changes.length) * 10
    expect(Math.sqrt(perSecond)).toBeCloseTo(2, 1)
  })

  test('drifts by ticks per second', () => {
    expect(run(create(), 100, 0, { ...QUIET, drift: -3 }).at(-1)).toBeCloseTo(9_970, 6)
  })

  test('reverts towards the open', () => {
    const value = create()
    value.shock(0.02)
    expect(value.ticks).toBeCloseTo(10_200, 6)
    expect(run(value, 1_000, 0, { ...QUIET, meanReversion: 0.1 }).at(-1)).toBeCloseTo(10_000, 1)
  })

  test('jumps at the requested rate and direction', () => {
    const regime = { ...QUIET, jumpsPerMinute: 6, jumpTicks: 20, downJumpProbability: 1 }
    const path = run(create(), 6_000, 0, regime)
    const jumps = path.filter((v, i) => i > 0 && v < path[i - 1]!).length
    expect(jumps).toBeGreaterThan(35)
    expect(jumps).toBeLessThan(90)
    expect(path.every((v, i) => i === 0 || v <= path[i - 1]!)).toBe(true)
  })

  test('uses the same random draws whatever the parameters, so paths stay comparable', () => {
    const a = create()
    const b = create()
    a.advance(1, QUIET)
    b.advance(1, { ...QUIET, jumpsPerMinute: 600, jumpTicks: 10 })
    const [a0, b0] = [a.ticks, b.ticks]
    a.advance(1, QUIET)
    b.advance(1, QUIET)
    expect(b.ticks - b0).toBeCloseTo(a.ticks - a0, 6)
  })

  test('never leaves the tradable price range under repeated shocks', () => {
    const value = create()
    for (let i = 0; i < 2_000; i++) value.shock(-0.02)
    expect(value.ticks).toBeGreaterThanOrEqual(500)
    for (let i = 0; i < 4_000; i++) value.shock(0.02)
    expect(value.ticks).toBeLessThanOrEqual(1_000_000)
  })
})
