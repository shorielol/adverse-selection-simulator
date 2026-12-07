import { useId, type CSSProperties } from 'react'
import type { ParamRange } from '../engine/presets.ts'

interface Props {
  readonly label: string
  readonly symbol: string
  readonly value: number
  readonly range: ParamRange
  readonly readout: string
  readonly disabled?: boolean
  readonly note?: string
  readonly onChange: (value: number) => void
}

export function ParamSlider(props: Props) {
  const { label, symbol, value, range, readout, disabled = false, note, onChange } = props
  const id = useId()
  const filled = (100 * (value - range.min)) / (range.max - range.min)
  return (
    <div className={disabled ? 'opacity-50' : ''} title={note}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <label htmlFor={id} className="whitespace-nowrap">
          {label} <span className="numeric text-soft">{symbol}</span>
        </label>
        <output htmlFor={id} className="numeric whitespace-nowrap">{readout}</output>
      </div>
      <input
        id={id}
        type="range"
        className="slider disabled:cursor-not-allowed"
        style={{ '--filled': `${filled}%` } as CSSProperties}
        min={range.min}
        max={range.max}
        step={range.step}
        value={value}
        disabled={disabled}
        aria-valuetext={readout}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </div>
  )
}
