import { Eye, EyeOff } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatMoney, formatPrice, formatRatio, formatSignedShares } from '../lib/format.ts'
import type { Frame } from '../worker/protocol.ts'

interface MetricProps {
  readonly label: string
  readonly value: string
  readonly tone?: string
  readonly title?: string
  readonly action?: ReactNode
}

function Metric({ label, value, tone = 'text-ink', title, action }: MetricProps) {
  return (
    <div className="min-w-0 border-l border-line px-3 first:border-l-0" title={title}>
      <dt className="flex h-5 items-center justify-between gap-1 whitespace-nowrap text-[11px] text-soft">
        {label}
        {action}
      </dt>
      <dd className={`numeric overflow-hidden whitespace-nowrap text-[15px] leading-6 ${tone}`}>{value}</dd>
    </div>
  )
}

/** Matches the sign the formatter prints, so a rounded zero stays neutral. */
function moneyTone(value: number | undefined, digits = 2): string {
  const rounded = Math.round((value ?? 0) * 10 ** digits)
  if (rounded === 0) return 'text-ink'
  return rounded > 0 ? 'text-bid' : 'text-ask'
}

interface Props {
  readonly frame: Frame | null
  readonly showFairValue: boolean
  readonly onToggleFairValue: () => void
}

export function TelemetryBar({ frame, showFairValue, onToggleFairValue }: Props) {
  const market = frame?.market
  const metrics = frame?.metrics
  const Icon = showFairValue ? EyeOff : Eye
  return (
    <dl className="grid grid-cols-3 gap-y-2 py-2 lg:grid-cols-9">
      <Metric label="Mid-price" value={formatPrice(market?.mid ?? null)} />
      <Metric
        label="Fair value"
        value={showFairValue ? formatPrice(market?.fairValue ?? null) : 'Hidden'}
        tone={showFairValue ? 'text-value-ink' : 'text-zinc-500'}
        title="What informed traders know and the bot does not"
        action={
          <button
            type="button"
            onClick={onToggleFairValue}
            aria-pressed={showFairValue}
            aria-label="Reveal fair value"
            className="-my-1 grid size-6 place-items-center rounded-sm text-soft hover:text-ink"
          >
            <Icon size={14} aria-hidden />
          </button>
        }
      />
      <Metric label="Spread (bps)" value={formatRatio(market?.spreadBps ?? null, 2)} />
      <Metric label="Net inventory (q)" value={formatSignedShares(metrics?.inventory ?? 0)} />
      <Metric
        label="Realized P&L" value={formatMoney(metrics?.realisedPnl ?? null)}
        tone={moneyTone(metrics?.realisedPnl)}
      />
      <Metric
        label="Unrealized P&L" value={formatMoney(metrics?.unrealisedPnl ?? null)}
        tone={moneyTone(metrics?.unrealisedPnl)}
      />
      <Metric
        label="Total P&L" value={formatMoney(metrics?.totalPnl ?? null)}
        tone={`font-semibold ${moneyTone(metrics?.totalPnl)}`}
      />
      <Metric
        label="Sharpe (hourly)" value={formatRatio(metrics?.sharpe ?? null, 2)}
        title="Mean over standard deviation of one-second P&L, scaled to one simulated hour. Needs 30 seconds of data."
      />
      <Metric
        label="P&L per share" value={formatMoney(metrics?.pnlPerShare ?? null, 4)}
        tone={moneyTone(metrics?.pnlPerShare ?? undefined, 4)}
      />
    </dl>
  )
}
