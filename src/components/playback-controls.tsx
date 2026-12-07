import { Pause, Play, RotateCcw, StepForward, TrendingDown, TrendingUp } from 'lucide-react'
import type { ReactNode } from 'react'
import { SHOCK_FRACTION } from '../engine/presets.ts'
import type { SimulationControls } from '../state/use-simulation.ts'
import { SPEEDS } from '../worker/protocol.ts'

const BUTTON =
  'flex h-8 items-center gap-1.5 whitespace-nowrap rounded-sm border border-line px-2.5 text-xs font-medium text-ink ' +
  'hover:bg-raised active:bg-line disabled:cursor-not-allowed disabled:text-zinc-500 disabled:hover:bg-transparent'
const ICON = { size: 14, 'aria-hidden': true } as const

interface ActionProps {
  readonly onClick: () => void
  readonly disabled?: boolean
  readonly title?: string
  readonly children: ReactNode
}

function Action({ onClick, disabled, title, children }: ActionProps) {
  return (
    <button type="button" className={BUTTON} onClick={onClick} disabled={disabled} title={title}>
      {children}
    </button>
  )
}

export function PlaybackControls({ controls }: { readonly controls: SimulationControls }) {
  const { playing, speed, changePlaying, changeSpeed, step, shock, reset } = controls
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => changePlaying(!playing)}
        className="flex h-8 w-20 items-center justify-center gap-1.5 rounded-sm bg-ink text-xs font-semibold text-surface hover:bg-zinc-300"
      >
        {playing ? <Pause {...ICON} /> : <Play {...ICON} />}
        {playing ? 'Pause' : 'Play'}
      </button>
      <Action onClick={step} disabled={playing} title={playing ? 'Pause first' : 'Advance 100 ms'}>
        <StepForward {...ICON} />
        Step +1 tick
      </Action>
      <div role="group" aria-label="Speed" className="flex h-8 rounded-sm border border-line">
        {SPEEDS.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={speed === option}
            onClick={() => changeSpeed(option)}
            className="numeric w-10 text-xs text-soft hover:text-ink aria-pressed:bg-line aria-pressed:text-ink"
          >
            {option}x
          </button>
        ))}
      </div>
      <Action onClick={() => shock(SHOCK_FRACTION)} title="Jump fair value up 2%. The public price does not move.">
        <TrendingUp {...ICON} className="text-bid" />
        News shock +2%
      </Action>
      <Action onClick={() => shock(-SHOCK_FRACTION)} title="Jump fair value down 2%. The public price does not move.">
        <TrendingDown {...ICON} className="text-ask" />
        News shock −2%
      </Action>
      <Action onClick={reset} title="Start again on the same seed">
        <RotateCcw {...ICON} />
        Reset session
      </Action>
    </div>
  )
}
