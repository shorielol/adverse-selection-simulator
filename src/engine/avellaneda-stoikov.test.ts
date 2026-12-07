import { describe, expect, test } from 'vitest'
import { optimalSpread, reservationPrice, toxicityPenalty } from './avellaneda-stoikov.ts'

describe('reservationPrice', () => {
  const base = { mid: 10_000, gamma: 0.1, sigma: 2, horizon: 10 }

  test('equals the mid when flat', () => {
    expect(reservationPrice({ ...base, inventory: 0 })).toBe(10_000)
  })

  test('matches s - q * gamma * sigma^2 * horizon', () => {
    // 3 * 0.1 * 4 * 10 = 12 ticks
    expect(reservationPrice({ ...base, inventory: 3 })).toBeCloseTo(9_988, 9)
    expect(reservationPrice({ ...base, inventory: -3 })).toBeCloseTo(10_012, 9)
  })
})

describe('optimalSpread', () => {
  test('matches the closed form', () => {
    // 0.1*4*10 + (2/0.1)*ln(1 + 0.1/0.5) + 1.5 = 4 + 20*0.1823215568 + 1.5
    expect(optimalSpread({ gamma: 0.1, sigma: 2, horizon: 10, k: 0.5, penalty: 1.5 }))
      .toBeCloseTo(9.146431136, 8)
  })

  test('tends to 2/k as risk aversion vanishes, without dividing by zero', () => {
    const args = { sigma: 1, horizon: 10, k: 0.5, penalty: 0 }
    expect(optimalSpread({ ...args, gamma: 1e-9 })).toBeCloseTo(4, 5)
    expect(optimalSpread({ ...args, gamma: 0 })).toBe(4)
  })

  test('widens with volatility', () => {
    const args = { gamma: 0.1, horizon: 10, k: 0.5, penalty: 0 }
    expect(optimalSpread({ ...args, sigma: 3 })).toBeGreaterThan(optimalSpread({ ...args, sigma: 1 }))
  })
})

describe('toxicityPenalty', () => {
  test('is zero at or below the imbalance that balanced flow shows by chance', () => {
    expect(toxicityPenalty(0, 2)).toBe(0)
    expect(toxicityPenalty(0.25, 2)).toBe(0)
  })

  test('grows with toxicity and with volatility', () => {
    expect(toxicityPenalty(0.6, 2)).toBeGreaterThan(0)
    expect(toxicityPenalty(1, 2)).toBeGreaterThan(toxicityPenalty(0.6, 2))
    expect(toxicityPenalty(0.6, 4)).toBeGreaterThan(toxicityPenalty(0.6, 2))
  })
})
