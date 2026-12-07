export type Range = readonly [number, number]

export interface LinearScale {
  map(value: number): number
  invert(position: number): number
}

export function linearScale(domain: Range, output: Range): LinearScale {
  const [d0, d1] = domain
  const [o0, o1] = output
  const span = d1 - d0
  const length = o1 - o0
  if (span === 0 || length === 0) {
    return { map: () => o0 + length / 2, invert: () => d0 }
  }
  return {
    map: (value) => o0 + ((value - d0) / span) * length,
    invert: (position) => d0 + ((position - o0) / length) * span,
  }
}

/** Pads a range and keeps it from collapsing around a flat line. */
export function paddedRange([low, high]: Range, minimumSpan: number, padding: number): Range {
  const span = high - low
  if (span < minimumSpan) {
    const centre = (low + high) / 2
    return [centre - minimumSpan / 2, centre + minimumSpan / 2]
  }
  return [low - span * padding, high + span * padding]
}

/** Round gridline values inside a range, at 1, 2 or 5 times a power of ten apart. */
export function niceTicks([low, high]: Range, target: number, minimumStep = 0): number[] {
  if (!(high > low)) return []
  const raw = (high - low) / target
  const power = 10 ** Math.floor(Math.log10(raw))
  const nice = [1, 2, 5, 10].map((factor) => factor * power).find((step) => step >= raw * 0.999)
  const step = Math.max(minimumStep, nice ?? raw)
  const first = Math.ceil(low / step)
  const last = Math.floor(high / step)
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => (first + i) * step || 0)
}
