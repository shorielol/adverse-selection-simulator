import type { PriceLevel } from '../engine/types.ts'
import { formatPrice, formatShares } from '../lib/format.ts'
import { useElementHeight } from '../lib/use-element-height.ts'
import type { Frame } from '../worker/protocol.ts'

const ROW_HEIGHT = 20
const COLUMNS = 'grid grid-cols-[1fr_72px_1fr]'

interface CellProps {
  readonly level: PriceLevel | undefined
  readonly side: 'BID' | 'ASK'
  readonly largest: number
}

function SizeCell({ level, side, largest }: CellProps) {
  if (!level) return <div />
  const isBid = side === 'BID'
  return (
    <div className={`relative flex items-center gap-1 px-2 ${isBid ? 'justify-end' : 'flex-row-reverse justify-end'}`}>
      <div
        className={`absolute inset-y-px ${isBid ? 'right-0 bg-bid/20' : 'left-0 bg-ask/20'}`}
        style={{ width: `${(100 * level.totalSize) / largest}%` }}
      />
      {level.mmSize > 0 && (
        <span className="relative shrink-0 whitespace-nowrap rounded-xs bg-maker px-1 text-[11px] leading-4 text-white">
          Bot {formatShares(level.mmSize)}
        </span>
      )}
      <span className="relative">{formatShares(level.totalSize)}</span>
    </div>
  )
}

/** One row per tick around the mid, so gaps left by a sweep stay visible. */
export function OrderLadder({ frame }: { readonly frame: Frame | null }) {
  const { ref, height } = useElementHeight<HTMLDivElement>()
  const rowCount = Math.floor(height / ROW_HEIGHT)
  const market = frame?.market
  const top = Math.floor(market?.mid ?? 0) + Math.floor(rowCount / 2)
  const prices = market ? Array.from({ length: rowCount }, (_, i) => top - i) : []
  const bids = new Map(market?.bids.map((level) => [level.price, level]))
  const asks = new Map(market?.asks.map((level) => [level.price, level]))
  const largest = Math.max(
    1, ...prices.map((price) => Math.max(bids.get(price)?.totalSize ?? 0, asks.get(price)?.totalSize ?? 0)),
  )
  return (
    <div className="numeric flex min-h-0 flex-1 flex-col text-xs">
      <div className={`${COLUMNS} border-b border-line py-1 font-sans text-[11px] text-soft`}>
        <span className="px-2 text-right">Bid size</span>
        <span className="text-center">Price</span>
        <span className="px-2">Ask size</span>
      </div>
      <div ref={ref} className="min-h-0 flex-1 overflow-hidden" data-testid="ladder">
        {prices.map((price) => {
          const bid = bids.get(price)
          const ask = asks.get(price)
          const isMaker = (bid?.mmSize ?? 0) + (ask?.mmSize ?? 0) > 0
          const tone = bid ? 'text-bid' : ask ? 'text-ask' : 'text-zinc-500'
          return (
            <div
              key={price}
              style={{ height: ROW_HEIGHT }}
              className={`${COLUMNS} ${isMaker ? 'bg-maker/15 outline-1 -outline-offset-1 outline-maker/70' : ''}`}
            >
              <SizeCell level={bid} side="BID" largest={largest} />
              <span className={`text-center leading-5 ${tone}`}>{formatPrice(price, 2)}</span>
              <SizeCell level={ask} side="ASK" largest={largest} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
