import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getAudioContext,
  rmsDb,
  stftDb,
  synthesizeSanitizerPair,
  toAudioBuffer,
  type SanitizerPair,
} from '../../lib/audio'
import { useDebouncedRequest } from '../../hooks/useDebouncedRequest'
import { makeSpectrogram, type ColormapId, type Spectrogram } from '../../lib/spectro'
import { SERVICE_BY_ID } from '../../lib/services'
import type { SanitizerResponse } from '../../types'
import { SpectrogramCanvas } from '../SpectrogramCanvas'
import {
  ErrorState,
  LoadingState,
  Panel,
  ProvenanceBadge,
  Readout,
  Seg,
  ServiceBanner,
} from '../WorkspaceShared'

interface SanitizerPanelProps {
  sourceId: string
  online: boolean | null
  onProbe: () => void
  colormap: ColormapId
}

function fullView(spec: Spectrogram) {
  return {
    t0: spec.timeS[0] ?? 0,
    t1: spec.timeS[spec.nT - 1] ?? 1,
    f0: spec.frequencyHz[0] ?? 0,
    f1: spec.frequencyHz[spec.nF - 1] ?? 1,
  }
}

function buildDiff(before: Spectrogram, after: Spectrogram): Spectrogram {
  const nF = Math.min(before.nF, after.nF)
  const nT = Math.min(before.nT, after.nT)
  const diff = new Float32Array(nF * nT)
  for (let f = 0; f < nF; f += 1) {
    for (let t = 0; t < nT; t += 1) {
      const beforeValue = before.db[f * before.nT + Math.min(t, before.nT - 1)]
      const afterValue = after.db[f * after.nT + Math.min(t, after.nT - 1)]
      diff[f * nT + t] = Math.max(0, beforeValue - afterValue)
    }
  }
  return makeSpectrogram(before.frequencyHz.slice(0, nF), before.timeS.slice(0, nT), diff, {
    minDb: 0,
    maxDb: 18,
  })
}

const REFERENCE_PAIR: SanitizerPair = synthesizeSanitizerPair()

export function SanitizerPanel({ sourceId, online, onProbe, colormap }: SanitizerPanelProps) {
  const service = SERVICE_BY_ID.vault
  const isReference = sourceId === 'reference'
  const [compare, setCompare] = useState<'sanitized' | 'diff'>('sanitized')
  const [playing, setPlaying] = useState<'raw' | 'sanitized' | null>(null)
  const audioRef = useRef<{ context: AudioContext; source: AudioBufferSourceNode } | null>(null)

  const payload = useMemo(
    () => ({
      config: {
        auto_detect_tonals: true,
        tonal_prominence_db: 18,
        persistence_fraction: 0.7,
        minimum_tonal_frequency_hz: 50,
        notch_quality_factor: 35,
      },
      preview_start_s: 0,
      preview_duration_s: 2,
      apply: false,
    }),
    [],
  )
  const request = useDebouncedRequest<SanitizerResponse>(
    service.url,
    isReference ? null : `/v1/recordings/${encodeURIComponent(sourceId)}/sanitize`,
    payload,
    0,
  )
  const remoteData = !isReference ? request.data : null

  const pair: SanitizerPair = useMemo(() => {
    if (remoteData && remoteData.before_samples.length > 0) {
      const before = Float32Array.from(remoteData.before_samples[0])
      const after = Float32Array.from(remoteData.after_samples[0] ?? remoteData.before_samples[0])
      const times = remoteData.preview_time_s
      const durationS =
        times.length >= 2 ? Math.max(0.05, times[times.length - 1] - times[0]) : 2
      return {
        before,
        after,
        notchedFrequenciesHz: remoteData.notched_frequencies_hz,
        sampleRate: before.length / durationS,
        durationS,
      }
    }
    return REFERENCE_PAIR
  }, [remoteData])

  const { beforeSpec, afterSpec, diffSpec } = useMemo(() => {
    const nfft = pair.before.length >= 4096 ? 512 : 128
    const hop = Math.max(1, Math.floor(nfft / 4))
    const options = {
      nfft,
      hop,
      maxFrequencyHz: Math.min(8000, pair.sampleRate / 2),
    }
    const before = stftDb(pair.before, pair.sampleRate, options)
    const after = stftDb(pair.after, pair.sampleRate, options)
    return {
      beforeSpec: before,
      afterSpec: after,
      diffSpec: buildDiff(before, after),
    }
  }, [pair])

  const beforeView = useMemo(() => fullView(beforeSpec), [beforeSpec])
  const afterView = useMemo(() => fullView(afterSpec), [afterSpec])
  const diffView = useMemo(() => fullView(diffSpec), [diffSpec])

  const stopPlayback = () => {
    if (audioRef.current) {
      try {
        audioRef.current.source.stop()
      } catch {
        // The source may already have stopped.
      }
      audioRef.current.source.disconnect()
      void audioRef.current.context.close()
      audioRef.current = null
    }
    setPlaying(null)
  }

  const togglePlayback = (kind: 'raw' | 'sanitized') => {
    if (playing === kind) {
      stopPlayback()
      return
    }
    stopPlayback()
    const context = getAudioContext()
    const samples = kind === 'raw' ? pair.before : pair.after
    const source = context.createBufferSource()
    source.buffer = toAudioBuffer(context, samples, pair.sampleRate)
    source.loop = true
    source.connect(context.destination)
    audioRef.current = { context, source }
    void context.resume()
    source.start()
    setPlaying(kind)
  }

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        try {
          audioRef.current.source.stop()
        } catch {
          // The source may already have stopped.
        }
        void audioRef.current.context.close()
        audioRef.current = null
      }
    }
  }, [])

  const loading = !isReference && request.loading && !remoteData
  const error = !isReference ? request.error : null
  const retryAll = () => {
    onProbe()
    request.retry()
  }

  const rmsReduction = rmsDb(pair.before) - rmsDb(pair.after)
  const privacyStatus = remoteData?.privacy_status ?? 'preview_only'
  const sourceLabel = isReference ? 'REFERENCE CAPTURE' : sourceId
  const notches = pair.notchedFrequenciesHz

  return (
    <>
      <ServiceBanner
        service={service}
        online={online}
        note="reference capture active"
        onRetry={retryAll}
      />
      <div className="readouts">
        <Readout
          label="Notched tones"
          value={notches.length.toFixed(0)}
          unit="lines"
          tone="pressure"
          detail={sourceLabel}
        />
        <Readout
          label="Tone frequencies"
          value={notches.length ? `${Math.min(...notches).toFixed(0)}–${Math.max(...notches).toFixed(0)}` : '—'}
          unit="Hz"
          detail={notches.map((value) => value.toFixed(0)).join(' · ')}
        />
        <Readout
          label="RMS reduction"
          value={rmsReduction.toFixed(2)}
          unit="dB"
          tone="motion"
          detail={`Preview ${pair.durationS.toFixed(1)} s`}
        />
        <Readout
          label="Privacy status"
          value={privacyStatus.replace('_', ' ').toUpperCase()}
          detail={remoteData?.derivative_recording_id ? 'Derivative stored' : 'Original untouched'}
        />
      </div>

      {loading && <LoadingState label="Building sanitizer preview" />}
      {error && !loading && <ErrorState message={error} onRetry={retryAll} />}
      {!loading && !error && (
        <div className="stage-grid stage-grid-split">
          <Panel
            label="Raw capture"
            action={
              <div className="panel-tools">
                <ProvenanceBadge
                  source={isReference ? 'reference' : 'live'}
                  detail={isReference ? 'Synthetic preview audio' : 'mariphony-vault :8001'}
                />
                <span className="panel-meta">BEFORE</span>
                <button
                  type="button"
                  className="button button-xs"
                  aria-pressed={playing === 'raw'}
                  onClick={() => togglePlayback('raw')}
                >
                  {playing === 'raw' ? 'Stop' : 'Play'}
                </button>
              </div>
            }
            footer={
              <div className="scene-legend">
                <span>
                  <i className="swatch swatch-pressure" />
                  {sourceLabel}
                </span>
                <span className="legend-meta">
                  {(pair.sampleRate / 1000).toFixed(1)} kHz · mono preview
                </span>
              </div>
            }
          >
            <SpectrogramCanvas
              data={beforeSpec}
              colormap={colormap}
              view={beforeView}
              mode="pan"
              selection={null}
              static
            />
          </Panel>

          <Panel
            label={compare === 'diff' ? 'DEFENSE_SANITIZED · diff' : 'DEFENSE_SANITIZED'}
            action={
              <div className="panel-tools">
                <Seg
                  label="Sanitized comparison"
                  value={compare}
                  onChange={setCompare}
                  options={[
                    { value: 'sanitized', label: 'After' },
                    { value: 'diff', label: 'Diff' },
                  ]}
                />
                <button
                  type="button"
                  className="button button-xs"
                  aria-pressed={playing === 'sanitized'}
                  onClick={() => togglePlayback('sanitized')}
                >
                  {playing === 'sanitized' ? 'Stop' : 'Play'}
                </button>
              </div>
            }
            footer={
              <div className="scene-legend">
                {compare === 'diff' ? (
                  <>
                    <span>
                      <i className="swatch swatch-alert" />
                      Suppression · before − after dB
                    </span>
                    <span className="legend-meta">Notched tonals removed</span>
                  </>
                ) : (
                  <>
                    <span>
                      <i className="swatch swatch-pressure" />
                      Notch filtered · Q 35
                    </span>
                    <span className="legend-meta">A/B playback</span>
                  </>
                )}
              </div>
            }
          >
            {compare === 'diff' ? (
              <SpectrogramCanvas
                data={diffSpec}
                colormap="magma"
                view={diffView}
                mode="pan"
                selection={null}
                static
              />
            ) : (
              <SpectrogramCanvas
                data={afterSpec}
                colormap={colormap}
                view={afterView}
                mode="pan"
                selection={null}
                static
              />
            )}
          </Panel>
        </div>
      )}
    </>
  )
}
