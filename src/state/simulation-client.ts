import { HistoryBuffer } from './history-buffer.ts'
import type { SimulationParams } from '../engine/types.ts'
import type { ChartEvent, Frame, WorkerCommand } from '../worker/protocol.ts'

/** Five simulated minutes of chart. */
const HISTORY_STEPS = 3_000
/** Text does not need 60 updates a second, and React should not have to supply them. */
const TEXT_INTERVAL_MILLISECONDS = 80

export interface ClientSnapshot {
  readonly frame: Frame | null
  readonly error: string | null
}

type CommandAfterStart = Exclude<WorkerCommand, { type: 'START' }>

/**
 * Owns the worker. Canvases read `history` and `latest` directly on animation frames;
 * React components subscribe to a throttled snapshot.
 */
export class SimulationClient {
  readonly history = new HistoryBuffer(HISTORY_STEPS)
  /** Increases whenever there is something new to draw. */
  version = 0
  latest: Frame | null = null
  events: readonly ChartEvent[] = []

  private worker: Worker | null = null
  private session = 0
  private snapshot: ClientSnapshot = { frame: null, error: null }
  private readonly listeners = new Set<() => void>()
  private notifyTimer: ReturnType<typeof setTimeout> | null = null

  connect(): void {
    this.dispose()
    const worker = new Worker(new URL('../worker/simulation-worker.ts', import.meta.url), {
      type: 'module',
    })
    worker.addEventListener('message', (event: MessageEvent<Frame>) => this.receive(event.data))
    worker.addEventListener('error', (event) => this.fail(event.message))
    worker.addEventListener('messageerror', () => this.fail('A message could not be read'))
    this.worker = worker
    this.snapshot = { frame: null, error: null }
  }

  dispose(): void {
    this.worker?.terminate()
    this.worker = null
    if (this.notifyTimer !== null) clearTimeout(this.notifyTimer)
    this.notifyTimer = null
  }

  start(seed: number, params: SimulationParams): void {
    this.session++
    this.worker?.postMessage({
      type: 'START', session: this.session, seed, params,
    } satisfies WorkerCommand)
  }

  send(command: CommandAfterStart): void {
    this.worker?.postMessage(command)
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): ClientSnapshot => this.snapshot

  private receive(frame: Frame): void {
    if (frame.session !== this.session) return
    if (this.latest?.session !== frame.session) {
      this.history.clear()
      this.events = []
    }
    for (const point of frame.points) this.history.push(point)
    const oldest = this.history.at('step', 0)
    if (frame.events.length > 0 || (this.events[0]?.step ?? Infinity) < oldest) {
      this.events = [...this.events, ...frame.events].filter((event) => event.step >= oldest)
    }
    this.latest = frame
    this.version++
    this.notifyTimer ??= setTimeout(() => this.notify(), TEXT_INTERVAL_MILLISECONDS)
  }

  private fail(reason: string): void {
    this.dispose()
    this.snapshot = { ...this.snapshot, error: reason || 'The simulation worker stopped' }
    this.listeners.forEach((listener) => listener())
  }

  private notify(): void {
    this.notifyTimer = null
    this.snapshot = { frame: this.latest, error: null }
    this.listeners.forEach((listener) => listener())
  }
}
