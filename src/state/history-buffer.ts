import type { HistoryPoint } from '../engine/simulation.ts'

export type HistoryColumn = keyof HistoryPoint

const COLUMNS: readonly HistoryColumn[] = [
  'step', 'mid', 'fairValue', 'bidQuote', 'askQuote', 'inventory',
  'totalPnl', 'spreadCapture', 'adverseSelection', 'inventoryCarry',
]

/** Fixed-size columnar ring, so charts can redraw every frame without allocating. */
export class HistoryBuffer {
  readonly capacity: number
  private readonly columns: Readonly<Record<HistoryColumn, Float64Array>>
  private start = 0
  private count = 0

  constructor(capacity: number) {
    this.capacity = capacity
    this.columns = Object.fromEntries(
      COLUMNS.map((name) => [name, new Float64Array(capacity)]),
    ) as Record<HistoryColumn, Float64Array>
  }

  get length(): number {
    return this.count
  }

  push(point: HistoryPoint): void {
    const slot = (this.start + this.count) % this.capacity
    for (const name of COLUMNS) this.columns[name][slot] = point[name] ?? NaN
    if (this.count < this.capacity) this.count++
    else this.start = (this.start + 1) % this.capacity
  }

  /** Value at `index`, where 0 is the oldest point. NaN marks a gap. */
  at(column: HistoryColumn, index: number): number {
    return this.columns[column][(this.start + index) % this.capacity] ?? NaN
  }

  range(columns: readonly HistoryColumn[]): [number, number] | null {
    let low = Infinity
    let high = -Infinity
    for (const column of columns) {
      for (let i = 0; i < this.count; i++) {
        const value = this.at(column, i)
        if (value < low) low = value
        if (value > high) high = value
      }
    }
    return low <= high ? [low, high] : null
  }

  clear(): void {
    this.start = 0
    this.count = 0
  }
}
