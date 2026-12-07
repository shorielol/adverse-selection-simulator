import { PRESETS, type Preset } from '../engine/presets.ts'
import type { SimulationParams } from '../engine/types.ts'

interface Props {
  readonly params: SimulationParams
  readonly onApply: (preset: Preset) => void
}

/** A preset stays lit until any setting it controls is changed. */
function isActive(preset: Preset, params: SimulationParams): boolean {
  const { strategy: _, ...market } = preset.params
  return Object.entries(market).every(
    ([key, value]) => params[key as keyof SimulationParams] === value,
  )
}

export function PresetButtons({ params, onApply }: Props) {
  return (
    <div className="flex flex-col gap-1.5">
      {PRESETS.map((preset) => (
        <button
          key={preset.id}
          type="button"
          aria-pressed={isActive(preset, params)}
          title={preset.summary}
          onClick={() => onApply(preset)}
          className="rounded-sm border border-line px-2.5 py-1.5 text-left hover:bg-raised aria-pressed:border-zinc-400 aria-pressed:bg-raised"
        >
          <span className="block text-xs font-medium">{preset.name}</span>
          <span className="block text-[11px] leading-4 text-soft short:hidden">{preset.summary}</span>
        </button>
      ))}
    </div>
  )
}
