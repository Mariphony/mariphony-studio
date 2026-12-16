import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  buildTiles,
  sampleDb,
  type ColormapId,
  type SpecBox,
  type SpecView,
  type Spectrogram,
} from '../lib/spectro'

export interface SpecAnnotation {
  id: string
  box: SpecBox
  label: string
}

interface SpectrogramCanvasProps {
  data: Spectrogram
  colormap: ColormapId
  view: SpecView
  fullBounds?: SpecView
  freqScale?: 'linear' | 'log'
  unitLabel?: string
  mode: 'pan' | 'tag'
  selection: SpecBox | null
  annotations?: SpecAnnotation[]
  onViewChange?: (view: SpecView) => void
  onSelect?: (box: SpecBox) => void
  static?: boolean
}

const MARGIN = { left: 46, right: 56, top: 18, bottom: 24 }
const TICK_COLOR = '#858590'
const AXIS_COLOR = 'rgba(255, 255, 255, 0.14)'
const MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace'

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

function formatFrequency(hz: number): string {
  if (hz >= 1000) return `${(hz / 1000).toFixed(hz >= 10000 ? 0 : 1)}k`
  return `${hz.toFixed(0)}`
}

function formatTime(seconds: number): string {
  return seconds >= 59.95 ? `${seconds.toFixed(1)}s` : `${seconds.toFixed(seconds < 10 ? 2 : 1)}s`
}

function freqRatio(f: number, f0: number, f1: number, scale: 'linear' | 'log'): number {
  if (scale === 'log') {
    const lo = Math.max(10, f0)
    const hi = Math.max(lo * 1.01, f1)
    return (Math.log10(Math.max(lo, f)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))
  }
  return (f - f0) / Math.max(f1 - f0, 1e-6)
}

function ratioToFreq(ratio: number, f0: number, f1: number, scale: 'linear' | 'log'): number {
  if (scale === 'log') {
    const lo = Math.max(10, f0)
    const hi = Math.max(lo * 1.01, f1)
    return 10 ** (Math.log10(lo) + ratio * (Math.log10(hi) - Math.log10(lo)))
  }
  return f0 + ratio * (f1 - f0)
}

export function SpectrogramCanvas({
  data,
  colormap,
  view,
  fullBounds,
  freqScale = 'linear',
  unitLabel = 'dB',
  mode,
  selection,
  annotations = [],
  onViewChange,
  onSelect,
  static: isStatic = false,
}: SpectrogramCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const readoutRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef(view)
  const cursorRef = useRef<{ x: number; y: number } | null>(null)
  const selectionRef = useRef(selection)
  const dragRef = useRef<{
    kind: 'pan' | 'tag'
    startX: number
    startY: number
    startView: SpecView
    startT: number
    startF: number
    currentT: number
    currentF: number
  } | null>(null)
  const drawRef = useRef<() => void>(() => {})

  useEffect(() => {
    viewRef.current = view
  }, [view])

  useEffect(() => {
    selectionRef.current = selection
  }, [selection])

  const tiles = useMemo(() => buildTiles(data, colormap), [data, colormap])

  useEffect(() => {
    const canvas = canvasRef.current
    const wrapper = wrapperRef.current
    if (!canvas || !wrapper) return
    const context = canvas.getContext('2d')
    if (!context) return

    const plotRect = (width: number, height: number) => ({
      x: MARGIN.left,
      y: MARGIN.top,
      width: Math.max(10, width - MARGIN.left - MARGIN.right),
      height: Math.max(10, height - MARGIN.top - MARGIN.bottom),
    })

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const width = wrapper.clientWidth
      const height = wrapper.clientHeight
      if (width <= 0 || height <= 0) return
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr)
        canvas.height = Math.round(height * dpr)
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.clearRect(0, 0, width, height)
      context.fillStyle = '#0A0A0D'
      context.fillRect(0, 0, width, height)

      const rect = plotRect(width, height)
      const current = viewRef.current
      const spanT = Math.max(current.t1 - current.t0, 1e-6)

      context.save()
      context.beginPath()
      context.rect(rect.x, rect.y, rect.width, rect.height)
      context.clip()
      context.fillStyle = '#07090C'
      context.fillRect(rect.x, rect.y, rect.width, rect.height)

      for (const tile of tiles) {
        if (tile.t1 <= current.t0 || tile.t0 >= current.t1) continue
        if (tile.f1 <= current.f0 || tile.f0 >= current.f1) continue
        const dx = rect.x + ((tile.t0 - current.t0) / spanT) * rect.width
        const dw = ((tile.t1 - tile.t0) / spanT) * rect.width
        if (freqScale === 'linear') {
          const r0 = freqRatio(tile.f0, current.f0, current.f1, 'linear')
          const r1 = freqRatio(tile.f1, current.f0, current.f1, 'linear')
          const dy = rect.y + (1 - r1) * rect.height
          const dh = (r1 - r0) * rect.height
          context.drawImage(tile.canvas, dx, dy, dw, dh)
        } else {
          // Resample tile rows cleanly onto logarithmic frequency coordinate
          const rows = tile.canvas.height
          const tileSpanF = Math.max(tile.f1 - tile.f0, 1e-6)
          for (let py = 0; py < rows; py += 1) {
            const fLow = tile.f1 - ((py + 1) / rows) * tileSpanF
            const fHigh = tile.f1 - (py / rows) * tileSpanF
            if (fHigh <= 10) continue
            const r0 = freqRatio(Math.max(10, fLow), current.f0, current.f1, 'log')
            const r1 = freqRatio(Math.max(10, fHigh), current.f0, current.f1, 'log')
            const sy = rect.y + (1 - r1) * rect.height
            const sh = Math.max(0.8, (r1 - r0) * rect.height + 0.5)
            context.drawImage(tile.canvas, 0, py, tile.canvas.width, 1, dx, sy, dw, sh)
          }
        }
      }

      // Annotation boxes.
      for (const annotation of annotations) {
        const x0 = rect.x + ((annotation.box.t0 - current.t0) / spanT) * rect.width
        const x1 = rect.x + ((annotation.box.t1 - current.t0) / spanT) * rect.width
        const y0 = rect.y + (1 - freqRatio(annotation.box.f1, current.f0, current.f1, freqScale)) * rect.height
        const y1 = rect.y + (1 - freqRatio(annotation.box.f0, current.f0, current.f1, freqScale)) * rect.height
        context.strokeStyle = 'rgba(250, 250, 250, 0.75)'
        context.lineWidth = 1
        context.setLineDash([3, 3])
        context.strokeRect(x0, y0, x1 - x0, y1 - y0)
        context.setLineDash([])
        context.fillStyle = 'rgba(250, 250, 250, 0.85)'
        context.font = `9px ${MONO}`
        context.textBaseline = 'bottom'
        context.fillText(annotation.label, Math.max(rect.x + 2, x0 + 3), Math.max(rect.y + 10, y0 - 3))
      }

      // Active selection box.
      const drag = dragRef.current
      let box: SpecBox | null = selectionRef.current
      if (drag && drag.kind === 'tag') {
        box = {
          t0: Math.min(drag.startT, drag.currentT),
          t1: Math.max(drag.startT, drag.currentT),
          f0: Math.min(drag.startF, drag.currentF),
          f1: Math.max(drag.startF, drag.currentF),
        }
      }
      if (box) {
        const x0 = rect.x + ((box.t0 - current.t0) / spanT) * rect.width
        const x1 = rect.x + ((box.t1 - current.t0) / spanT) * rect.width
        const y0 = rect.y + (1 - freqRatio(box.f1, current.f0, current.f1, freqScale)) * rect.height
        const y1 = rect.y + (1 - freqRatio(box.f0, current.f0, current.f1, freqScale)) * rect.height
        context.fillStyle = 'rgba(56, 189, 248, 0.1)'
        context.fillRect(x0, y0, x1 - x0, y1 - y0)
        context.strokeStyle = '#FAFAFA'
        context.lineWidth = 1
        context.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1)
      }

      // Crosshair.
      const cursor = cursorRef.current
      if (cursor && !isStatic) {
        const inPlot =
          cursor.x >= rect.x &&
          cursor.x <= rect.x + rect.width &&
          cursor.y >= rect.y &&
          cursor.y <= rect.y + rect.height
        if (inPlot) {
          context.strokeStyle = 'rgba(255, 255, 255, 0.22)'
          context.lineWidth = 1
          context.beginPath()
          context.moveTo(Math.round(cursor.x) + 0.5, rect.y)
          context.lineTo(Math.round(cursor.x) + 0.5, rect.y + rect.height)
          context.moveTo(rect.x, Math.round(cursor.y) + 0.5)
          context.lineTo(rect.x + rect.width, Math.round(cursor.y) + 0.5)
          context.stroke()
        }
      }
      context.restore()

      // Plot frame.
      context.strokeStyle = AXIS_COLOR
      context.lineWidth = 1
      context.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1)

      // Frequency ticks (left) and time ticks (bottom).
      context.font = `9px ${MONO}`
      context.fillStyle = TICK_COLOR
      context.textBaseline = 'middle'
      context.textAlign = 'right'
      const frequencyTicks = 5
      for (let tick = 0; tick <= frequencyTicks; tick += 1) {
        const ratio = tick / frequencyTicks
        const value = ratioToFreq(ratio, current.f0, current.f1, freqScale)
        const y = rect.y + rect.height - ratio * rect.height
        context.fillText(formatFrequency(value), rect.x - 6, y)
        context.strokeStyle = 'rgba(255, 255, 255, 0.1)'
        context.beginPath()
        context.moveTo(rect.x - 3, Math.round(y) + 0.5)
        context.lineTo(rect.x, Math.round(y) + 0.5)
        context.stroke()
      }
      context.textAlign = 'center'
      context.textBaseline = 'top'
      const timeTicks = Math.max(3, Math.min(8, Math.floor(rect.width / 110)))
      for (let tick = 0; tick <= timeTicks; tick += 1) {
        const value = current.t0 + ((current.t1 - current.t0) * tick) / timeTicks
        const x = rect.x + (tick / timeTicks) * rect.width
        context.fillText(formatTime(value), clamp(x, rect.x + 14, rect.x + rect.width - 14), rect.y + rect.height + 6)
      }
      context.textAlign = 'left'
      context.fillStyle = TICK_COLOR
      context.textBaseline = 'top'
      context.fillText(freqScale === 'log' ? 'Hz (log)' : 'Hz', 6, 4)

      // Cursor readout overlay.
      if (readoutRef.current) {
        if (cursor && !isStatic) {
          const time = current.t0 + ((cursor.x - rect.x) / rect.width) * spanT
          const ratioY = 1 - (cursor.y - rect.y) / rect.height
          const frequency = ratioToFreq(clamp(ratioY, 0, 1), current.f0, current.f1, freqScale)
          const inside =
            cursor.x >= rect.x &&
            cursor.x <= rect.x + rect.width &&
            cursor.y >= rect.y &&
            cursor.y <= rect.y + rect.height
          if (inside) {
            const db = sampleDb(data, time, frequency)
            readoutRef.current.textContent = `${time.toFixed(2)} s · ${frequency.toFixed(0)} Hz · ${
              db === null ? '—' : db.toFixed(1)
            } ${unitLabel}`
            readoutRef.current.style.opacity = '1'
          } else {
            readoutRef.current.style.opacity = '0'
          }
        } else {
          readoutRef.current.style.opacity = '0'
        }
      }
    }
    drawRef.current = draw
    draw()

    const observer = new ResizeObserver(() => draw())
    observer.observe(wrapper)
    return () => observer.disconnect()
  }, [annotations, data, freqScale, isStatic, tiles, unitLabel])

  useEffect(() => {
    drawRef.current()
  }, [view, selection, colormap, freqScale])

  const toData = (clientX: number, clientY: number) => {
    const wrapper = wrapperRef.current
    if (!wrapper) return null
    const bounds = wrapper.getBoundingClientRect()
    const x = clientX - bounds.left
    const y = clientY - bounds.top
    const plotWidth = Math.max(10, bounds.width - MARGIN.left - MARGIN.right)
    const plotHeight = Math.max(10, bounds.height - MARGIN.top - MARGIN.bottom)
    const current = viewRef.current
    const px = clamp(x, MARGIN.left, MARGIN.left + plotWidth)
    const py = clamp(y, MARGIN.top, MARGIN.top + plotHeight)
    const time = current.t0 + ((px - MARGIN.left) / plotWidth) * (current.t1 - current.t0)
    const ratioY = 1 - (py - MARGIN.top) / plotHeight
    const frequency = ratioToFreq(ratioY, current.f0, current.f1, freqScale)
    return { x, y, time, frequency }
  }

  const commitView = (next: SpecView) => {
    const bounds = fullBounds ?? {
      t0: data.timeS[0] ?? 0,
      t1: data.timeS[data.nT - 1] ?? 1,
      f0: data.frequencyHz[0] ?? 0,
      f1: data.frequencyHz[data.nF - 1] ?? 1,
    }
    const spanT = clamp(next.t1 - next.t0, (bounds.t1 - bounds.t0) / 200, bounds.t1 - bounds.t0)
    const spanF = clamp(next.f1 - next.f0, (bounds.f1 - bounds.f0) / 200, bounds.f1 - bounds.f0)
    const centerT = (next.t0 + next.t1) / 2
    const centerF = (next.f0 + next.f1) / 2
    const t0 = clamp(centerT - spanT / 2, bounds.t0, bounds.t1 - spanT)
    const f0 = clamp(centerF - spanF / 2, bounds.f0, bounds.f1 - spanF)
    const normalized = { t0, t1: t0 + spanT, f0, f1: f0 + spanF }
    viewRef.current = normalized
    onViewChange?.(normalized)
    drawRef.current()
  }

  const handleWheel = useEffectEvent((event: WheelEvent) => {
    if (isStatic) return
    const wrapper = wrapperRef.current
    if (!wrapper) return
    event.preventDefault()
    const bounds = wrapper.getBoundingClientRect()
    const plotWidth = Math.max(10, bounds.width - MARGIN.left - MARGIN.right)
    const plotHeight = Math.max(10, bounds.height - MARGIN.top - MARGIN.bottom)
    const px = clamp(event.clientX - bounds.left, MARGIN.left, MARGIN.left + plotWidth)
    const py = clamp(event.clientY - bounds.top, MARGIN.top, MARGIN.top + plotHeight)
    const current = viewRef.current
    const anchorT = current.t0 + ((px - MARGIN.left) / plotWidth) * (current.t1 - current.t0)
    const ratioF = 1 - (py - MARGIN.top) / plotHeight
    const anchorF = current.f0 + ratioF * (current.f1 - current.f0)
    const factor = event.deltaY < 0 ? 1 / 1.35 : 1.35
    const spanT = (current.t1 - current.t0) * factor
    const spanF = (current.f1 - current.f0) * factor
    const ratioT = (px - MARGIN.left) / plotWidth
    commitView({
      t0: anchorT - ratioT * spanT,
      t1: anchorT + (1 - ratioT) * spanT,
      f0: anchorF - ratioF * spanF,
      f1: anchorF + (1 - ratioF) * spanF,
    })
  })

  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper || isStatic) return
    const listener = (event: WheelEvent) => handleWheel(event)
    wrapper.addEventListener('wheel', listener, { passive: false })
    return () => wrapper.removeEventListener('wheel', listener)
  }, [isStatic])

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (isStatic) return
    const position = toData(event.clientX, event.clientY)
    if (!position) return
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic pointer events may not have an active pointer to capture.
    }
    dragRef.current = {
      kind: mode,
      startX: position.x,
      startY: position.y,
      startView: viewRef.current,
      startT: position.time,
      startF: position.frequency,
      currentT: position.time,
      currentF: position.frequency,
    }
    if (mode === 'tag') {
      selectionRef.current = null
      drawRef.current()
    }
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (isStatic) return
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const bounds = wrapper.getBoundingClientRect()
    cursorRef.current = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
    const drag = dragRef.current
    const position = toData(event.clientX, event.clientY)
    if (drag && position) {
      if (drag.kind === 'pan') {
        const plotWidth = Math.max(10, bounds.width - MARGIN.left - MARGIN.right)
        const plotHeight = Math.max(10, bounds.height - MARGIN.top - MARGIN.bottom)
        const spanT = drag.startView.t1 - drag.startView.t0
        const spanF = drag.startView.f1 - drag.startView.f0
        const deltaT = ((drag.startX - position.x) / plotWidth) * spanT
        const deltaF = ((position.y - drag.startY) / plotHeight) * spanF
        const next = {
          t0: drag.startView.t0 + deltaT,
          t1: drag.startView.t1 + deltaT,
          f0: drag.startView.f0 + deltaF,
          f1: drag.startView.f1 + deltaF,
        }
        viewRef.current = next
        drawRef.current()
        return
      }
      drag.currentT = position.time
      drag.currentF = position.frequency
    }
    drawRef.current()
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (isStatic) return
    const drag = dragRef.current
    dragRef.current = null
    if (!drag) return
    if (drag.kind === 'pan') {
      commitView(viewRef.current)
      return
    }
    const wrapper = wrapperRef.current
    if (wrapper) {
      const bounds = wrapper.getBoundingClientRect()
      const moved = Math.hypot(event.clientX - bounds.left - drag.startX, event.clientY - bounds.top - drag.startY)
      if (moved > 4) {
        const box: SpecBox = {
          t0: Math.min(drag.startT, drag.currentT),
          t1: Math.max(drag.startT, drag.currentT),
          f0: Math.min(drag.startF, drag.currentF),
          f1: Math.max(drag.startF, drag.currentF),
        }
        onSelect?.(box)
      }
    }
    drawRef.current()
  }

  const colorbarBackground =
    colormap === 'magma'
      ? 'linear-gradient(to top, #000004 0%, #220d48 16%, #5e1a6e 34%, #9b2c60 50%, #d64644 66%, #f38422 80%, #fbc13c 92%, #fcffa4 100%)'
      : undefined

  return (
    <div
      ref={wrapperRef}
      className={`spec-wrap ${isStatic ? 'spec-static' : mode === 'pan' ? 'mode-pan' : 'mode-tag'}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => {
        cursorRef.current = null
        drawRef.current()
      }}
      onDoubleClick={() => {
        if (isStatic) return
        const bounds = fullBounds ?? {
          t0: data.timeS[0] ?? 0,
          t1: data.timeS[data.nT - 1] ?? 1,
          f0: data.frequencyHz[0] ?? 0,
          f1: data.frequencyHz[data.nF - 1] ?? 1,
        }
        commitView(bounds)
      }}
    >
      <canvas ref={canvasRef} />
      <div className="spec-colorbar" aria-hidden="true">
        <span className="spec-colorbar-tick">{data.maxDb.toFixed(0)}</span>
        <span className="spec-colorbar-bar" style={colorbarBackground ? { background: colorbarBackground } : undefined} />
        <span className="spec-colorbar-tick">{data.minDb.toFixed(0)}</span>
      </div>
      <div ref={readoutRef} className="spec-readout" />
    </div>
  )
}
