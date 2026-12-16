import { makeSpectrogram, type Spectrogram } from './spectro'

/* ---------- ecoacoustic indices + bias screening (mirrors mariphony-ai) ---------- */

export interface EcoacousticAnalysis {
  aci: number
  adi: number
  spectralEntropy: number
  ndsi: number
  shrimpScore: number
  boatScore: number
  flags: string[]
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

export function analyzeSpectrogram(spec: Spectrogram): EcoacousticAnalysis {
  const { nF, nT, db, frequencyHz } = spec
  const power = new Float64Array(nF * nT)
  let totalPower = 0
  for (let index = 0; index < power.length; index += 1) {
    const value = 10 ** (db[index] / 10)
    power[index] = value
    totalPower += value
  }
  if (totalPower <= 0) {
    return {
      aci: 0,
      adi: 0,
      spectralEntropy: 0,
      ndsi: 0,
      shrimpScore: 0,
      boatScore: 0,
      flags: [],
    }
  }

  // Acoustic Complexity Index: mean frame-to-frame amplitude variation per frequency bin.
  let aciTotal = 0
  for (let f = 0; f < nF; f += 1) {
    const row = f * nT
    let amplitudeSum = 0
    let variation = 0
    let previous = Math.sqrt(power[row])
    amplitudeSum += previous
    for (let t = 1; t < nT; t += 1) {
      const amplitude = Math.sqrt(power[row + t])
      variation += Math.abs(amplitude - previous)
      amplitudeSum += amplitude
      previous = amplitude
    }
    aciTotal += amplitudeSum > 0 ? variation / amplitudeSum : 0
  }
  const aci = aciTotal / nF

  // Acoustic Diversity Index: active equal-width bands relative to the loudest band.
  const diversityBands = 10
  const bandEnergy = new Float64Array(diversityBands)
  const fMin = frequencyHz[0]
  const fMax = frequencyHz[nF - 1]
  for (let b = 0; b < diversityBands; b += 1) {
    const lower = fMin + ((fMax - fMin) * b) / diversityBands
    const upper = fMin + ((fMax - fMin) * (b + 1)) / diversityBands
    for (let f = 0; f < nF; f += 1) {
      const frequency = frequencyHz[f]
      const inBand = b === diversityBands - 1 ? frequency >= lower && frequency <= upper : frequency >= lower && frequency < upper
      if (!inBand) continue
      for (let t = 0; t < nT; t += 1) bandEnergy[b] += power[f * nT + t]
    }
  }
  const maxBand = Math.max(...bandEnergy)
  let adi = 0
  if (maxBand > 0) {
    for (const energy of bandEnergy) {
      const relativeDb = 10 * Math.log10(Math.max(energy, 1e-30) / maxBand)
      if (relativeDb >= -50) adi += 1
    }
  }

  // Normalized spectral entropy from the time-integrated spectrum.
  const byFrequency = new Float64Array(nF)
  for (let f = 0; f < nF; f += 1) {
    let sum = 0
    for (let t = 0; t < nT; t += 1) sum += power[f * nT + t]
    byFrequency[f] = sum
  }
  let entropy = 0
  for (let f = 0; f < nF; f += 1) {
    const probability = byFrequency[f] / totalPower
    if (probability > 0) entropy -= probability * Math.log(probability)
  }
  const spectralEntropy = nF > 1 ? entropy / Math.log(nF) : 0

  const sumBand = (lower: number, upper: number): number => {
    let sum = 0
    for (let f = 0; f < nF; f += 1) {
      const frequency = frequencyHz[f]
      if (frequency >= lower && frequency < upper) {
        for (let t = 0; t < nT; t += 1) sum += power[f * nT + t]
      }
    }
    return sum
  }
  const bioPower = sumBand(2000, 8000)
  const anthroPower = sumBand(1000, 2000)
  const ndsi = bioPower + anthroPower > 0 ? (bioPower - anthroPower) / (bioPower + anthroPower) : 0

  // Bias screen: high-frequency impulsive shrimp snaps.
  let shrimpPowerTotal = 0
  let frameEnergySum = 0
  const flux: number[] = []
  const shrimpRows: number[] = []
  const boatRows: number[] = []
  for (let f = 0; f < nF; f += 1) {
    const frequency = frequencyHz[f]
    if (frequency >= 2000 && frequency <= 20000) shrimpRows.push(f)
    if (frequency >= 20 && frequency <= 1000) boatRows.push(f)
  }
  for (let t = 1; t < nT; t += 1) flux.push(0)
  for (const f of shrimpRows) {
    const row = f * nT
    for (let t = 0; t < nT; t += 1) shrimpPowerTotal += power[row + t]
    let frameSum = 0
    for (let t = 0; t < nT; t += 1) frameSum += power[row + t]
    frameEnergySum += frameSum
    for (let t = 0; t < nT - 1; t += 1) {
      const delta = power[row + t + 1] - power[row + t]
      if (delta > 0) flux[t] += delta
    }
  }
  let shrimpScore = 0
  if (shrimpRows.length > 0 && flux.length > 0 && totalPower > 0) {
    const sortedFlux = [...flux].sort((a, b) => a - b)
    const pos = 0.95 * (sortedFlux.length - 1)
    const loIdx = Math.floor(pos)
    const hiIdx = Math.min(sortedFlux.length - 1, loIdx + 1)
    const frac = pos - loIdx
    const p95 = sortedFlux[loIdx] * (1 - frac) + sortedFlux[hiIdx] * frac
    const meanFrameEnergy = frameEnergySum / nT
    const normalizedFlux = p95 / Math.max(meanFrameEnergy, 1e-30)
    const highBandShare = shrimpPowerTotal / totalPower
    shrimpScore = clamp01((1 - Math.exp(-normalizedFlux)) * Math.sqrt(highBandShare))
  }

  // Bias screen: narrowband low-frequency vessel tonals.
  let boatPowerTotal = 0
  let linePeak = 0
  let lineSum = 0
  for (const f of boatRows) {
    const row = f * nT
    let rowSum = 0
    for (let t = 0; t < nT; t += 1) rowSum += power[row + t]
    boatPowerTotal += rowSum
    const rowMean = rowSum / nT
    if (rowMean > linePeak) linePeak = rowMean
    lineSum += rowMean
  }
  let boatScore = 0
  if (boatRows.length > 0 && totalPower > 0) {
    const lowBandShare = boatPowerTotal / totalPower
    const lineConcentration = linePeak / Math.max(lineSum, 1e-30)
    boatScore = clamp01(lowBandShare * lineConcentration * 4)
  }

  const flags: string[] = []
  if (shrimpScore >= 0.5) flags.push('SNAPPING SHRIMP')
  if (boatScore >= 0.5) flags.push('VESSEL TONAL')

  return { aci, adi, spectralEntropy, ndsi, shrimpScore, boatScore, flags }
}

/* ---------- synthetic deployment spectrograms for the AI index table ---------- */

export type SiteKind = 'reef' | 'canyon' | 'lane'

function siteRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

export function generateSiteSpectrogram(kind: SiteKind, seed: number): Spectrogram {
  const nF = 64
  const nT = 128
  const maxFreq = 12_000
  const duration = 60
  const frequencyHz = Array.from({ length: nF }, (_, index) => (index / (nF - 1)) * maxFreq)
  const timeS = Array.from({ length: nT }, (_, index) => (index / (nT - 1)) * duration)
  const db = new Float32Array(nF * nT)
  const random = siteRandom(seed)

  for (let f = 0; f < nF; f += 1) {
    const freq = frequencyHz[f]
    const ambient =
      kind === 'lane'
        ? -86 - 6 * Math.log10(1 + freq / 500)
        : kind === 'canyon'
          ? -96 + 1.5 * Math.exp(-freq / 1600) - 1.5 * Math.log10(1 + freq / 1000)
          : -99 + 8 * Math.exp(-freq / 1800) - 2.5 * Math.log10(1 + freq / 1000)
    for (let t = 0; t < nT; t += 1) {
      const time = timeS[t]
      let level = ambient + (random() - 0.5) * 9

      if (kind === 'lane') {
        for (const [hz, gain] of [
          [100, 30],
          [200, 20],
          [300, 14],
        ]) {
          const delta = (freq - hz) / (hz > 150 ? 28 : 22)
          level += gain * Math.exp(-delta * delta)
        }
        level += 8 * Math.exp(-(((freq - 60) / 70) ** 2))
      }

      if (kind === 'reef') {
        if (time >= 26 && time <= 44 && freq >= 560 && freq <= 980) {
          const pulse = 0.5 + 0.5 * Math.sin(time * 2 * Math.PI * 2.6)
          level += 19 * Math.exp(-(((freq - 760) / 140) ** 2)) * pulse
        }
        if (random() < 0.06 && freq > 2200) {
          level += 18 + random() * 12
        }
        for (let snap = 0; snap < 30; snap += 1) {
          const snapTime = 1 + snap * 1.95
          const deltaT = time - snapTime
          if (deltaT >= 0 && deltaT < 1.1 && freq > 1800) {
            level += 22 * Math.exp(-deltaT / 0.22) * Math.min(1, (freq - 1800) / 3000)
          }
        }
      }

      if (kind === 'canyon') {
        const calls = [
          { start: 8, end: 14, lo: 150, hi: 380 },
          { start: 34, end: 39, lo: 220, hi: 520 },
        ]
        for (const call of calls) {
          if (time >= call.start && time <= call.end) {
            const progress = (time - call.start) / (call.end - call.start)
            const center = call.lo + (call.hi - call.lo) * progress
            const delta = (freq - center) / 22
            level += 26 * Math.sin(Math.PI * progress) ** 0.6 * Math.exp(-delta * delta)
          }
        }
        if (random() < 0.004) level += 8
      }

      db[f * nT + t] = Math.min(-30, Math.max(-115, level))
    }
  }
  return makeSpectrogram(frequencyHz, timeS, db, { minDb: -105, maxDb: -45 })
}

export const AI_SITES: { kind: SiteKind; id: string; label: string; seed: number }[] = [
  { kind: 'reef', id: 'S1', label: 'Reef S1', seed: 101 },
  { kind: 'canyon', id: 'S2', label: 'Canyon S2', seed: 202 },
  { kind: 'lane', id: 'S3', label: 'Lane S3', seed: 303 },
]

/* ---------- Bayesian density (Gamma-Poisson conjugate) ---------- */

function logGamma(x: number): number {
  const coefficients = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
    1.5056327351493116e-7,
  ]
  if (x < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x)
  }
  const shifted = x - 1
  let sum = coefficients[0]
  for (let index = 1; index < coefficients.length; index += 1) {
    sum += coefficients[index] / (shifted + index)
  }
  const t = shifted + coefficients.length - 1.5
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(sum)
}

function regularizedGammaP(a: number, x: number): number {
  if (x <= 0) return 0
  if (x < a + 1) {
    let sum = 1 / a
    let term = sum
    for (let n = 1; n < 300; n += 1) {
      term *= x / (a + n)
      sum += term
      if (Math.abs(term) < Math.abs(sum) * 1e-14) break
    }
    return sum * Math.exp(-x + a * Math.log(x) - logGamma(a))
  }
  const tiny = 1e-300
  let b = x + 1 - a
  let c = 1 / tiny
  let d = 1 / b
  let h = d
  for (let i = 1; i < 300; i += 1) {
    const an = -i * (i - a)
    b += 2
    d = an * d + b
    if (Math.abs(d) < tiny) d = tiny
    c = b + an / c
    if (Math.abs(c) < tiny) c = tiny
    d = 1 / d
    const delta = d * c
    h *= delta
    if (Math.abs(delta - 1) < 1e-14) break
  }
  const q = Math.exp(-x + a * Math.log(x) - logGamma(a)) * h
  return 1 - q
}

export function gammaQuantile(p: number, shape: number): number {
  const target = clamp01(p)
  if (target <= 0) return 0
  if (target >= 1) return Number.POSITIVE_INFINITY
  let low = 0
  let high = Math.max(1, shape)
  while (regularizedGammaP(shape, high) < target) high *= 2
  for (let iteration = 0; iteration < 70; iteration += 1) {
    const middle = (low + high) / 2
    if (regularizedGammaP(shape, middle) < target) low = middle
    else high = middle
  }
  return (low + high) / 2
}

export function gammaPosteriorPdfPoints(
  shape: number,
  rate: number,
  xMax: number,
  points = 80,
): [number, number][] {
  const safeMax = Math.max(0.2, xMax)
  const lg = logGamma(shape)
  const logRate = Math.log(Math.max(1e-9, rate))
  const out: [number, number][] = []
  for (let i = 0; i < points; i += 1) {
    const x = Math.max(1e-4, ((i + 0.5) / points) * safeMax)
    const logPdf = shape * logRate - lg + (shape - 1) * Math.log(x) - rate * x
    out.push([Number(x.toFixed(4)), Number(Math.exp(logPdf).toFixed(6))])
  }
  return out
}

export interface DensityParams {
  callCount: number
  observationHours: number
  callsPerAnimalHour: number
  detectionScaleM: number
  detectionDecayShape?: number
  credibleLevel?: number
}

export interface DensityEstimate {
  mean: number
  median: number
  low: number
  high: number
  credibleLevel: number
  effectiveAreaKm2: number
  posteriorShape: number
  posteriorRate: number
}

export function estimateDensity(params: DensityParams): DensityEstimate {
  const decayShape = params.detectionDecayShape ?? 2
  const credibleLevel = params.credibleLevel ?? 0.95
  const areaM2 =
    Math.PI * params.detectionScaleM ** 2 * Math.exp(logGamma(1 + 2 / decayShape))
  const effectiveAreaKm2 = areaM2 / 1_000_000
  const exposure = effectiveAreaKm2 * params.observationHours * params.callsPerAnimalHour
  const shape = 0.5 + params.callCount
  const rate = 0.5 + Math.max(exposure, 1e-9)
  const tail = (1 - credibleLevel) / 2
  return {
    mean: shape / rate,
    median: gammaQuantile(0.5, shape) / rate,
    low: gammaQuantile(tail, shape) / rate,
    high: gammaQuantile(1 - tail, shape) / rate,
    credibleLevel,
    effectiveAreaKm2,
    posteriorShape: shape,
    posteriorRate: rate,
  }
}

/* ---------- acoustic meteorology (Wenz wind + calibrated Nystuen rain) ---------- */

const KNOT_TO_M_S = 0.5144444444444445

export interface WindEstimate {
  windMS: number
  windKnots: number
  valid: boolean
}

export function windFromWenz(noiseLevelDb: number, frequencyHz = 1000): WindEstimate {
  const frequencyKHz = frequencyHz / 1000
  const logWindOverFive =
    Math.log10(frequencyKHz) - (51.02 - noiseLevelDb) / (50 / 3)
  const knots = 5 * 10 ** logWindOverFive
  return {
    windMS: knots * KNOT_TO_M_S,
    windKnots: knots,
    valid: knots >= 2.5 && knots <= 40,
  }
}

export interface RainCalibration {
  interceptDb: number
  slopeDbPerDecade: number
  minRateMmH: number
  maxRateMmH: number
  bandHz: [number, number]
  rSquared: number
}

/** Demo local calibration; replace with gauge-paired coefficients for operations. */
export const DEMO_RAIN_CALIBRATION: RainCalibration = {
  interceptDb: 58,
  slopeDbPerDecade: 22,
  minRateMmH: 0.5,
  maxRateMmH: 50,
  bandHz: [1000, 10_000],
  rSquared: 0.86,
}

export interface RainEstimate {
  rainMmH: number
  valid: boolean
}

export function rainFromNystuen(
  soundLevelDb: number,
  calibration: RainCalibration = DEMO_RAIN_CALIBRATION,
): RainEstimate {
  const rate = 10 ** ((soundLevelDb - calibration.interceptDb) / calibration.slopeDbPerDecade)
  return {
    rainMmH: rate,
    valid: rate >= calibration.minRateMmH && rate <= calibration.maxRateMmH,
  }
}

/* ---------- PCoD 20-year population projection ---------- */

export interface PcodParams {
  shippingIntensity: number
  constructionDays: number
  miningIntensity: number
  mitigation: number
}

export interface PcodResult {
  years: number[]
  baseline: number[]
  scenario: number[]
  finalBaseline: number
  finalScenario: number
  changeVsBaselinePct: number
  changeVsStartPct: number
  exposureIndex: number
  risk: 'LOW' | 'ELEVATED' | 'CRITICAL'
}

export function runPcod(params: PcodParams): PcodResult {
  const initialPopulation = 340
  const baselineGrowth = 0.028
  const rawExposure =
    (params.shippingIntensity / 100) * 0.55 +
    (params.constructionDays / 180) * 0.3 +
    (params.miningIntensity / 100) * 0.15
  const exposureIndex = clamp01(rawExposure * (1 - (params.mitigation / 100) * 0.65))
  const years: number[] = [2026]
  const baseline: number[] = [initialPopulation]
  const scenario: number[] = [initialPopulation]
  let healthDepletion = 0
  for (let year = 1; year <= 20; year += 1) {
    healthDepletion += (exposureIndex - healthDepletion) * 0.3
    const scenarioGrowth = baselineGrowth - 0.05 * healthDepletion
    years.push(2026 + year)
    baseline.push(baseline[baseline.length - 1] * (1 + baselineGrowth))
    scenario.push(scenario[scenario.length - 1] * (1 + scenarioGrowth))
  }
  const finalBaseline = baseline[baseline.length - 1]
  const finalScenario = scenario[scenario.length - 1]
  const changeVsBaselinePct = ((finalScenario - finalBaseline) / finalBaseline) * 100
  const changeVsStartPct = ((finalScenario - initialPopulation) / initialPopulation) * 100
  const risk: PcodResult['risk'] =
    changeVsStartPct < 0 ? 'CRITICAL' : changeVsBaselinePct < -12 ? 'ELEVATED' : 'LOW'
  return {
    years,
    baseline,
    scenario,
    finalBaseline,
    finalScenario,
    changeVsBaselinePct,
    changeVsStartPct,
    exposureIndex,
    risk,
  }
}
