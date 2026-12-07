import { Simulation, type HistoryPoint } from '../engine/simulation.ts'
import { stepsDue } from './playback-clock.ts'
import type { ChartEvent, Frame, Speed, WorkerCommand } from './protocol.ts'

const TICK_MILLISECONDS = 1000 / 60

let simulation: Simulation | null = null
let session = 0
let playing = false
let speed: Speed = 1
let carry = 0
let lastTick = performance.now()

function publish(points: readonly HistoryPoint[], events: readonly ChartEvent[] = []): void {
  if (!simulation) return
  const frame: Frame = {
    session, market: simulation.market(), metrics: simulation.metrics(), points, events,
  }
  self.postMessage(frame)
}

function advance(steps: number): void {
  if (!simulation || steps === 0) return
  const points: HistoryPoint[] = []
  for (let i = 0; i < steps; i++) {
    simulation.step()
    points.push(simulation.historyPoint())
  }
  publish(points)
}

function tick(): void {
  const now = performance.now()
  const elapsed = now - lastTick
  lastTick = now
  if (!playing) return
  const due = stepsDue(elapsed, speed, carry)
  carry = due.carry
  advance(due.steps)
}

function handle(command: WorkerCommand): void {
  switch (command.type) {
    case 'START':
      session = command.session
      simulation = new Simulation(command.seed, command.params)
      carry = 0
      publish([simulation.historyPoint()])
      return
    case 'PARAMS': {
      if (!simulation) return
      const switched = simulation.params.strategy !== command.params.strategy
      simulation.setParams(command.params)
      if (!switched) return
      const label = command.params.strategy === 'NAIVE' ? 'Naive' : 'A-S'
      publish([], [{ step: simulation.market().step, label }])
      return
    }
    case 'PLAYING':
      playing = command.playing
      return
    case 'SPEED':
      speed = command.speed
      return
    case 'STEP':
      advance(1)
      return
    case 'SHOCK':
      if (!simulation) return
      simulation.shock(command.fraction)
      publish([], [{
        step: simulation.market().step,
        label: command.fraction > 0 ? 'News +2%' : 'News −2%',
      }])
  }
}

self.addEventListener('message', (event: MessageEvent<WorkerCommand>) => handle(event.data))
setInterval(tick, TICK_MILLISECONDS)
