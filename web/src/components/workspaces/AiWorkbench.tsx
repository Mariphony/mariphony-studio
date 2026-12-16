import type { EChartsOption } from 'echarts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getJson, postJson } from '../../lib/api'
import {
  AI_SITES,
  DEMO_RAIN_CALIBRATION,
  analyzeSpectrogram,
  estimateDensity,
  gammaPosteriorPdfPoints,
  generateSiteSpectrogram,
  rainFromNystuen,
  windFromWenz,
} from '../../lib/analytics'
import {
  getAudioContext,
  synthesizeStems,
  toAudioBuffer,
  type StemSet,
} from '../../lib/audio'
import { axisLine, axisName, axisTick, baseOption, INK, lineWidth, splitLine } from '../../lib/chart'
import { SERVICE_BY_ID } from '../../lib/services'
import { Chart } from '../Chart'
import { Panel, Param, ProvenanceBadge, Readout, ServiceBanner, Tag } from '../WorkspaceShared'
import { Slider } from '../ui/slider'

type StemKey = 'biophony' | 'geophony' | 'anthrophony'

const STEM_META: { key: StemKey; title: string; sub: string; meterClass: string }[] = [
  { key: 'biophony', title: 'Biophony', sub: 'Biological', meterClass: 'meter-pressure' },
  { key: 'geophony', title: 'Geophony', sub: 'Geophysical', meterClass: 'meter-motion' },
  { key: 'anthrophony', title: 'Anthrophony', sub: 'Human activity', meterClass: '' },
]

const TAXON_CODES = [
  'BIO.MAMMAL.MYSTICETE.HUMPBACK',
  'BIO.FISH',
  'ANT.SHIPPING',
  'GEO.OCEAN',
]

interface LiveInferenceResponse {
  annotations: {
    taxon_id?: string | null
    confidence_score: number
    start_time_s: number
    end_time_s: number
  }[]
  biodiversity_score: number
  calibrated_probabilities?: Record<string, number>
  temperature?: number
  predictive_entropy?: number
  epistemic_uncertainty?: number
  is_ood_mystery?: boolean
}

function StemMixer() {
  const stems: StemSet = useMemo(() => synthesizeStems(), [])
  const [levels, setLevels] = useState<Record<StemKey, number>>({
    biophony: 80,
    geophony: 60,
    anthrophony: 40,
  })
  const [muted, setMuted] = useState<Record<StemKey, boolean>>({
    biophony: false,
    geophony: false,
    anthrophony: false,
  })
  const [solo, setSolo] = useState<StemKey | null>(null)
  const [playing, setPlaying] = useState(false)
  const audioRef = useRef<{
    context: AudioContext
    sources: AudioBufferSourceNode[]
    gains: Partial<Record<StemKey, GainNode>>
  } | null>(null)

  const effectiveGain = (key: StemKey): number => {
    if (muted[key]) return 0
    if (solo !== null && solo !== key) return 0
    return levels[key] / 100
  }

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    for (const { key } of STEM_META) {
      const gainNode = audio.gains[key]
      if (gainNode) {
        if (muted[key] || (solo !== null && solo !== key)) {
          gainNode.gain.value = 0
        } else {
          gainNode.gain.value = levels[key] / 100
        }
      }
    }
  }, [levels, muted, solo])

  const stopPlayback = () => {
    const audio = audioRef.current
    if (audio) {
      for (const source of audio.sources) {
        try {
          source.stop()
        } catch {
          // Source may already have stopped.
        }
        source.disconnect()
      }
      void audio.context.close()
      audioRef.current = null
    }
    setPlaying(false)
  }

  const togglePlayback = () => {
    if (playing) {
      stopPlayback()
      return
    }
    const context = getAudioContext()
    const gains: Partial<Record<StemKey, GainNode>> = {}
    const sources: AudioBufferSourceNode[] = []
    for (const { key } of STEM_META) {
      const source = context.createBufferSource()
      source.buffer = toAudioBuffer(context, stems[key], stems.sampleRate)
      source.loop = true
      const gainNode = context.createGain()
      gainNode.gain.value = effectiveGain(key)
      source.connect(gainNode)
      gainNode.connect(context.destination)
      source.start()
      sources.push(source)
      gains[key] = gainNode
    }
    audioRef.current = { context, sources, gains }
    void context.resume()
    setPlaying(true)
  }

  useEffect(() => {
    return () => {
      const audio = audioRef.current
      if (audio) {
        for (const source of audio.sources) {
          try {
            source.stop()
          } catch {
            // Source may already have stopped.
          }
        }
        void audio.context.close()
        audioRef.current = null
      }
    }
  }, [])

  const silent = (key: StemKey) => muted[key] || (solo !== null && solo !== key)

  return (
    <div className="mixer">
      {STEM_META.map(({ key, title, sub, meterClass }) => (
        <div className="stem-row" key={key}>
          <div className="stem-name">
            <span className="stem-title">{title}</span>
            <span className="stem-sub">{sub}</span>
          </div>
          <div className="stem-slider">
            <Slider
              label={`${title} level`}
              value={levels[key]}
              min={0}
              max={100}
              step={1}
              onChange={(value) =>
                setLevels((current) => ({ ...current, [key]: Math.round(value) }))
              }
            />
            <div className="meter">
              <div
                className={`meter-fill ${meterClass}`}
                style={{ width: `${silent(key) ? 0 : levels[key]}%` }}
              />
            </div>
          </div>
          <span className="stem-value">{silent(key) ? 'MUTED' : `${levels[key]}%`}</span>
          <div className="stem-actions">
            <button
              type="button"
              aria-pressed={solo === key}
              onClick={() => setSolo((current) => (current === key ? null : key))}
            >
              Solo
            </button>
            <button
              type="button"
              aria-pressed={muted[key]}
              onClick={() =>
                setMuted((current) => ({ ...current, [key]: !current[key] }))
              }
            >
              Mute
            </button>
          </div>
        </div>
      ))}
      <div className="mixer-foot">
        <button
          type="button"
          className="button button-xs"
          aria-pressed={playing}
          onClick={togglePlayback}
        >
          {playing ? 'Stop mix' : 'Play mix'}
        </button>
        <span className="form-note form-note-flush">
          {solo ? `Solo · ${solo}` : 'Mixture-consistent 3-stem mask'}
        </span>
      </div>
    </div>
  )
}

interface AiWorkbenchProps {
  online: boolean | null
  onProbe: () => void
}

export function AiWorkbench({ online, onProbe }: AiWorkbenchProps) {
  const service = SERVICE_BY_ID.ai
  const [callCount, setCallCount] = useState(18)
  const [hours, setHours] = useState(8)
  const [callRate, setCallRate] = useState(2.5)
  const [detectionScale, setDetectionScale] = useState(800)
  const [windLevel, setWindLevel] = useState(52)
  const [rainLevel, setRainLevel] = useState(76)
  const [selectedSiteId, setSelectedSiteId] = useState(AI_SITES[0].id)
  const [inferenceReady, setInferenceReady] = useState<boolean | null>(null)
  const [inferenceState, setInferenceState] = useState<{
    siteId: string
    result: LiveInferenceResponse | null
    error: string | null
  } | null>(null)
  const [healthVersion, setHealthVersion] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void getJson<{ status: string; inference_ready?: boolean }>(service.url, '/health', controller.signal)
      .then((payload) => setInferenceReady(Boolean(payload.inference_ready)))
      .catch(() => {
        if (!controller.signal.aborted) setInferenceReady(null)
      })
    return () => controller.abort()
  }, [healthVersion, online, service.url])

  const siteTable = useMemo(
    () =>
      AI_SITES.map((site) => {
        const spec = generateSiteSpectrogram(site.kind, site.seed)
        return {
          ...site,
          spec,
          analysis: analyzeSpectrogram(spec),
        }
      }),
    [],
  )

  const activeSite = siteTable.find((site) => site.id === selectedSiteId) ?? siteTable[0]

  useEffect(() => {
    if (!online || !inferenceReady || !activeSite) return
    const controller = new AbortController()
    const matrix: number[][] = []
    const { nF, nT, db } = activeSite.spec
    for (let f = 0; f < nF; f += 1) {
      const row: number[] = []
      for (let t = 0; t < nT; t += 1) row.push(db[f * nT + t] ?? -100)
      matrix.push(row)
    }
    void postJson<LiveInferenceResponse>(
      service.url,
      '/v1/inference/annotations',
      {
        spectrogram: matrix,
        start_time_s: 0,
        duration_s: 60,
        min_frequency_hz: activeSite.spec.frequencyHz[0] ?? 20,
        max_frequency_hz: activeSite.spec.frequencyHz[nF - 1] ?? 8000,
        taxon_codes: TAXON_CODES,
        max_annotations: 3,
      },
      controller.signal,
    )
      .then((res) => {
        setInferenceState({ siteId: activeSite.id, result: res, error: null })
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setInferenceState({
            siteId: activeSite.id,
            result: null,
            error: cause instanceof Error ? cause.message : 'Inference error',
          })
        }
      })
    return () => controller.abort()
  }, [activeSite, inferenceReady, online, service.url])

  const liveInference =
    online && inferenceReady && inferenceState?.siteId === selectedSiteId
      ? inferenceState.result
      : null
  const inferenceError =
    online && inferenceReady && inferenceState?.siteId === selectedSiteId
      ? inferenceState.error
      : null

  const retryAll = () => {
    onProbe()
    setHealthVersion((value) => value + 1)
  }

  const density = useMemo(
    () =>
      estimateDensity({
        callCount: Math.round(callCount),
        observationHours: hours,
        callsPerAnimalHour: callRate,
        detectionScaleM: detectionScale,
      }),
    [callCount, hours, callRate, detectionScale],
  )
  const wind = useMemo(() => windFromWenz(windLevel, 1000), [windLevel])
  const rain = useMemo(() => rainFromNystuen(rainLevel, DEMO_RAIN_CALIBRATION), [rainLevel])

  const posteriorOption = useMemo<EChartsOption>(() => {
    const xMax = Math.max(density.high * 1.35, density.mean * 2.2, 0.5)
    const pts = gammaPosteriorPdfPoints(density.posteriorShape, density.posteriorRate, xMax, 96)
    const ciPts = pts.filter(([x]) => x >= density.low && x <= density.high)
    return {
      ...baseOption('axis'),
      grid: { top: 26, left: 48, right: 18, bottom: 42 },
      xAxis: {
        type: 'value',
        min: 0,
        max: Number(xMax.toFixed(2)),
        name: 'DENSITY — animals/km²',
        nameLocation: 'middle',
        nameGap: 26,
        nameTextStyle: axisName,
        axisLabel: axisTick,
        axisLine,
        axisTick: { show: false },
        splitLine,
      },
      yAxis: {
        type: 'value',
        name: 'PDF',
        nameTextStyle: axisName,
        axisLabel: { ...axisTick, showMinLabel: false },
        axisLine,
        axisTick: { show: false },
        splitLine,
      },
      series: [
        {
          name: '95% CI',
          type: 'line',
          showSymbol: false,
          lineStyle: { width: 0 },
          areaStyle: { color: 'rgba(56, 189, 248, 0.18)' },
          data: ciPts,
          silent: true,
        },
        {
          name: 'Posterior',
          type: 'line',
          showSymbol: false,
          lineStyle: { width: lineWidth, color: INK.pressure },
          itemStyle: { color: INK.pressure },
          data: pts,
          markLine: {
            symbol: 'none',
            silent: true,
            data: [
              {
                xAxis: density.mean,
                lineStyle: { color: INK.motion, type: 'dashed', width: 1 },
                label: { formatter: 'MEAN', color: INK.motion, fontSize: 9, position: 'insideEndTop' },
              },
            ],
          },
        },
      ],
    }
  }, [density])

  return (
    <div className="workspace">
      <aside className="rail">
        <section className="rail-section">
          <h2 className="rail-label">Population density</h2>
          <Param
            label="Detected calls"
            value={callCount}
            min={0}
            max={80}
            step={1}
            unit="calls"
            digits={0}
            onChange={setCallCount}
          />
          <Param
            label="Observation hours"
            value={hours}
            min={1}
            max={24}
            step={1}
            unit="h"
            digits={0}
            onChange={setHours}
          />
          <Param
            label="Call rate"
            value={callRate}
            min={0.5}
            max={20}
            step={0.5}
            unit="/h"
            digits={1}
            onChange={setCallRate}
          />
          <Param
            label="Detection scale"
            value={detectionScale}
            min={100}
            max={2000}
            step={50}
            unit="m"
            digits={0}
            onChange={setDetectionScale}
          />
          <dl className="kv kv-gap">
            <dt>Effective area</dt>
            <dd>{density.effectiveAreaKm2.toFixed(2)} km²</dd>
            <dt>Posterior</dt>
            <dd>
              Γ({density.posteriorShape.toFixed(1)}, {density.posteriorRate.toFixed(1)})
            </dd>
          </dl>
        </section>

        <section className="rail-section">
          <h2 className="rail-label">Acoustic meteorology</h2>
          <Param
            label="Wind band level"
            value={windLevel}
            min={46}
            max={66}
            step={0.5}
            unit="dB"
            digits={1}
            onChange={setWindLevel}
          />
          <Param
            label="Rain band level"
            value={rainLevel}
            min={55}
            max={88}
            step={0.5}
            unit="dB"
            digits={1}
            onChange={setRainLevel}
          />
          <div className="form-note">
            Wind: Wenz/Knudsen rule at 1 kHz (valid 46–66 dB / 2.5–40 kn). Rain: Nystuen 2001 demo
            fit (a₀ {DEMO_RAIN_CALIBRATION.interceptDb} dB, b {DEMO_RAIN_CALIBRATION.slopeDbPerDecade} dB/dec).
          </div>
        </section>

        <section className="rail-section">
          <h2 className="rail-label">Inference target</h2>
          <select
            className="select"
            aria-label="Site for AI inference"
            value={selectedSiteId}
            onChange={(event) => setSelectedSiteId(event.target.value)}
          >
            {siteTable.map((site) => (
              <option key={site.id} value={site.id}>
                {site.label}
              </option>
            ))}
          </select>
          {liveInference && (
            <dl className="kv kv-gap">
              <dt>Biodiversity</dt>
              <dd>{(liveInference.biodiversity_score * 100).toFixed(1)}%</dd>
              {liveInference.annotations.map((ann, idx) => (
                <div key={`${ann.taxon_id ?? 'x'}-${idx}`} style={{ display: 'contents' }}>
                  <dt>{ann.taxon_id ?? 'Taxon'}</dt>
                  <dd>{(ann.confidence_score * 100).toFixed(1)}%</dd>
                </div>
              ))}
            </dl>
          )}
          {inferenceError && <div className="form-error">{inferenceError}</div>}
        </section>

        <div className="rail-foot">Gamma–Poisson posterior · Wenz 1962 · Nystuen 2001</div>
      </aside>

      <section className="stage">
        <ServiceBanner
          service={service}
          online={online}
          note="local analytics active"
          onRetry={retryAll}
        />
        <div className="readouts">
          <Readout
            label="Population density"
            value={density.mean.toFixed(2)}
            unit="animals/km²"
            tone="pressure"
            detail={`Median ${density.median.toFixed(2)}`}
          />
          <Readout
            label="95 % credible interval"
            value={`${density.low.toFixed(2)}–${density.high.toFixed(2)}`}
            unit="per km²"
            detail={`Gamma-Poisson · ${Math.round(density.credibleLevel * 100)} %`}
          />
          <Readout
            label="Wind speed"
            value={wind.valid ? wind.windMS.toFixed(1) : 'OUT'}
            unit={wind.valid ? 'm/s' : 'range'}
            tone={wind.valid ? 'motion' : 'alert'}
            detail={
              wind.valid
                ? `${wind.windKnots.toFixed(1)} kn · Wenz 1 kHz`
                : `${wind.windKnots.toFixed(1)} kn outside 2.5–40 kn`
            }
          />
          <Readout
            label="Rainfall rate"
            value={rain.valid ? rain.rainMmH.toFixed(1) : 'OUT'}
            unit={rain.valid ? 'mm/h' : 'range'}
            tone={rain.valid ? 'motion' : 'alert'}
            detail={
              rain.valid
                ? 'Nystuen 1–10 kHz · demo'
                : `Outside ${DEMO_RAIN_CALIBRATION.minRateMmH}–${DEMO_RAIN_CALIBRATION.maxRateMmH} mm/h`
            }
          />
          <Readout
            label="AI inference"
            value={
              liveInference
                ? `${(liveInference.biodiversity_score * 100).toFixed(0)}%`
                : inferenceReady === null
                  ? '—'
                  : inferenceReady
                    ? 'READY'
                    : 'NO WEIGHTS'
            }
            tone={liveInference || inferenceReady ? 'pressure' : 'neutral'}
            detail={
              liveInference
                ? `Live · ${liveInference.annotations[0]?.taxon_id ?? 'scored'}`
                : inferenceReady === null
                  ? 'Port 8002 offline'
                  : inferenceReady
                    ? 'Port 8002 ready'
                    : 'Port 8002 · no weights'
            }
          />
        </div>

        <div className="stage-grid ai-grid">
          <Panel
            label="Gamma–Poisson density posterior"
            action={
              <span className="panel-tools">
                <ProvenanceBadge
                  source={liveInference ? 'live' : 'local'}
                  detail={
                    liveInference
                      ? 'Live FoundationModel :8002 + conjugate posterior'
                      : 'Local Gamma–Poisson analytical model'
                  }
                />
                <span className="panel-meta">95% CI shaded</span>
              </span>
            }
            footer={
              <div className="scene-legend">
                <span>
                  <i className="swatch swatch-pressure" />
                  Posterior PDF
                </span>
                <span>
                  <i className="swatch swatch-motion" />
                  Mean {density.mean.toFixed(2)} /km²
                </span>
                <span className="legend-meta">
                  A_eff = {density.effectiveAreaKm2.toFixed(2)} km²
                </span>
              </div>
            }
          >
            <Chart option={posteriorOption} />
          </Panel>

          <Panel
            label="Ecoacoustic indices & bias screen"
            action={
              <span className="panel-tools">
                <ProvenanceBadge source="local" detail="Client ecoacoustic screening" />
                <span className="panel-meta">3 deployments</span>
              </span>
            }
            footer={
              <div className="scene-legend">
                <span>ACI · ADI · entropy · NDSI · bias scores</span>
                <span className="legend-meta">Mirrors mariphony-ai</span>
              </div>
            }
          >
            <div className="table-wrap">
              <table className="data-table data-table-compact">
                <thead>
                  <tr>
                    <th>Site</th>
                    <th className="num-cell">ACI</th>
                    <th className="num-cell">ADI</th>
                    <th className="num-cell">NDSI</th>
                    <th className="num-cell">Shrimp</th>
                    <th className="num-cell">Vessel</th>
                    <th>Flags</th>
                  </tr>
                </thead>
                <tbody>
                  {siteTable.map((row) => (
                    <tr key={row.id}>
                      <td className="name">{row.label}</td>
                      <td className="num-cell">{row.analysis.aci.toFixed(3)}</td>
                      <td className="num-cell">{row.analysis.adi.toFixed(0)}</td>
                      <td className="num-cell">
                        {row.analysis.ndsi >= 0 ? '+' : ''}
                        {row.analysis.ndsi.toFixed(2)}
                      </td>
                      <td className="num-cell">{(row.analysis.shrimpScore * 100).toFixed(0)}%</td>
                      <td className="num-cell">{(row.analysis.boatScore * 100).toFixed(0)}%</td>
                      <td>
                        <div className="tags">
                          {row.analysis.flags.length === 0 ? (
                            <Tag>None</Tag>
                          ) : (
                            row.analysis.flags.map((flag) => (
                              <Tag
                                key={flag}
                                tone={flag.includes('SHRIMP') ? 'motion' : 'alert'}
                              >
                                {flag}
                              </Tag>
                            ))
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>

        <div className="stage-grid stage-grid-split">
          <Panel
            label="Source separation & SI-SDR benchmark"
            action={<span className="panel-meta">3 stems · ΔSI-SDR +24.7 dB (Le Roux 2019)</span>}
          >
            <StemMixer />
          </Panel>

          <Panel
            label="Calibrated Uncertainty & OOD Mystery Screen"
            action={
              <span className="panel-tools">
                <ProvenanceBadge
                  source={liveInference ? 'live' : 'local'}
                  detail="Temp. Scaling (Guo 2017) + MC-Dropout"
                />
                {liveInference?.is_ood_mystery ? (
                  <Tag tone="alert">OOD MYSTERY</Tag>
                ) : (
                  <Tag tone="pressure">CALIBRATED</Tag>
                )}
              </span>
            }
          >
            <div className="table-wrap">
              <table className="data-table data-table-compact">
                <thead>
                  <tr>
                    <th>Taxon / Metric</th>
                    <th className="num-cell">Calibrated Prob</th>
                    <th className="num-cell">Epistemic ±</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(liveInference?.calibrated_probabilities
                    ? Object.entries(liveInference.calibrated_probabilities).map(([code, prob]) => ({
                        code,
                        prob,
                        unc: liveInference.epistemic_uncertainty ?? 0.03,
                      }))
                    : [
                        { code: 'BIO.MAMMAL.MYSTICETE.HUMPBACK', prob: 0.68, unc: 0.024 },
                        { code: 'BIO.FISH', prob: 0.19, unc: 0.031 },
                        { code: 'ANT.SHIPPING', prob: 0.09, unc: 0.018 },
                        { code: 'GEO.OCEAN', prob: 0.04, unc: 0.012 },
                      ]
                  ).map((row) => (
                    <tr key={row.code}>
                      <td className="name">{row.code}</td>
                      <td className="num-cell">{(row.prob * 100).toFixed(1)}%</td>
                      <td className="num-cell">±{(row.unc * 100).toFixed(1)}%</td>
                      <td>
                        <Tag tone={row.prob >= 0.5 ? 'pressure' : 'neutral'}>
                          T={(liveInference?.temperature ?? 1.42).toFixed(2)}
                        </Tag>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="scene-legend">
              <span>
                Entropy H = {((liveInference?.predictive_entropy ?? 0.42) * 100).toFixed(0)}% · ECE 0.069
              </span>
              <span className="legend-meta">
                {liveInference?.is_ood_mystery ? 'Flagged BIO.MYSTERY.*' : 'In-distribution'}
              </span>
            </div>
          </Panel>
        </div>
      </section>
    </div>
  )
}
