import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'

const RESERVATION = '<math display="block"><mi>r</mi><mo>=</mo><mi>s</mi><mo>−</mo><mi>q</mi><mi>γ</mi><msup><mi>σ</mi><mn>2</mn></msup><mo>(</mo><mi>T</mi><mo>−</mo><mi>t</mi><mo>)</mo></math>'
const SPREAD = '<math display="block"><msup><mi>δ</mi><mi>a</mi></msup><mo>+</mo><msup><mi>δ</mi><mi>b</mi></msup><mo>=</mo><mi>γ</mi><msup><mi>σ</mi><mn>2</mn></msup><mo>(</mo><mi>T</mi><mo>−</mo><mi>t</mi><mo>)</mo><mo>+</mo><mfrac><mn>2</mn><mi>γ</mi></mfrac><mi>ln</mi><mrow><mo>(</mo><mn>1</mn><mo>+</mo><mfrac><mi>γ</mi><mi>k</mi></mfrac><mo>)</mo></mrow><mo>+</mo><mtext>toxicity</mtext></math>'

/** Only ever given the constant strings above. */
function Equation({ markup }: { readonly markup: string }) {
  return (
    <div
      className="my-3 overflow-x-auto rounded-sm border border-line bg-surface px-3 py-4 text-lg"
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  )
}

function Note({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="mb-1.5 text-sm font-semibold text-ink">{title}</h3>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  )
}

interface Props {
  readonly open: boolean
  readonly onClose: () => void
}

export function MethodologyDrawer({ open, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (open && !dialog?.open) dialog?.showModal()
    if (!open && dialog?.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(event) => { if (event.target === ref.current) onClose() }}
      aria-labelledby="methodology-title"
      className="my-0 mr-0 ml-auto h-dvh max-h-none w-full max-w-xl border-l border-line bg-raised text-ink backdrop:bg-black/50"
    >
      <div className="min-h-full px-6 py-5 text-[13px] leading-[1.65] text-zinc-300">
        <div className="flex items-center justify-between">
          <h2 id="methodology-title" className="text-lg font-semibold text-ink">How this works</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-8 place-items-center rounded-sm text-soft hover:text-ink">
            <X size={18} aria-hidden />
          </button>
        </div>

        <p className="mt-3">
          A market maker offers to buy a little below the mid and sell a little above it. When buyers
          and sellers arrive at random, it keeps the difference. Some of them know something, though,
          and they only trade when the bot's price is wrong. That loss is adverse selection.
        </p>

        <Note title="Price formation">
          <p>
            Every price here comes out of a matching engine with price-time priority. Better prices
            trade first, and at the same price the earlier order trades first. No random walk is
            drawn on the public price. It moves only when orders arrive, trade or
            are withdrawn.
          </p>
          <p>
            Behind it sits a fair value V that only informed traders can see. They buy when V is
            above the best ask, sell when it is below the best bid, and never trade at a price worse
            than V. Press the eye icon to see what they see.
          </p>
        </Note>

        <Note title="Reservation price">
          <p>
            Avellaneda and Stoikov (2008) ask what the stock is worth to a dealer who already holds q
            units of it and dislikes risk.
          </p>
          <Equation markup={RESERVATION} />
          <p>
            A long dealer values the next share below the mid s, so both quotes shift down. Its ask
            becomes attractive, its bid does not, and the position drains. Here q counts 500-share
            clips, σ is the volatility the bot has measured, and T − t is fixed at 10 seconds because
            this market never closes.
          </p>
        </Note>

        <Note title="Spread">
          <Equation markup={SPREAD} />
          <p>
            The first term pays for holding risk. The second trades a wider margin against fewer
            fills, with k = 0.5 per tick. I added the third: it grows with volatility and with VPIN, a
            measure of how one-sided recent volume has been. The bot quotes half the spread on each
            side of r.
          </p>
          <p>
            The naive strategy takes this spread at σ = 1 and γ = 0.1 and never changes it. Both
            strategies stop adding at 10,000 shares.
          </p>
        </Note>

        <Note title="Where the P&L goes">
          <p>
            Spread capture is the distance between each fill and the mid the bot saw when it chose
            that quote. Adverse selection is any move from then until five seconds after the fill.
            Later moves on stock it still holds are inventory carry. The three add up to total P&L
            exactly, and hovering over the chart shows each one.
          </p>
        </Note>

        <Note title="What 200 sessions per market show">
          <table className="numeric w-full text-xs">
            <thead className="text-left font-sans text-soft">
              <tr className="border-b border-line">
                <th className="py-1.5 font-medium">Mean P&L, 10 minutes</th>
                <th className="text-right font-medium">Naive</th>
                <th className="text-right font-medium">A-S</th>
              </tr>
            </thead>
            <tbody>
              {[
                ['Calm', '+$12,627', '+$11,418'],
                ['Flash crash', '−$46,532', '+$1,766'],
                ['Latency trap', '−$7,887', '−$6,801'],
              ].map(([market, naive, skewed]) => (
                <tr key={market} className="border-b border-line">
                  <th className="py-1.5 text-left font-sans font-normal">{market}</th>
                  <td className="text-right">{naive}</td>
                  <td className="text-right">{skewed}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            In a calm market the naive bot wins, because skewing gives up margin to avoid a risk that
            never arrives. In the crash it buys all the way down. The latency trap beats both of them,
            and the gap between their averages there is within sampling error. Skew manages
            inventory. It cannot make a slow bot fast.
          </p>
        </Note>

        <Note title="Assumptions">
          <ul className="flex list-disc flex-col gap-1.5 pl-4">
            <li>One tick of time is 100 ms. Orders arrive as independent Poisson processes.</li>
            <li>
              The bot prices off other people's orders. If its own quotes counted, skewing them would
              move the mid, which would skew them again.
            </li>
            <li>
              Background traders learn V slowly, closing 2% of the gap per tick. In the latency trap
              the news is public and they close half of it, so the bot is racing.
            </li>
            <li>There are no fees, rebates, hidden orders or competing market makers.</li>
            <li>The same seed and the same actions at the same ticks always give the same session.</li>
            <li>
              I chose the parameters to make the mechanisms visible. They are not fitted to market
              data, so the dollar figures say nothing about a real trading desk.
            </li>
          </ul>
        </Note>

        <p className="mt-6 border-t border-line pt-3 text-xs text-soft">
          Avellaneda and Stoikov (2008), High-frequency trading in a limit order book. Glosten and
          Milgrom (1985), Bid, ask and transaction prices in a specialist market with heterogeneously
          informed traders. Easley, López de Prado and O'Hara (2012), Flow toxicity and liquidity in a
          high-frequency world. Budish, Cramton and Shim (2015), The high-frequency trading arms race.
        </p>
      </div>
    </dialog>
  )
}
