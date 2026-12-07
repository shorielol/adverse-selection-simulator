import { useCallback, useRef } from 'react'
import type { MMMetrics, PriceLevel, Side } from '../engine/types.ts'
import { formatPrice, formatShares } from '../lib/format.ts'
import type { SimulationClient } from '../state/simulation-client.ts'
import type { Frame } from '../worker/protocol.ts'
import { CanvasSurface, type Surface } from './canvas-surface.tsx'
import { drawTooltip } from './draw-tooltip.ts'
import { linearScale, niceTicks, type LinearScale, type Range } from './scales.ts'
import { CHART } from './theme.ts'

const HALF_WINDOW_TICKS = 28
const TOP = 34
const BOTTOM = 20
/** Share of the remaining distance covered per frame while the view settles. */
const EASING = 0.25
const SETTLED = 0.001

interface View {
  readonly session: number
  readonly centre: number
  readonly peak: number
}

interface Geometry {
  readonly x: LinearScale
  readonly y: LinearScale
  readonly domain: Range
  readonly floor: number
}

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const isVisible = (price: number, domain: Range) => price >= domain[0] && price <= domain[1]

function cumulativeTo(levels: readonly PriceLevel[], isWithin: (price: number) => boolean): number {
  return levels.reduce((sum, level) => (isWithin(level.price) ? sum + level.totalSize : sum), 0)
}

function nextView(previous: View | null, frame: Frame): View {
  const { mid, bids, asks } = frame.market
  const peak = Math.max(
    1,
    cumulativeTo(bids, (price) => price >= mid - HALF_WINDOW_TICKS),
    cumulativeTo(asks, (price) => price <= mid + HALF_WINDOW_TICKS),
  )
  if (!previous || previous.session !== frame.session || prefersReducedMotion()) {
    return { session: frame.session, centre: mid, peak }
  }
  return {
    session: frame.session,
    centre: previous.centre + (mid - previous.centre) * EASING,
    peak: previous.peak + (peak - previous.peak) * EASING,
  }
}

function isMoving(previous: View | null, next: View): boolean {
  if (!previous) return true
  return (
    Math.abs(next.centre - previous.centre) > SETTLED * HALF_WINDOW_TICKS ||
    Math.abs(next.peak - previous.peak) > SETTLED * next.peak
  )
}

/** A staircase that climbs away from the touch. */
function drawSide(
  context: CanvasRenderingContext2D, levels: readonly PriceLevel[], side: Side,
  { x, y, floor }: Geometry, edge: number,
): void {
  const first = levels[0]
  if (!first) return
  const path = new Path2D()
  path.moveTo(x.map(first.price), floor)
  let total = 0
  for (const level of levels) {
    path.lineTo(x.map(level.price), y.map(total))
    total += level.totalSize
    path.lineTo(x.map(level.price), y.map(total))
  }
  const lastX = x.map(levels.at(-1)!.price)
  path.lineTo(side === 'BID' ? Math.min(edge, lastX) : Math.max(edge, lastX), y.map(total))
  const area = new Path2D(path)
  area.lineTo(side === 'BID' ? Math.min(edge, lastX) : Math.max(edge, lastX), floor)
  area.closePath()
  context.fillStyle = side === 'BID' ? 'rgb(16 185 129 / 0.16)' : 'rgb(239 68 68 / 0.16)'
  context.fill(area)
  context.strokeStyle = side === 'BID' ? CHART.bid : CHART.ask
  context.lineWidth = 1.5
  context.stroke(path)
}

/** A blue stem with a flag at the top marks each of the bot's resting orders. */
function drawMakerMarkers(
  context: CanvasRenderingContext2D, metrics: MMMetrics, { x, domain, floor }: Geometry,
): void {
  context.font = CHART.font
  context.textBaseline = 'middle'
  const quotes = [
    { price: metrics.bidQuote, text: 'BID', align: 'right' as const, direction: -1 },
    { price: metrics.askQuote, text: 'ASK', align: 'left' as const, direction: 1 },
  ]
  for (const { price, text, align, direction } of quotes) {
    if (price === null || !isVisible(price, domain)) continue
    const position = Math.round(x.map(price)) + 0.5
    context.strokeStyle = CHART.maker
    context.lineWidth = 2
    context.beginPath()
    context.moveTo(position, TOP - 8)
    context.lineTo(position, floor)
    context.stroke()
    context.fillStyle = CHART.maker
    context.beginPath()
    context.moveTo(position, TOP - 8)
    context.lineTo(position + direction * 8, TOP - 4)
    context.lineTo(position, TOP)
    context.fill()
    context.textAlign = align
    context.fillStyle = CHART.makerInk
    context.fillText(`${text} ${formatPrice(price, 2)}`, position + direction * 12, TOP - 4)
  }
}

function drawAxes(
  context: CanvasRenderingContext2D, { x, y, domain, floor }: Geometry, width: number, peak: number,
): void {
  context.font = CHART.font
  context.textBaseline = 'middle'
  context.lineWidth = 1
  for (const value of niceTicks([0, peak], 3)) {
    if (value === 0) continue
    const position = Math.round(y.map(value)) + 0.5
    context.strokeStyle = CHART.grid
    context.beginPath()
    context.moveTo(0, position)
    context.lineTo(width, position)
    context.stroke()
    context.textAlign = 'left'
    context.fillStyle = CHART.soft
    context.fillText(`${value / 1000}k`, 4, position - 7)
  }
  context.textAlign = 'center'
  context.fillStyle = CHART.soft
  for (const price of niceTicks(domain, 4, 1)) {
    const position = x.map(price)
    if (position > 20 && position < width - 20) {
      context.fillText(formatPrice(price, 2), position, floor + BOTTOM / 2 + 1)
    }
  }
}

function drawFairValue(
  context: CanvasRenderingContext2D, fairValue: number, { x, domain, floor }: Geometry,
): void {
  if (!isVisible(fairValue, domain)) return
  context.strokeStyle = CHART.value
  context.lineWidth = 2
  context.setLineDash([5, 4])
  context.beginPath()
  context.moveTo(x.map(fairValue), TOP)
  context.lineTo(x.map(fairValue), floor)
  context.stroke()
  context.setLineDash([])
}

function drawHover(surface: Surface, frame: Frame, { x }: Geometry): void {
  const { context, pointer, height } = surface
  if (!pointer) return
  const price = Math.round(x.invert(pointer.x))
  const isBid = price <= frame.market.mid
  const total = isBid
    ? cumulativeTo(frame.market.bids, (level) => level >= price)
    : cumulativeTo(frame.market.asks, (level) => level <= price)
  const position = Math.round(x.map(price)) + 0.5
  context.strokeStyle = '#71717a'
  context.lineWidth = 1
  context.beginPath()
  context.moveTo(position, TOP)
  context.lineTo(position, height - BOTTOM)
  context.stroke()
  drawTooltip(surface, formatPrice(price, 2), [{
    label: isBid ? 'Bids to here' : 'Asks to here',
    value: formatShares(total),
    colour: isBid ? CHART.bid : CHART.ask,
  }])
}

interface Props {
  readonly client: SimulationClient
  readonly showFairValue: boolean
}

export function DepthChart({ client, showFairValue }: Props) {
  const viewRef = useRef<View | null>(null)
  const draw = useCallback((surface: Surface) => {
    const { context, width, height } = surface
    const frame = client.latest
    if (!frame) return false
    const previous = viewRef.current
    const view = nextView(previous, frame)
    viewRef.current = view

    const domain: Range = [view.centre - HALF_WINDOW_TICKS, view.centre + HALF_WINDOW_TICKS]
    const floor = height - BOTTOM
    const geometry: Geometry = {
      domain, floor, x: linearScale(domain, [0, width]), y: linearScale([0, view.peak * 1.05], [floor, TOP]),
    }
    drawAxes(context, geometry, width, view.peak)
    context.save()
    context.beginPath()
    context.rect(0, TOP, width, floor - TOP)
    context.clip()
    drawSide(context, frame.market.bids, 'BID', geometry, 0)
    drawSide(context, frame.market.asks, 'ASK', geometry, width)
    context.restore()
    if (showFairValue) drawFairValue(context, frame.market.fairValue, geometry)
    drawMakerMarkers(context, frame.metrics, geometry)
    drawHover(surface, frame, geometry)
    return isMoving(previous, view)
  }, [client, showFairValue])

  return (
    <CanvasSurface
      client={client}
      draw={draw}
      label="Cumulative bid and ask depth around the mid price, with the bot's resting orders marked"
    />
  )
}
