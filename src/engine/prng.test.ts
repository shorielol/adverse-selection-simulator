import { describe, expect, test } from 'vitest'
import { RandomStream } from './prng.ts'

const draw = (stream: RandomStream, n: number, f: (s: RandomStream) => number) =>
  Array.from({ length: n }, () => f(stream))
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const variance = (xs: number[]) => {
  const m = mean(xs)
  return mean(xs.map((x) => (x - m) ** 2))
}

describe('RandomStream', () => {
  test('repeats exactly for the same seed and name', () => {
    const a = draw(new RandomStream(7, 'flow'), 50, (s) => s.next())
    const b = draw(new RandomStream(7, 'flow'), 50, (s) => s.next())
    expect(a).toEqual(b)
  })

  test('gives different sequences for different names and seeds', () => {
    const base = draw(new RandomStream(7, 'flow'), 20, (s) => s.next())
    expect(draw(new RandomStream(7, 'value'), 20, (s) => s.next())).not.toEqual(base)
    expect(draw(new RandomStream(8, 'flow'), 20, (s) => s.next())).not.toEqual(base)
  })

  test('stays in the unit interval with a uniform mean and variance', () => {
    const xs = draw(new RandomStream(1, 'u'), 40_000, (s) => s.next())
    expect(Math.min(...xs.slice(0, 10_000))).toBeGreaterThanOrEqual(0)
    expect(Math.max(...xs.slice(0, 10_000))).toBeLessThan(1)
    expect(mean(xs)).toBeCloseTo(0.5, 1)
    expect(variance(xs)).toBeCloseTo(1 / 12, 2)
  })

  test('draws standard normals', () => {
    const xs = draw(new RandomStream(2, 'n'), 40_000, (s) => s.normal())
    expect(Math.abs(mean(xs))).toBeLessThan(0.02)
    expect(Math.abs(variance(xs) - 1)).toBeLessThan(0.03)
  })

  test.each([0.05, 0.8, 6, 60])('draws Poisson counts with mean and variance %d', (rate) => {
    const xs = draw(new RandomStream(3, 'p'), 40_000, (s) => s.poisson(rate))
    expect(Math.abs(mean(xs) - rate)).toBeLessThan(0.03 * rate + 0.01)
    expect(Math.abs(variance(xs) - rate)).toBeLessThan(0.05 * rate + 0.01)
  })

  test('returns zero for a Poisson rate of zero', () => {
    expect(new RandomStream(3, 'p').poisson(0)).toBe(0)
  })

  test('draws exponentials with the requested mean', () => {
    const xs = draw(new RandomStream(4, 'e'), 40_000, (s) => s.exponential(12))
    expect(Math.abs(mean(xs) - 12)).toBeLessThan(0.3)
    expect(xs.every((x) => Number.isFinite(x) && x >= 0)).toBe(true)
  })

  test('draws integers across an inclusive range', () => {
    const xs = draw(new RandomStream(5, 'i'), 2_000, (s) => s.integer(5, 8))
    expect(new Set(xs)).toEqual(new Set([5, 6, 7, 8]))
  })
})
