import { useCallback } from 'react'
import { INVENTORY_CAP } from '../engine/market-maker.ts'
import { STEP_SECONDS } from '../engine/types.ts'
import { formatMoney, formatPrice, formatSignedShares } from '../lib/format.ts'
import type { HistoryBuffer, HistoryColumn } from '../state/history-buffer.ts'
import type { SimulationClient } from '../state/simulation-client.ts'
import type { ChartEvent } from '../worker/protocol.ts'
import { CanvasSurface, type Surface } from './canvas-surface.tsx'
import { drawTooltip, type TooltipRow } from './draw-tooltip.ts'
import {
  column, createTrack, drawGrid, drawLegend, drawLevel, drawSeries, fillBetween, type Track,
} from './draw-tracks.ts'
import { linearScale, niceTicks, paddedRange, type LinearScale, type Range } from './scales.ts'
import { CHART } from './theme.ts'

const LEFT = 12
const RIGHT_GUTTER = 72
const TIME_AXIS_HEIGHT = 22
const PRICE_SHARE = 0.44
const INVENTORY_SHARE = 0.22
const TRACK_GAP = 8
const MINIMUM_WINDOW_STEPS = 600
/** Below this the full P&L legend does not fit. */
const NARROW_WIDTH = 420
const MINIMUM_PRICE_SPAN_TICKS = 24
const MINIMUM_PNL_SPAN = 100
const INVENTORY_DOMAIN: Range = [-INVENTORY_CAP * 1.12, INVENTORY_CAP * 1.12]

function formatTime(step: number): string {
  const seconds = Math.round(step * STEP_SECONDS)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const compactShares = (value: number) =>
  `${formatSignedShares(value / 1000)}${value === 0 ? '' : 'k'}`

function timeDomain(history: HistoryBuffer): Range {
  const first = history.at('step', 0)
  return [first, Math.max(first + MINIMUM_WINDOW_STEPS, history.at('step', history.length - 1))]
}

function drawPriceTrack(
  context: CanvasRenderingContext2D, track: Track, history: HistoryBuffer, showFairValue: boolean,
): void {
  drawGrid(context, track, (ticks) => formatPrice(ticks, 2), 1)
  const bid = column(history, 'bidQuote')
  const ask = column(history, 'askQuote')
  fillBetween(context, track, history, ask, bid, 'rgb(59 130 246 / 0.16)')
  drawSeries(context, track, history, ask, { colour: CHART.maker, width: 1 })
  drawSeries(context, track, history, bid, { colour: CHART.maker, width: 1 })
  if (showFairValue) {
    drawSeries(context, track, history, column(history, 'fairValue'), {
      colour: CHART.value, width: 2, dashed: true,
    })
  }
  drawSeries(context, track, history, column(history, 'mid'), { colour: CHART.ink, width: 1.5 })
  drawLegend(context, track, 'Price', [
    { label: 'Public mid', colour: CHART.ink },
    ...(showFairValue ? [{ label: 'Fair value Vₜ', colour: CHART.value, dashed: true }] : []),
    { label: 'Bot bid and ask', colour: CHART.maker },
  ])
}

function drawInventoryTrack(
  context: CanvasRenderingContext2D, track: Track, history: HistoryBuffer,
): void {
  const inventory = column(history, 'inventory')
  const isCapped = Math.abs(inventory(history.length - 1)) >= INVENTORY_CAP
  drawGrid(context, track, compactShares)
  fillBetween(context, track, history, inventory, () => 0, 'rgb(59 130 246 / 0.2)')
  drawLevel(context, track, 0, CHART.zero)
  for (const cap of [INVENTORY_CAP, -INVENTORY_CAP]) {
    drawLevel(context, track, cap, isCapped ? CHART.ask : CHART.zero, true)
  }
  drawSeries(context, track, history, inventory, { colour: CHART.maker, width: 1.5 })
  drawLegend(context, track, 'Net inventory q', [
    {
      label: isCapped ? 'Position cap reached' : 'Position cap',
      colour: isCapped ? CHART.ask : CHART.zero,
      dashed: true,
    },
  ])
}

function drawPnlTrack(
  context: CanvasRenderingContext2D, track: Track, history: HistoryBuffer,
): void {
  const spread = column(history, 'spreadCapture')
  const losses = (i: number) => history.at('adverseSelection', i) + history.at('inventoryCarry', i)
  drawGrid(context, track, (value) => formatMoney(value, 0))
  fillBetween(context, track, history, spread, () => 0, 'rgb(16 185 129 / 0.18)')
  fillBetween(context, track, history, () => 0, losses, 'rgb(239 68 68 / 0.18)')
  drawLevel(context, track, 0, CHART.zero)
  drawSeries(context, track, history, spread, { colour: CHART.bid, width: 1.5 })
  drawSeries(context, track, history, losses, { colour: CHART.ask, width: 1.5 })
  drawSeries(context, track, history, column(history, 'totalPnl'), { colour: CHART.ink, width: 2 })
  drawLegend(context, track, 'P&L split', [
    { label: 'Total', colour: CHART.ink },
    { label: 'Spread capture', colour: CHART.bid },
    {
      label: track.right < NARROW_WIDTH ? 'Adverse + inventory' : 'Adverse selection + inventory',
      colour: CHART.ask,
    },
  ])
}

function pnlDomain(history: HistoryBuffer): Range {
  let [low, high] = history.range(['spreadCapture', 'totalPnl']) ?? [0, 0]
  for (let i = 0; i < history.length; i++) {
    const losses = history.at('adverseSelection', i) + history.at('inventoryCarry', i)
    low = Math.min(low, losses)
    high = Math.max(high, losses)
  }
  return paddedRange([Math.min(0, low), Math.max(0, high)], MINIMUM_PNL_SPAN, 0.06)
}

function drawTimeAxis(
  context: CanvasRenderingContext2D, x: LinearScale, domain: Range, right: number, y: number,
): void {
  context.font = CHART.font
  context.textBaseline = 'middle'
  context.textAlign = 'center'
  context.fillStyle = CHART.soft
  const halfMinutes = niceTicks([domain[0] / 300, domain[1] / 300], Math.max(2, right / 140), 1)
  for (const tick of halfMinutes) {
    const position = x.map(tick * 300)
    if (position > LEFT + 16 && position < right - 12) {
      context.fillText(formatTime(tick * 300), position, y)
    }
  }
}

function drawEvents(
  context: CanvasRenderingContext2D, events: readonly ChartEvent[], x: LinearScale,
  track: Track, bottom: number,
): void {
  context.font = CHART.labelFont
  context.textBaseline = 'top'
  context.lineWidth = 1
  for (const event of events) {
    const position = Math.round(x.map(event.step)) + 0.5
    context.strokeStyle = '#71717a'
    context.setLineDash([2, 3])
    context.beginPath()
    context.moveTo(position, track.top)
    context.lineTo(position, bottom)
    context.stroke()
    context.setLineDash([])
    const isNearEdge = position > track.right - 70
    context.textAlign = isNearEdge ? 'right' : 'left'
    const textX = position + (isNearEdge ? -5 : 5)
    const textWidth = context.measureText(event.label).width
    context.fillStyle = CHART.surface
    context.fillRect(isNearEdge ? textX - textWidth - 2 : textX - 2, track.top + 1, textWidth + 4, 14)
    context.fillStyle = CHART.soft
    context.fillText(event.label, textX, track.top + 2)
  }
}

function tooltipRows(history: HistoryBuffer, index: number, showFairValue: boolean): TooltipRow[] {
  const read = (name: HistoryColumn) => history.at(name, index)
  return [
    { label: 'Public mid', value: formatPrice(read('mid')), colour: CHART.ink },
    ...(showFairValue
      ? [{ label: 'Fair value', value: formatPrice(read('fairValue')), colour: CHART.value }]
      : []),
    {
      label: 'Bot quotes',
      value: `${formatPrice(read('bidQuote'), 2)} / ${formatPrice(read('askQuote'), 2)}`,
      colour: CHART.maker,
    },
    { label: 'Inventory', value: formatSignedShares(read('inventory')), colour: CHART.maker },
    { label: 'Total P&L', value: formatMoney(read('totalPnl'), 0), colour: CHART.ink },
    { label: 'Spread capture', value: formatMoney(read('spreadCapture'), 0), colour: CHART.bid },
    { label: 'Adverse selection', value: formatMoney(read('adverseSelection'), 0), colour: CHART.ask },
    { label: 'Inventory carry', value: formatMoney(read('inventoryCarry'), 0), colour: CHART.ask },
  ]
}

function drawCrosshair(
  surface: Surface, history: HistoryBuffer, x: LinearScale, right: number, bottom: number,
  showFairValue: boolean,
): void {
  const { context, pointer } = surface
  if (!pointer || pointer.x < LEFT || pointer.x > right) return
  const step = Math.round(x.invert(pointer.x))
  const index = Math.max(0, Math.min(history.length - 1, step - history.at('step', 0)))
  const position = Math.round(x.map(history.at('step', index))) + 0.5
  context.strokeStyle = '#71717a'
  context.lineWidth = 1
  context.beginPath()
  context.moveTo(position, 0)
  context.lineTo(position, bottom)
  context.stroke()
  drawTooltip(surface, formatTime(history.at('step', index)), tooltipRows(history, index, showFairValue))
}

function drawChart(surface: Surface, client: SimulationClient, showFairValue: boolean): void {
  const { context, width, height } = surface
  const { history } = client
  if (history.length === 0) return
  const right = width - RIGHT_GUTTER
  const bottom = height - TIME_AXIS_HEIGHT
  const domain = timeDomain(history)
  const x = linearScale(domain, [LEFT, right])

  const usable = bottom - 2 * TRACK_GAP
  const priceHeight = usable * PRICE_SHARE
  const inventoryHeight = usable * INVENTORY_SHARE
  const priceColumns: HistoryColumn[] = ['mid', 'bidQuote', 'askQuote']
  const priceRange = history.range(showFairValue ? [...priceColumns, 'fairValue'] : priceColumns)
  const box = { left: LEFT, right }
  const price = createTrack(
    { ...box, top: 0, height: priceHeight }, x,
    paddedRange(priceRange ?? [0, 0], MINIMUM_PRICE_SPAN_TICKS, 0.08),
  )
  const inventoryTop = priceHeight + TRACK_GAP
  const inventory = createTrack(
    { ...box, top: inventoryTop, height: inventoryHeight }, x, INVENTORY_DOMAIN,
  )
  const pnlTop = inventoryTop + inventoryHeight + TRACK_GAP
  const pnl = createTrack({ ...box, top: pnlTop, height: bottom - pnlTop }, x, pnlDomain(history))

  drawPriceTrack(context, price, history, showFairValue)
  drawInventoryTrack(context, inventory, history)
  drawPnlTrack(context, pnl, history)
  drawTimeAxis(context, x, domain, right, height - TIME_AXIS_HEIGHT / 2)
  drawEvents(context, client.events, x, price, bottom)
  drawCrosshair(surface, history, x, right, bottom, showFairValue)
}

interface Props {
  readonly client: SimulationClient
  readonly showFairValue: boolean
}

export function TimeSeriesChart({ client, showFairValue }: Props) {
  const draw = useCallback((surface: Surface) => {
    drawChart(surface, client, showFairValue)
    return false
  }, [client, showFairValue])
  return (
    <CanvasSurface
      client={client}
      draw={draw}
      label="Price with the bot's quotes, net inventory, and P&L split into spread capture and losses, over simulated time"
    />
  )
}
