import { STEP_SECONDS } from '../engine/types.ts'

const STEP_MILLISECONDS = STEP_SECONDS * 1000
/** A fifth of a second at 20x. Beyond this the backlog is dropped, not replayed. */
export const MAX_CATCH_UP_STEPS = 40

export interface StepsDue {
  readonly steps: number
  readonly carry: number
}

/** Fixed-step accumulator: wall time decides when steps run, never what they do. */
export function stepsDue(elapsedMilliseconds: number, speed: number, carry: number): StepsDue {
  const owed = carry + (Math.max(0, elapsedMilliseconds) * speed) / STEP_MILLISECONDS
  const steps = Math.floor(owed)
  if (steps > MAX_CATCH_UP_STEPS) return { steps: MAX_CATCH_UP_STEPS, carry: 0 }
  return { steps, carry: owed - steps }
}
