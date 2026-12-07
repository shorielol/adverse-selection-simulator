import { expect, test } from 'vitest'
import { formatMoney, formatPrice, formatRatio, formatShares, formatSignedShares } from './format.ts'

test('prints ticks as dollars, keeping half ticks', () => {
  expect(formatPrice(10_000)).toBe('100.000')
  expect(formatPrice(10_000.5)).toBe('100.005')
  expect(formatPrice(9_998, 2)).toBe('99.98')
})

test('prints money with an explicit sign', () => {
  expect(formatMoney(1234.5)).toBe('+$1,234.50')
  expect(formatMoney(-1234.5)).toBe('−$1,234.50')
  expect(formatMoney(0)).toBe('$0.00')
  expect(formatMoney(-0.001)).toBe('$0.00')
})

test('prints shares', () => {
  expect(formatShares(12_500)).toBe('12,500')
  expect(formatSignedShares(-500)).toBe('−500')
  expect(formatSignedShares(500)).toBe('+500')
  expect(formatSignedShares(0)).toBe('0')
})

test('prints a dash for anything undefined', () => {
  for (const value of [null, NaN, Infinity]) {
    expect(formatPrice(value)).toBe('–')
    expect(formatMoney(value)).toBe('–')
    expect(formatRatio(value, 2)).toBe('–')
  }
})
