import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { DEFAULT_PARAMS, type Preset } from '../engine/presets.ts'
import type { SimulationParams } from '../engine/types.ts'
import type { Speed } from '../worker/protocol.ts'
import { SimulationClient } from './simulation-client.ts'

const DEFAULT_SEED = 2027
const DEFAULT_SPEED: Speed = 5

/** Session state for the interface. The worker is told about each change as it happens. */
export function useSimulation() {
  const [client] = useState(() => new SimulationClient())
  const [params, setParams] = useState<SimulationParams>(DEFAULT_PARAMS)
  const [seed, setSeed] = useState(DEFAULT_SEED)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState<Speed>(DEFAULT_SPEED)
  const { frame, error } = useSyncExternalStore(client.subscribe, client.getSnapshot)

  useEffect(() => {
    client.connect()
    client.start(DEFAULT_SEED, DEFAULT_PARAMS)
    client.send({ type: 'SPEED', speed: DEFAULT_SPEED })
    client.send({ type: 'PLAYING', playing: true })
    return () => client.dispose()
  }, [client])

  const changeParams = useCallback((change: Partial<SimulationParams>) => {
    const next = { ...params, ...change }
    setParams(next)
    client.send({ type: 'PARAMS', params: next })
  }, [client, params])

  /** A preset restarts on the same seed, so two runs of it can be compared. */
  const applyPreset = useCallback((preset: Preset) => {
    const next = { ...params, ...preset.params }
    setParams(next)
    client.start(seed, next)
  }, [client, params, seed])

  const reset = useCallback(() => client.start(seed, params), [client, seed, params])

  const changeSeed = useCallback((next: number) => {
    setSeed(next)
    client.start(next, params)
  }, [client, params])

  const changePlaying = useCallback((next: boolean) => {
    setPlaying(next)
    client.send({ type: 'PLAYING', playing: next })
  }, [client])

  const changeSpeed = useCallback((next: Speed) => {
    setSpeed(next)
    client.send({ type: 'SPEED', speed: next })
  }, [client])

  const step = useCallback(() => client.send({ type: 'STEP' }), [client])

  const shock = useCallback(
    (fraction: number) => client.send({ type: 'SHOCK', fraction }), [client],
  )

  const restartWorker = useCallback(() => {
    client.connect()
    client.start(seed, params)
    client.send({ type: 'SPEED', speed })
    client.send({ type: 'PLAYING', playing })
  }, [client, seed, params, speed, playing])

  return {
    client, frame, error, params, seed, playing, speed,
    changeParams, applyPreset, reset, changeSeed, changePlaying, changeSpeed, step, shock,
    restartWorker,
  }
}

export type SimulationControls = ReturnType<typeof useSimulation>
