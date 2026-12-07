import { expect, test } from 'vitest'
import { MAX_CATCH_UP_STEPS, stepsDue } from './playback-clock.ts'

test.each([[1, 10], [5, 50], [20, 200]])('runs %dx at %d steps a second', (speed, expected) => {
  let carry = 0
  let total = 0
  for (let i = 0; i < 100; i++) {
    const due = stepsDue(10, speed, carry)
    total += due.steps
    carry = due.carry
  }
  expect(Math.abs(total - expected)).toBeLessThanOrEqual(1)
})

test('drops the backlog after a long stall instead of freezing to catch up', () => {
  expect(stepsDue(60_000, 20, 0)).toEqual({ steps: MAX_CATCH_UP_STEPS, carry: 0 })
})

test('ignores a clock that goes backwards', () => {
  expect(stepsDue(-50, 20, 0.5)).toEqual({ steps: 0, carry: 0.5 })
})
