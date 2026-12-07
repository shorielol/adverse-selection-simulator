import { Dices } from 'lucide-react'
import { useState, type FormEvent } from 'react'

const MAX_SEED = 999_999

interface Props {
  readonly seed: number
  readonly onChange: (seed: number) => void
}

/** Typing edits a draft. The session restarts only on Enter or when focus leaves. */
export function SeedField({ seed, onChange }: Props) {
  const [draft, setDraft] = useState<string | null>(null)

  const commit = () => {
    const next = Number(draft)
    const isValid = draft !== null && /^\d+$/.test(draft) && next <= MAX_SEED
    setDraft(null)
    if (isValid && next !== seed) onChange(next)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    commit()
  }
  const randomise = () => {
    setDraft(null)
    onChange(Math.floor(Math.random() * (MAX_SEED + 1)))
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-2 text-xs">
      <label htmlFor="seed" className="flex-1">Random seed</label>
      <input
        id="seed"
        inputMode="numeric"
        maxLength={6}
        value={draft ?? String(seed)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        className="numeric h-7 w-20 rounded-sm border border-line bg-raised px-2 text-right"
      />
      <button
        type="button"
        onClick={randomise}
        aria-label="Use a new random seed"
        title="Use a new random seed"
        className="grid size-7 place-items-center rounded-sm border border-line text-soft hover:text-ink"
      >
        <Dices size={14} aria-hidden />
      </button>
    </form>
  )
}
