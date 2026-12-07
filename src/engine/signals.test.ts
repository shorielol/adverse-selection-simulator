import { describe, expect, test } from 'vitest'
import { RandomStream } from './prng.ts'
import { RealisedVolatility, Vpin } from './signals.ts'

describe('RealisedVolatility', () => {
  test('decays towards its floor when the price is still', () => {
    const vol = new RealisedVolatility(10_000)
    for (let i = 0; i < 20_000; i++) vol.update(10_000)
    expect(vol.value).toBeGreaterThan(0)
    expect(vol.value).toBeLessThan(0.15)
  })

  test('recovers the volatility of a random walk', () => {
    const rng = new RandomStream(5, 'walk')
    const vol = new RealisedVolatility(10_000)
    let price = 10_000
    const readings: number[] = []
    for (let i = 0; i < 50_000; i++) {
      price += 2 * Math.sqrt(0.1) * rng.normal()
      vol.update(price)
      if (i > 5_000) readings.push(vol.value ** 2)
    }
    expect(Math.sqrt(readings.reduce((a, b) => a + b, 0) / readings.length)).toBeCloseTo(2, 0)
  })

  test('rises after a jump', () => {
    const vol = new RealisedVolatility(10_000)
    for (let i = 0; i < 100; i++) vol.update(10_000)
    const before = vol.value
    for (let i = 0; i < 10; i++) vol.update(10_050)
    expect(vol.value).toBeGreaterThan(before * 3)
  })
})

describe('Vpin', () => {
  test('is zero before any bucket fills', () => {
    const vpin = new Vpin(1_000, 10)
    expect(vpin.value).toBe(0)
    vpin.record('BID', 999)
    expect(vpin.value).toBe(0)
  })

  test('is one for one-sided flow and zero for balanced flow', () => {
    const oneSided = new Vpin(1_000, 10)
    oneSided.record('BID', 5_000)
    expect(oneSided.value).toBe(1)
    const balanced = new Vpin(1_000, 10)
    for (let i = 0; i < 20; i++) {
      balanced.record('BID', 500)
      balanced.record('ASK', 500)
    }
    expect(balanced.value).toBe(0)
  })

  test('splits a trade across buckets', () => {
    const vpin = new Vpin(1_000, 10)
    vpin.record('ASK', 500)
    vpin.record('BID', 1_500)
    expect(vpin.value).toBeCloseTo((0 + 1) / 2)
  })

  test('forgets buckets outside the window', () => {
    const vpin = new Vpin(100, 2)
    vpin.record('BID', 1_000)
    for (let i = 0; i < 2; i++) {
      vpin.record('BID', 50)
      vpin.record('ASK', 50)
    }
    expect(vpin.value).toBe(0)
  })
})
