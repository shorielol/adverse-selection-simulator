import type { ReactNode } from 'react'
import { DEFAULT_PARAMS, PARAM_RANGES } from '../engine/presets.ts'
import { STEP_SECONDS, type StrategyId } from '../engine/types.ts'
import { formatPrice, formatRatio } from '../lib/format.ts'
import type { SimulationControls } from '../state/use-simulation.ts'
import { ParamSlider } from './param-slider.tsx'
import { PresetButtons } from './preset-buttons.tsx'
import { SeedField } from './seed-field.tsx'

const STRATEGIES: readonly { id: StrategyId; name: string; detail: string }[] = [
  { id: 'NAIVE', name: 'Naive symmetric', detail: 'Fixed spread' },
  { id: 'AVELLANEDA_STOIKOV', name: 'Avellaneda-Stoikov', detail: 'Inventory + toxicity skew' },
]

function Section({ title, action, children }: {
  readonly title: string
  readonly action?: ReactNode
  readonly children: ReactNode
}) {
  return (
    <section className="border-b border-line px-3 py-2.5 short:py-2">
      <div className="mb-1.5 flex items-center justify-between">
        <h2 className="text-xs font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function Signal({ label, value, title }: {
  readonly label: string
  readonly value: string
  readonly title: string
}) {
  return (
    <div className="flex justify-between gap-2" title={title}>
      <dt className="text-soft">{label}</dt>
      <dd className="numeric">{value}</dd>
    </div>
  )
}

export function ControlPanel({ controls }: { readonly controls: SimulationControls }) {
  const { params, frame, seed, changeParams, changeSeed, applyPreset } = controls
  const latencyMilliseconds = Math.round(params.latencySteps * STEP_SECONDS * 1000)
  const isNaive = params.strategy === 'NAIVE'
  return (
    <aside className="flex min-h-0 flex-col overflow-y-auto border-line lg:border-l" aria-label="Controls">
      <Section title="Quoting strategy">
        <div role="group" aria-label="Quoting strategy" className="grid grid-cols-2 gap-1.5">
          {STRATEGIES.map(({ id, name, detail }) => (
            <button
              key={id}
              type="button"
              aria-pressed={params.strategy === id}
              onClick={() => changeParams({ strategy: id })}
              className="rounded-sm border border-line px-2 py-1.5 text-left text-soft hover:text-ink aria-pressed:border-maker aria-pressed:bg-maker/15 aria-pressed:text-ink"
            >
              <span className="block text-xs font-medium">{name}</span>
              <span className="block text-[11px] leading-4 text-soft short:hidden">{detail}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Market and bot">
        <div className="flex flex-col gap-1">
          <ParamSlider
            label="Informed traders" symbol="φ" value={params.informedShare}
            range={PARAM_RANGES.informedShare} readout={`${Math.round(params.informedShare * 100)}%`}
            onChange={(informedShare) => changeParams({ informedShare })}
          />
          <ParamSlider
            label="Volatility" symbol="σ" value={params.volatility}
            range={PARAM_RANGES.volatility} readout={`${params.volatility.toFixed(1)} ticks/√s`}
            onChange={(volatility) => changeParams({ volatility })}
          />
          <ParamSlider
            label="Risk aversion" symbol="γ" value={params.riskAversion}
            range={PARAM_RANGES.riskAversion}
            readout={isNaive ? 'Not used' : params.riskAversion.toFixed(2)}
            disabled={isNaive}
            note={isNaive ? 'The naive strategy ignores risk aversion' : undefined}
            onChange={(riskAversion) => changeParams({ riskAversion })}
          />
          <ParamSlider
            label="Order arrivals" symbol="λ" value={params.arrivalRate}
            range={PARAM_RANGES.arrivalRate} readout={`${params.arrivalRate} per s`}
            onChange={(arrivalRate) => changeParams({ arrivalRate })}
          />
          <ParamSlider
            label="Quote latency" symbol="" value={params.latencySteps}
            range={PARAM_RANGES.latencySteps}
            readout={`${params.latencySteps} ${params.latencySteps === 1 ? 'tick' : 'ticks'} / ${latencyMilliseconds} ms`}
            onChange={(latencySteps) => changeParams({ latencySteps })}
          />
        </div>
      </Section>

      <Section
        title="Regime presets"
        action={
          <button
            type="button"
            onClick={() => changeParams({ ...DEFAULT_PARAMS, strategy: params.strategy })}
            className="text-[11px] text-soft underline underline-offset-2 hover:text-ink"
          >
            Restore defaults
          </button>
        }
      >
        <PresetButtons params={params} onApply={applyPreset} />
      </Section>

      <Section title="What the bot sees">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs">
          <Signal label="VPIN" value={formatRatio(frame?.market.vpin ?? null, 2)} title="Order flow toxicity: 0 is balanced, 1 is all one way" />
          <Signal label="Vol" value={formatRatio(frame?.market.realisedVol ?? null, 2)} title="Realized volatility, ticks per square-root second" />
          <Signal label="OBI" value={formatRatio(frame?.market.imbalance ?? null, 2)} title="Order book imbalance over the top five levels, from −1 (all asks) to 1 (all bids)" />
          <Signal label="Res." value={formatPrice(frame?.metrics.reservationPrice ?? null, 2)} title="Reservation price. Only Avellaneda-Stoikov has one." />
        </dl>
      </Section>

      <div className="px-3 py-2.5 short:py-2">
        <SeedField seed={seed} onChange={changeSeed} />
      </div>
    </aside>
  )
}
