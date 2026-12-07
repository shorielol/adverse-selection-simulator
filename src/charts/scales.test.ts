import { describe, expect, test } from 'vitest'
import { linearScale, niceTicks, paddedRange } from './scales.ts'

describe('linearScale', () => {
  test('maps and inverts', () => {
    const scale = linearScale([0, 10], [100, 0])
    expect(scale.map(5)).toBe(50)
    expect(scale.invert(50)).toBe(5)
  })

  test('maps a flat domain to the middle instead of dividing by zero', () => {
    const scale = linearScale([4, 4], [0, 100])
    expect(scale.map(4)).toBe(50)
    expect(scale.invert(10)).toBe(4)
  })
})

test('paddedRange widens narrow ranges to a minimum span', () => {
  expect(paddedRange([5, 5], 10, 0)).toEqual([0, 10])
  expect(paddedRange([0, 100], 10, 0.1)).toEqual([-10, 110])
})

test('niceTicks gives round, in-range values', () => {
  expect(niceTicks([0, 100], 5)).toEqual([0, 20, 40, 60, 80, 100])
  expect(niceTicks([-12, 37], 4)).toEqual([0, 20])
  expect(niceTicks([3, 3], 4)).toEqual([])
  expect(niceTicks([0.1, 0.9], 3, 1)).toEqual([])
})
