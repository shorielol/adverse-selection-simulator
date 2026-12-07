import { useEffect, useRef } from 'react'
import type { SimulationClient } from '../state/simulation-client.ts'

export interface Pointer {
  readonly x: number
  readonly y: number
}

export interface Surface {
  readonly context: CanvasRenderingContext2D
  readonly width: number
  readonly height: number
  readonly pointer: Pointer | null
}

/** Returns true while it still has an animation to finish. */
export type DrawFunction = (surface: Surface) => boolean

interface Props {
  readonly client: SimulationClient
  readonly draw: DrawFunction
  readonly label: string
}

/** A sharp, resizing canvas that repaints only when something has changed. */
export function CanvasSurface({ client, draw, label }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return

    let width = 0
    let height = 0
    let pointer: Pointer | null = null
    let dirty = true
    let drawnVersion = -1
    let request = 0

    const resize = () => {
      const ratio = window.devicePixelRatio || 1
      width = canvas.clientWidth
      height = canvas.clientHeight
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      dirty = true
    }
    const paint = () => {
      request = requestAnimationFrame(paint)
      if (width === 0 || height === 0) return
      if (!dirty && client.version === drawnVersion) return
      drawnVersion = client.version
      context.clearRect(0, 0, width, height)
      dirty = draw({ context, width, height, pointer })
    }
    const movePointer = (event: PointerEvent) => {
      pointer = { x: event.offsetX, y: event.offsetY }
      dirty = true
    }
    const clearPointer = () => {
      pointer = null
      dirty = true
    }

    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    canvas.addEventListener('pointermove', movePointer)
    canvas.addEventListener('pointerleave', clearPointer)
    void document.fonts.ready.then(() => { dirty = true })
    request = requestAnimationFrame(paint)
    return () => {
      cancelAnimationFrame(request)
      observer.disconnect()
      canvas.removeEventListener('pointermove', movePointer)
      canvas.removeEventListener('pointerleave', clearPointer)
    }
  }, [client, draw])

  return (
    <div className="relative min-h-0 flex-1">
      <canvas ref={canvasRef} role="img" aria-label={label} className="absolute inset-0 size-full" />
    </div>
  )
}
