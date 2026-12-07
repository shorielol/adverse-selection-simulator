import type { Surface } from './canvas-surface.tsx'
import { CHART } from './theme.ts'

const PADDING = 8
const ROW_HEIGHT = 16
const COLUMN_GAP = 16
const OFFSET = 12

export interface TooltipRow {
  readonly label: string
  readonly value: string
  readonly colour?: string
}

/** Draws a small table beside the pointer, flipped or nudged to stay on the canvas. */
export function drawTooltip(
  { context, width, height, pointer }: Surface, title: string, rows: readonly TooltipRow[],
): void {
  if (!pointer) return
  context.font = CHART.font
  const widest = (texts: string[]) => Math.max(...texts.map((text) => context.measureText(text).width))
  const labelWidth = widest(rows.map((row) => row.label)) + 12
  const valueWidth = widest(rows.map((row) => row.value))
  const boxWidth = Math.max(labelWidth + COLUMN_GAP + valueWidth, widest([title])) + 2 * PADDING
  const boxHeight = (rows.length + 1) * ROW_HEIGHT + 2 * PADDING - 4
  const fitsRight = pointer.x + OFFSET + boxWidth <= width
  const x = Math.max(0, fitsRight ? pointer.x + OFFSET : pointer.x - OFFSET - boxWidth)
  const y = Math.max(0, Math.min(height - boxHeight, pointer.y - boxHeight / 2))

  context.fillStyle = '#18181b'
  context.strokeStyle = '#3f3f46'
  context.lineWidth = 1
  context.beginPath()
  context.roundRect(Math.round(x) + 0.5, Math.round(y) + 0.5, boxWidth, boxHeight, 3)
  context.fill()
  context.stroke()

  context.textBaseline = 'middle'
  context.textAlign = 'left'
  context.fillStyle = CHART.soft
  context.fillText(title, x + PADDING, y + PADDING + 6)
  rows.forEach((row, index) => {
    const rowY = y + PADDING + 6 + (index + 1) * ROW_HEIGHT
    if (row.colour) {
      context.fillStyle = row.colour
      context.fillRect(x + PADDING, rowY - 1, 7, 2)
    }
    context.textAlign = 'left'
    context.fillStyle = CHART.soft
    context.fillText(row.label, x + PADDING + 12, rowY)
    context.textAlign = 'right'
    context.fillStyle = CHART.ink
    context.fillText(row.value, x + boxWidth - PADDING, rowY)
  })
}
