import { TICK_SIZE } from '../engine/types.ts'

const DASH = '–'
const MINUS = '−'

const isMissing = (value: number | null): value is null => value === null || !Number.isFinite(value)

function fixed(value: number, digits: number): string {
  return Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  })
}

/** -1, 0 or 1 after rounding, so a rounded zero never shows a sign. */
function roundedSign(value: number, digits: number): number {
  return Math.sign(Math.round(value * 10 ** digits))
}

const signText = (sign: number) => (sign > 0 ? '+' : sign < 0 ? MINUS : '')

/** Ticks to dollars. Three decimals by default, because a mid can sit on a half tick. */
export function formatPrice(ticks: number | null, digits = 3): string {
  return isMissing(ticks) ? DASH : fixed(ticks * TICK_SIZE, digits)
}

export function formatMoney(dollars: number | null, digits = 2): string {
  if (isMissing(dollars)) return DASH
  return `${signText(roundedSign(dollars, digits))}$${fixed(dollars, digits)}`
}

export function formatShares(shares: number): string {
  return fixed(shares, 0)
}

export function formatSignedShares(shares: number): string {
  return signText(roundedSign(shares, 0)) + fixed(shares, 0)
}

export function formatRatio(value: number | null, digits: number): string {
  if (isMissing(value)) return DASH
  return (roundedSign(value, digits) < 0 ? MINUS : '') + fixed(value, digits)
}
