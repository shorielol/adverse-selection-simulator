import type { HistoryBuffer, HistoryColumn } from '../state/history-buffer.ts'
import { linearScale, niceTicks, type LinearScale, type Range } from './scales.ts'
import { CHART } from './theme.ts'

export interface Track {
  readonly top: number
  readonly height: number
  readonly left: number
  readonly right: number
  readonly x: LinearScale
  readonly y: LinearScale
  readonly domain: Range
}

export interface LegendItem {
  readonly label: string
  readonly colour: string
  readonly dashed?: boolean
}

type Read = (index: number) => number

export const DASH_PATTERN = [5, 4]
const LEGEND_HEIGHT = 22
const GRID_SPACING = 34

export function createTrack(
  box: { top: number; height: number; left: number; right: number }, x: LinearScale, domain: Range,
): Track {
  const top = box.top + LEGEND_HEIGHT
  const height = Math.max(1, box.height - LEGEND_HEIGHT)
  return { ...box, top, height, x, domain, y: linearScale(domain, [top + height, top]) }
}

export function drawGrid(
  context: CanvasRenderingContext2D, track: Track, format: (value: number) => string,
  minimumStep = 0,
): void {
  context.font = CHART.font
  context.textAlign = 'left'
  context.textBaseline = 'middle'
  context.lineWidth = 1
  const count = Math.max(2, Math.floor(track.height / GRID_SPACING))
  for (const value of niceTicks(track.domain, count, minimumStep)) {
    const y = Math.round(track.y.map(value)) + 0.5
    context.strokeStyle = CHART.grid
    horizontal(context, track, y)
    context.fillStyle = CHART.soft
    context.fillText(format(value), track.right + 8, y)
  }
}

export function drawLevel(
  context: CanvasRenderingContext2D, track: Track, value: number, colour: string, dashed = false,
): void {
  context.strokeStyle = colour
  context.lineWidth = 1
  context.setLineDash(dashed ? DASH_PATTERN : [])
  horizontal(context, track, Math.round(track.y.map(value)) + 0.5)
  context.setLineDash([])
}

function horizontal(context: CanvasRenderingContext2D, track: Track, y: number): void {
  context.beginPath()
  context.moveTo(track.left, y)
  context.lineTo(track.right, y)
  context.stroke()
}

export function drawLegend(
  context: CanvasRenderingContext2D, track: Track, title: string, items: readonly LegendItem[],
): void {
  const y = track.top - LEGEND_HEIGHT / 2 - 1
  context.textAlign = 'left'
  context.textBaseline = 'middle'
  context.font = CHART.labelFont
  context.fillStyle = CHART.ink
  context.fillText(title, track.left, y)
  let x = track.left + context.measureText(title).width + 16
  for (const item of items) {
    const width = 18 + context.measureText(item.label).width
    if (x + width > track.right + 60) return
    context.strokeStyle = item.colour
    context.lineWidth = 2
    context.setLineDash(item.dashed ? [4, 2] : [])
    context.beginPath()
    context.moveTo(x, y)
    context.lineTo(x + 12, y)
    context.stroke()
    context.setLineDash([])
    context.fillStyle = CHART.soft
    context.fillText(item.label, x + 18, y)
    x += width + 14
  }
}

/** Strokes a series and lifts the pen over gaps. */
export function drawSeries(
  context: CanvasRenderingContext2D, track: Track, history: HistoryBuffer, read: Read,
  style: { colour: string; width: number; dashed?: boolean },
): void {
  context.strokeStyle = style.colour
  context.lineWidth = style.width
  context.lineJoin = 'round'
  context.setLineDash(style.dashed ? DASH_PATTERN : [])
  context.beginPath()
  let penDown = false
  for (let i = 0; i < history.length; i++) {
    const value = read(i)
    if (Number.isNaN(value)) {
      penDown = false
      continue
    }
    const x = track.x.map(history.at('step', i))
    const y = track.y.map(value)
    if (penDown) context.lineTo(x, y)
    else context.moveTo(x, y)
    penDown = true
  }
  context.stroke()
  context.setLineDash([])
}

/** Fills between two series, as separate shapes wherever either one has a gap. */
export function fillBetween(
  context: CanvasRenderingContext2D, track: Track, history: HistoryBuffer,
  upper: Read, lower: Read, colour: string,
): void {
  context.fillStyle = colour
  let start = -1
  for (let i = 0; i <= history.length; i++) {
    const isPresent = i < history.length && !Number.isNaN(upper(i)) && !Number.isNaN(lower(i))
    if (isPresent && start < 0) start = i
    if (isPresent || start < 0) continue
    context.beginPath()
    for (let j = start; j < i; j++) {
      context.lineTo(track.x.map(history.at('step', j)), track.y.map(upper(j)))
    }
    for (let j = i - 1; j >= start; j--) {
      context.lineTo(track.x.map(history.at('step', j)), track.y.map(lower(j)))
    }
    context.fill()
    start = -1
  }
}

export const column = (history: HistoryBuffer, name: HistoryColumn): Read =>
  (index) => history.at(name, index)
