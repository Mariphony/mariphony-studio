export type ColormapId = 'ice' | 'magma'

export interface Spectrogram {
  frequencyHz: number[]
  timeS: number[]
  nF: number
  nT: number
  /** Row-major (frequency-major) dB values of length nF * nT. */
  db: Float32Array
  minDb: number
  maxDb: number
}

export interface SpectroTile {
  canvas: HTMLCanvasElement
  t0: number
  t1: number
  f0: number
  f1: number
}

export interface SpecView {
  t0: number
  t1: number
  f0: number
  f1: number
}

export interface SpecBox {
  t0: number
  t1: number
  f0: number
  f1: number
}

type ColorStop = [number, [number, number, number]]

const STOP_TABLES: Record<ColormapId, ColorStop[]> = {
  ice: [
    [0, [7, 9, 12]],
    [0.22, [10, 35, 48]],
    [0.48, [22, 88, 118]],
    [0.72, [56, 189, 248]],
    [0.9, [150, 226, 252]],
    [1, [240, 250, 255]],
  ],
  magma: [
    [0, [0, 0, 4]],
    [0.16, [34, 13, 72]],
    [0.34, [94, 26, 110]],
    [0.5, [155, 44, 96]],
    [0.66, [214, 70, 68]],
    [0.8, [243, 132, 34]],
    [0.92, [251, 193, 60]],
    [1, [252, 255, 164]],
  ],
}

const lutCache = new Map<ColormapId, Uint8Array>()

export function getLut(id: ColormapId): Uint8Array {
  const cached = lutCache.get(id)
  if (cached) return cached
  const stops = STOP_TABLES[id]
  const lut = new Uint8Array(256 * 3)
  for (let index = 0; index < 256; index += 1) {
    const position = index / 255
    let lower = stops[0]
    let upper = stops[stops.length - 1]
    for (let stop = 0; stop < stops.length - 1; stop += 1) {
      if (position >= stops[stop][0] && position <= stops[stop + 1][0]) {
        lower = stops[stop]
        upper = stops[stop + 1]
        break
      }
    }
    const span = Math.max(upper[0] - lower[0], 1e-9)
    const mix = Math.min(1, Math.max(0, (position - lower[0]) / span))
    for (let channel = 0; channel < 3; channel += 1) {
      lut[index * 3 + channel] = Math.round(
        lower[1][channel] + (upper[1][channel] - lower[1][channel]) * mix,
      )
    }
  }
  lutCache.set(id, lut)
  return lut
}

export function lutColor(lut: Uint8Array, norm: number): string {
  const index = Math.min(255, Math.max(0, Math.round(norm * 255))) * 3
  return `rgb(${lut[index]}, ${lut[index + 1]}, ${lut[index + 2]})`
}

export function dbColor(lut: Uint8Array, value: number, minDb: number, maxDb: number): string {
  const span = Math.max(maxDb - minDb, 1e-6)
  return lutColor(lut, Math.min(1, Math.max(0, (value - minDb) / span)))
}

export function makeSpectrogram(
  frequencyHz: number[],
  timeS: number[],
  db: Float32Array,
  range?: { minDb: number; maxDb: number },
): Spectrogram {
  let minDb = range?.minDb
  let maxDb = range?.maxDb
  if (minDb === undefined || maxDb === undefined) {
    const finite: number[] = []
    for (let index = 0; index < db.length; index += 1) {
      const value = db[index]
      if (Number.isFinite(value)) finite.push(value)
    }
    finite.sort((a, b) => a - b)
    minDb = finite[Math.floor(finite.length * 0.04)] ?? -100
    maxDb = finite[Math.floor(finite.length * 0.995)] ?? -40
    if (maxDb - minDb < 6) maxDb = minDb + 6
  }
  return {
    frequencyHz,
    timeS,
    nF: frequencyHz.length,
    nT: timeS.length,
    db,
    minDb,
    maxDb,
  }
}

function fractionalIndex(axis: number[], value: number): number {
  const last = axis.length - 1
  if (last <= 0) return 0
  if (value <= axis[0]) return 0
  if (value >= axis[last]) return last
  let low = 0
  let high = last
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if (axis[middle] <= value) low = middle
    else high = middle
  }
  const span = axis[high] - axis[low]
  return low + (span > 0 ? (value - axis[low]) / span : 0)
}

export function sampleDb(spec: Spectrogram, timeS: number, frequencyHz: number): number | null {
  const column = fractionalIndex(spec.timeS, timeS)
  const row = fractionalIndex(spec.frequencyHz, frequencyHz)
  const c0 = Math.floor(column)
  const r0 = Math.floor(row)
  const c1 = Math.min(spec.nT - 1, c0 + 1)
  const r1 = Math.min(spec.nF - 1, r0 + 1)
  const ct = column - c0
  const rt = row - r0
  const v00 = spec.db[r0 * spec.nT + c0]
  const v01 = spec.db[r0 * spec.nT + c1]
  const v10 = spec.db[r1 * spec.nT + c0]
  const v11 = spec.db[r1 * spec.nT + c1]
  if (![v00, v01, v10, v11].every(Number.isFinite)) return null
  const top = v00 + (v01 - v00) * ct
  const bottom = v10 + (v11 - v10) * ct
  return top + (bottom - top) * rt
}

const TILE_PIXEL_WIDTH = 256
const TILE_PIXEL_HEIGHT = 160

export function buildTiles(
  spec: Spectrogram,
  colormap: ColormapId,
  tilesX = 4,
  tilesY = 4,
): SpectroTile[] {
  const lut = getLut(colormap)
  const tiles: SpectroTile[] = []
  const tStart = spec.timeS[0] ?? 0
  const tEnd = spec.timeS[spec.nT - 1] ?? 1
  const fStart = spec.frequencyHz[0] ?? 0
  const fEnd = spec.frequencyHz[spec.nF - 1] ?? 1

  for (let ty = 0; ty < tilesY; ty += 1) {
    for (let tx = 0; tx < tilesX; tx += 1) {
      const t0 = tStart + ((tEnd - tStart) * tx) / tilesX
      const t1 = tStart + ((tEnd - tStart) * (tx + 1)) / tilesX
      const f0 = fStart + ((fEnd - fStart) * ty) / tilesY
      const f1 = fStart + ((fEnd - fStart) * (ty + 1)) / tilesY
      const canvas = document.createElement('canvas')
      // Tiles at the right/top edges overlap by one pixel row so seams do not appear.
      canvas.width = TILE_PIXEL_WIDTH + (tx < tilesX - 1 ? 1 : 0)
      canvas.height = TILE_PIXEL_HEIGHT + (ty < tilesY - 1 ? 1 : 0)
      const context = canvas.getContext('2d')
      if (!context) continue
      const image = context.createImageData(canvas.width, canvas.height)
      const span = Math.max(spec.maxDb - spec.minDb, 1e-6)
      for (let py = 0; py < canvas.height; py += 1) {
        const frequency = f1 - (py / TILE_PIXEL_HEIGHT) * (f1 - f0)
        const row = fractionalIndex(spec.frequencyHz, frequency)
        const r0 = Math.min(spec.nF - 1, Math.floor(row))
        const r1 = Math.min(spec.nF - 1, r0 + 1)
        const rt = row - r0
        for (let px = 0; px < canvas.width; px += 1) {
          const time = t0 + (px / TILE_PIXEL_WIDTH) * (t1 - t0)
          const column = fractionalIndex(spec.timeS, time)
          const c0 = Math.min(spec.nT - 1, Math.floor(column))
          const c1 = Math.min(spec.nT - 1, c0 + 1)
          const ct = column - c0
          const v00 = spec.db[r0 * spec.nT + c0]
          const v01 = spec.db[r0 * spec.nT + c1]
          const v10 = spec.db[r1 * spec.nT + c0]
          const v11 = spec.db[r1 * spec.nT + c1]
          let value = v00 + (v01 - v00) * ct
          if (Number.isFinite(v10) && Number.isFinite(v11)) {
            const bottom = v10 + (v11 - v10) * ct
            value = value + (bottom - value) * rt
          }
          if (!Number.isFinite(value)) value = spec.minDb
          const norm = Math.min(1, Math.max(0, (value - spec.minDb) / span))
          const colorIndex = Math.round(norm * 255) * 3
          const pixel = (py * canvas.width + px) * 4
          image.data[pixel] = lut[colorIndex]
          image.data[pixel + 1] = lut[colorIndex + 1]
          image.data[pixel + 2] = lut[colorIndex + 2]
          image.data[pixel + 3] = 255
        }
      }
      context.putImageData(image, 0, 0)
      tiles.push({ canvas, t0, t1, f0, f1 })
    }
  }
  return tiles
}

/* ---------- deterministic reference spectrogram ---------- */

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

export const REFERENCE_DURATION_S = 60
export const REFERENCE_MAX_FREQ_HZ = 12_000
export const REFERENCE_RECORDING_ID = 'REF.SCOTIAN.SHELF.01'

interface Snap {
  time: number
  strength: number
}

function snapTrains(): Snap[] {
  const random = mulberry32(20260417)
  const snaps: Snap[] = []
  let time = 1.5
  while (time < REFERENCE_DURATION_S - 1) {
    snaps.push({ time, strength: 0.4 + random() * 0.6 })
    time += 1.0 + random() * 2.1
  }
  return snaps
}

export function generateReferenceSpectrogram(): Spectrogram {
  const nF = 160
  const nT = 480
  const frequencyHz = Array.from(
    { length: nF },
    (_, index) => (index / (nF - 1)) * REFERENCE_MAX_FREQ_HZ,
  )
  const timeS = Array.from(
    { length: nT },
    (_, index) => (index / (nT - 1)) * REFERENCE_DURATION_S,
  )
  const db = new Float32Array(nF * nT)
  const random = mulberry32(7)
  const snaps = snapTrains()

  const tonals: { hz: number; gain: number; width: number }[] = [
    { hz: 120, gain: 36, width: 17 },
    { hz: 240, gain: 24, width: 18 },
    { hz: 360, gain: 17, width: 20 },
  ]

  for (let f = 0; f < nF; f += 1) {
    const freq = frequencyHz[f]
    // Ambient spectrum falls with frequency, with a low-frequency ship-noise floor.
    const ambient = -99 + 10 * Math.exp(-freq / 1400) - 3 * Math.log10(1 + freq / 1000)
    for (let t = 0; t < nT; t += 1) {
      const time = timeS[t]
      let level = ambient + (random() - 0.5) * 7

      for (const tonal of tonals) {
        const delta = (freq - tonal.hz) / tonal.width
        level += tonal.gain * Math.exp(-delta * delta) * (0.85 + 0.15 * Math.sin(time * 0.35))
      }

      // Humpback-like upsweep calls.
      const calls = [
        { start: 7.5, end: 11.5, fLo: 160, fHi: 420, gain: 31 },
        { start: 23, end: 26.5, fLo: 220, fHi: 700, gain: 27 },
        { start: 40.5, end: 45, fLo: 150, fHi: 360, gain: 33 },
      ]
      for (const call of calls) {
        if (time >= call.start && time <= call.end) {
          const progress = (time - call.start) / (call.end - call.start)
          const center = call.fLo + (call.fHi - call.fLo) * progress * progress
          const width = 20 + 12 * progress
          const delta = (freq - center) / width
          const envelope = Math.sin(Math.PI * progress) ** 0.6
          level += call.gain * envelope * Math.exp(-delta * delta)
          const harmonicDelta = (freq - center * 2) / (width * 1.6)
          level += call.gain * 0.45 * envelope * Math.exp(-harmonicDelta * harmonicDelta)
        }
      }

      // Fish chorus at 600-900 Hz between 29 s and 38 s.
      if (time >= 29 && time <= 38 && freq >= 560 && freq <= 940) {
        const pulse = 0.55 + 0.45 * Math.sin(time * 2 * Math.PI * 2.4)
        const band = Math.exp(-(((freq - 740) / 150) ** 2))
        level += 19 * band * pulse
      }

      // Mid-high fish chorus at 2.7-4.2 kHz between 49 s and 56 s.
      if (time >= 49 && time <= 56 && freq >= 2700 && freq <= 4200) {
        const pulse = 0.55 + 0.45 * Math.sin(time * 2 * Math.PI * 4.5)
        const band = Math.exp(-(((freq - 3450) / 380) ** 2))
        level += 15 * band * pulse
      }

      // Snapping shrimp impulses: short high-frequency bursts that avoid the tonal band.
      for (const snap of snaps) {
        const deltaT = time - snap.time
        if (deltaT >= 0 && deltaT < 1.2) {
          const decay = Math.exp(-deltaT / 0.09)
          const highWeight = 1 / (1 + Math.exp(-(freq - 3600) / 600))
          level += 19 * snap.strength * decay * highWeight
        }
      }

      db[f * nT + t] = Math.min(-38, Math.max(-112, level))
    }
  }

  return makeSpectrogram(frequencyHz, timeS, db, { minDb: -104, maxDb: -46 })
}

export function referenceSanitizerNotches(): number[] {
  return [120, 240, 360]
}
