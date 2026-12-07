import { BookOpen } from 'lucide-react'
import { useState } from 'react'
import { DepthChart } from './charts/depth-chart.tsx'
import { TimeSeriesChart } from './charts/time-series-chart.tsx'
import { ControlPanel } from './components/control-panel.tsx'
import { MethodologyDrawer } from './components/methodology-drawer.tsx'
import { OrderLadder } from './components/order-ladder.tsx'
import { PlaybackControls } from './components/playback-controls.tsx'
import { TelemetryBar } from './components/telemetry-bar.tsx'
import { useSimulation } from './state/use-simulation.ts'

function ErrorPanel({ reason, onRestart }: {
  readonly reason: string
  readonly onRestart: () => void
}) {
  return (
    <div role="alert" className="fixed inset-x-0 top-4 z-10 mx-auto flex w-fit items-center gap-4 rounded-sm border border-ask bg-raised px-4 py-3 text-sm">
      <span>The simulation stopped: {reason}</span>
      <button type="button" onClick={onRestart} className="rounded-sm bg-ink px-3 py-1 text-xs font-semibold text-surface">
        Restart
      </button>
    </div>
  )
}

export function App() {
  const controls = useSimulation()
  const { client, frame, error } = controls
  const [showFairValue, setShowFairValue] = useState(false)
  const [isMethodologyOpen, setMethodologyOpen] = useState(false)

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      {error && <ErrorPanel reason={error} onRestart={controls.restartWorker} />}
      <header className="border-b border-line">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line px-3 py-2">
          <div className="flex items-center gap-4">
            <h1 className="text-sm font-semibold">Pickoff</h1>
            <button
              type="button"
              onClick={() => setMethodologyOpen(true)}
              className="flex h-8 items-center gap-1.5 text-xs text-soft hover:text-ink"
            >
              <BookOpen size={14} aria-hidden />
              How this works
            </button>
          </div>
          <PlaybackControls controls={controls} />
        </div>
        <TelemetryBar
          frame={frame}
          showFairValue={showFairValue}
          onToggleFairValue={() => setShowFairValue((shown) => !shown)}
        />
      </header>
      <main className="grid min-h-0 flex-1 lg:grid-cols-[300px_minmax(0,1fr)_296px]">
        <section className="flex h-[640px] min-h-0 flex-col border-b border-line lg:h-auto lg:border-r lg:border-b-0" aria-label="Order book">
          <h2 className="px-3 pt-2 text-xs font-semibold">Cumulative depth</h2>
          <div className="flex min-h-0 flex-[2] border-b border-line">
            <DepthChart client={client} showFairValue={showFairValue} />
          </div>
          <div className="flex min-h-0 flex-[3]">
            <OrderLadder frame={frame} />
          </div>
        </section>
        <section className="flex h-[640px] min-h-0 flex-col border-b border-line pt-1 lg:h-auto lg:border-b-0" aria-label="Price, inventory and P&L">
          <TimeSeriesChart client={client} showFairValue={showFairValue} />
        </section>
        <ControlPanel controls={controls} />
      </main>
      <MethodologyDrawer open={isMethodologyOpen} onClose={() => setMethodologyOpen(false)} />
    </div>
  )
}
