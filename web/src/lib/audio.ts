import { makeSpectrogram, type Spectrogram } from './spectro'

/* ---------- FFT / STFT ---------- */

export function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length
  let j = 0
  for (let i = 1; i < n; i += 1) {
    let bit = n >> 1
    for (; (j & bit) !== 0; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const tr = re[i]
      re[i] = re[j]
      re[j] = tr
      const ti = im[i]
      im[i] = im[j]
      im[j] = ti
    }
  }
  for (let length = 2; length <= n; length <<= 1) {
    const angle = (-2 * Math.PI) / length
    const wRe = Math.cos(angle)
    const wIm = Math.sin(angle)
    for (let start = 0; start < n; start += length) {
      let curRe = 1
      let curIm = 0
      for (let k = 0; k < length / 2; k += 1) {
        const even = start + k
        const odd = even + length / 2
        const tRe = re[odd] * curRe - im[odd] * curIm
        const tIm = re[odd] * curIm + im[odd] * curRe
        re[odd] = re[even] - tRe
        im[odd] = im[even] - tIm
        re[even] += tRe
        im[even] += tIm
        const nextRe = curRe * wRe - curIm * wIm
        curIm = curRe * wIm + curIm * wRe
        curRe = nextRe
      }
    }
  }
}

export interface StftOptions {
  nfft?: number
  hop?: number
  maxFrequencyHz?: number
}

export function stftDb(
  samples: Float32Array,
  sampleRate: number,
  options: StftOptions = {},
): Spectrogram {
  const nfft = options.nfft ?? 512
  const hop = options.hop ?? Math.max(1, Math.floor(nfft / 4))
  const maxFrequencyHz = options.maxFrequencyHz ?? sampleRate / 2
  const frames = Math.max(1, Math.floor((samples.length - 1) / hop) + 1)
  const window = new Float32Array(nfft)
  for (let index = 0; index < nfft; index += 1) {
    window[index] = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (nfft - 1))
  }
  const maxBin = Math.min(
    Math.floor(nfft / 2),
    Math.max(1, Math.floor((maxFrequencyHz / sampleRate) * nfft)),
  )
  const frequencyHz = Array.from(
    { length: maxBin + 1 },
    (_, index) => (index * sampleRate) / nfft,
  )
  const timeS = Array.from(
    { length: frames },
    (_, index) => (index * hop + nfft / 2) / sampleRate,
  )
  const db = new Float32Array((maxBin + 1) * frames)
  const re = new Float32Array(nfft)
  const im = new Float32Array(nfft)
  const scale = 1 / (nfft * nfft)

  for (let frame = 0; frame < frames; frame += 1) {
    const offset = frame * hop
    for (let index = 0; index < nfft; index += 1) {
      const sampleIndex = offset + index
      re[index] = (sampleIndex < samples.length ? samples[sampleIndex] : 0) * window[index]
      im[index] = 0
    }
    fft(re, im)
    for (let bin = 0; bin <= maxBin; bin += 1) {
      const power = (re[bin] * re[bin] + im[bin] * im[bin]) * scale
      db[bin * frames + frame] = 10 * Math.log10(power + 1e-14)
    }
  }
  return makeSpectrogram(frequencyHz, timeS, db)
}

/* ---------- notch filter & synthesis ---------- */

export function applyNotch(
  input: Float32Array,
  frequencyHz: number,
  sampleRate: number,
  qualityFactor = 30,
): Float32Array {
  const w0 = (2 * Math.PI * frequencyHz) / sampleRate
  const alpha = Math.sin(w0) / (2 * qualityFactor)
  const cosW0 = Math.cos(w0)
  const a0 = 1 + alpha
  const b0 = 1 / a0
  const b1 = (-2 * cosW0) / a0
  const b2 = 1 / a0
  const a1 = (-2 * cosW0) / a0
  const a2 = (1 - alpha) / a0
  const output = new Float32Array(input.length)
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  for (let index = 0; index < input.length; index += 1) {
    const x0 = input[index]
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    output[index] = y0
    x2 = x1
    x1 = x0
    y2 = y1
    y1 = y0
  }
  return output
}

export function applyNotchCascade(
  input: Float32Array,
  frequenciesHz: number[],
  sampleRate: number,
  qualityFactor = 30,
): Float32Array {
  let output = input
  for (const frequency of frequenciesHz) {
    output = applyNotch(output, frequency, sampleRate, qualityFactor)
  }
  return output
}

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

function fadeEdges(samples: Float32Array, fadeSamples = 240): void {
  const count = Math.min(fadeSamples, Math.floor(samples.length / 2))
  for (let index = 0; index < count; index += 1) {
    const gain = index / count
    samples[index] *= gain
    samples[samples.length - 1 - index] *= gain
  }
}

function normalizePeak(samples: Float32Array, peak: number): Float32Array {
  let max = 1e-9
  for (let index = 0; index < samples.length; index += 1) {
    max = Math.max(max, Math.abs(samples[index]))
  }
  const gain = peak / max
  for (let index = 0; index < samples.length; index += 1) samples[index] *= gain
  return samples
}

export const STEM_SAMPLE_RATE = 16_000
export const STEM_DURATION_S = 4

export interface StemSet {
  biophony: Float32Array
  geophony: Float32Array
  anthrophony: Float32Array
  sampleRate: number
}

export function synthesizeStems(
  sampleRate = STEM_SAMPLE_RATE,
  durationS = STEM_DURATION_S,
): StemSet {
  const length = Math.floor(sampleRate * durationS)
  const random = mulberry32(4411)
  const biophony = new Float32Array(length)
  const geophony = new Float32Array(length)
  const anthrophony = new Float32Array(length)

  // Geophony: low-passed hydrodynamic rumble with a slow swell.
  let lowState = 0
  for (let index = 0; index < length; index += 1) {
    const time = index / sampleRate
    const noise = random() * 2 - 1
    lowState += 0.012 * (noise - lowState)
    const swell = 0.65 + 0.35 * Math.sin(2 * Math.PI * 0.125 * time)
    geophony[index] = lowState * 14 * swell
  }

  // Anthrophony: vessel tonal drone layered over engine broadband noise.
  let engineState = 0
  for (let index = 0; index < length; index += 1) {
    const time = index / sampleRate
    const noise = random() * 2 - 1
    engineState += 0.08 * (noise - engineState)
    const drone =
      0.16 * Math.sin(2 * Math.PI * 110 * time) +
      0.1 * Math.sin(2 * Math.PI * 165 * time + 0.4) +
      0.07 * Math.sin(2 * Math.PI * 220 * time + 1.1)
    const am = 0.82 + 0.18 * Math.sin(2 * Math.PI * 0.5 * time)
    anthrophony[index] = (drone + engineState * 1.6) * am
  }

  // Biophony: humpback-like upsweeps, fish knocks, and snapping shrimp bursts.
  const calls = [
    { start: 0.35, end: 1.3, lo: 190, hi: 430, gain: 0.22 },
    { start: 1.6, end: 2.35, lo: 240, hi: 640, gain: 0.18 },
    { start: 2.75, end: 3.65, lo: 170, hi: 380, gain: 0.24 },
  ]
  for (const call of calls) {
    const startIndex = Math.floor(call.start * sampleRate)
    const endIndex = Math.min(length, Math.floor(call.end * sampleRate))
    let phase = 0
    for (let index = startIndex; index < endIndex; index += 1) {
      const progress = (index - startIndex) / Math.max(1, endIndex - startIndex)
      const frequency = call.lo + (call.hi - call.lo) * progress * progress
      phase += (2 * Math.PI * frequency) / sampleRate
      const envelope = Math.sin(Math.PI * progress) ** 0.7
      biophony[index] += call.gain * envelope * (Math.sin(phase) + 0.3 * Math.sin(phase * 2))
    }
  }
  const snaps = 26
  for (let snap = 0; snap < snaps; snap += 1) {
    const start = Math.floor(random() * (length - 2000))
    const strength = 0.12 + random() * 0.3
    const decaySamples = 240 + Math.floor(random() * 400)
    for (let offset = 0; offset < decaySamples * 4; offset += 1) {
      const index = start + offset
      if (index >= length) break
      const envelope = Math.exp(-offset / decaySamples)
      const click = (random() * 2 - 1) * 0.35
      biophony[index] +=
        ((random() * 2 - 1) * 0.2 * envelope + (offset < 12 ? click * 2 : 0)) * strength * 2.4
    }
  }

  fadeEdges(biophony)
  fadeEdges(geophony)
  fadeEdges(anthrophony)
  return {
    biophony: normalizePeak(biophony, 0.55),
    geophony: normalizePeak(geophony, 0.5),
    anthrophony: normalizePeak(anthrophony, 0.5),
    sampleRate,
  }
}

export interface SanitizerPair {
  before: Float32Array
  after: Float32Array
  notchedFrequenciesHz: number[]
  sampleRate: number
  durationS: number
}

export function synthesizeSanitizerPair(
  sampleRate = 16_000,
  durationS = 4,
  notchedFrequenciesHz = [120, 240, 360],
): SanitizerPair {
  const length = Math.floor(sampleRate * durationS)
  const random = mulberry32(9917)
  const before = new Float32Array(length)
  let lowState = 0
  for (let index = 0; index < length; index += 1) {
    const time = index / sampleRate
    const noise = random() * 2 - 1
    lowState += 0.05 * (noise - lowState)
    const ambient = lowState * 0.9 + 0.05 * Math.sin(2 * Math.PI * 1250 * time)
    const tones =
      0.28 * Math.sin(2 * Math.PI * 120 * time) +
      0.17 * Math.sin(2 * Math.PI * 240 * time + 0.7) +
      0.11 * Math.sin(2 * Math.PI * 360 * time + 1.4)
    const callEnv =
      time >= 1.4 && time <= 2.4 ? Math.sin(Math.PI * ((time - 1.4) / 1.0)) ** 0.8 : 0
    const callFrequency = 190 + (time - 1.4) * 260
    const call = 0.22 * callEnv * Math.sin(2 * Math.PI * callFrequency * time)
    before[index] = ambient + tones + call + (random() * 2 - 1) * 0.03
  }
  const after = applyNotchCascade(before, notchedFrequenciesHz, sampleRate, 35)
  return { before, after, notchedFrequenciesHz, sampleRate, durationS }
}

export function stemsToStft(stems: StemSet): {
  biophony: Spectrogram
  geophony: Spectrogram
  anthrophony: Spectrogram
} {
  return {
    biophony: stftDb(stems.biophony, stems.sampleRate, { nfft: 512, hop: 256 }),
    geophony: stftDb(stems.geophony, stems.sampleRate, { nfft: 512, hop: 256 }),
    anthrophony: stftDb(stems.anthrophony, stems.sampleRate, { nfft: 512, hop: 256 }),
  }
}

export function rmsDb(samples: Float32Array): number {
  let sum = 0
  for (let index = 0; index < samples.length; index += 1) sum += samples[index] * samples[index]
  const rms = Math.sqrt(sum / Math.max(1, samples.length))
  return 20 * Math.log10(Math.max(rms, 1e-9))
}

export function getAudioContext(): AudioContext {
  return new AudioContext()
}

export function toAudioBuffer(context: AudioContext, samples: Float32Array, sampleRate: number) {
  const MIN_WEB_AUDIO_RATE = 8000
  if (sampleRate >= MIN_WEB_AUDIO_RATE || samples.length < 2) {
    const safeRate = Math.max(MIN_WEB_AUDIO_RATE, sampleRate)
    const buffer = context.createBuffer(1, samples.length, safeRate)
    buffer.getChannelData(0).set(samples)
    return buffer
  }
  const ratio = MIN_WEB_AUDIO_RATE / sampleRate
  const targetLen = Math.max(2, Math.round(samples.length * ratio))
  const resampled = new Float32Array(targetLen)
  const maxSrcIdx = samples.length - 1
  for (let i = 0; i < targetLen; i += 1) {
    const pos = (i / (targetLen - 1)) * maxSrcIdx
    const idx0 = Math.floor(pos)
    const idx1 = Math.min(maxSrcIdx, idx0 + 1)
    const frac = pos - idx0
    resampled[i] = samples[idx0] * (1 - frac) + samples[idx1] * frac
  }
  const buffer = context.createBuffer(1, targetLen, MIN_WEB_AUDIO_RATE)
  buffer.getChannelData(0).set(resampled)
  return buffer
}
