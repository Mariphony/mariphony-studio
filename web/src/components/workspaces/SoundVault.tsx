import { useEffect, useMemo, useState } from 'react'
import { getJson, postJson } from '../../lib/api'
import {
  REFERENCE_DURATION_S,
  REFERENCE_MAX_FREQ_HZ,
  REFERENCE_RECORDING_ID,
  generateReferenceSpectrogram,
  makeSpectrogram,
  type ColormapId,
  type SpecBox,
  type SpecView,
  type Spectrogram,
} from '../../lib/spectro'
import { SERVICE_BY_ID } from '../../lib/services'
import type {
  MysteryAnnotationRecord,
  RecordingCatalogEntry,
  SpectrogramTile,
} from '../../types'
import { SpectrogramCanvas, type SpecAnnotation } from '../SpectrogramCanvas'
import {
  ErrorState,
  LoadingState,
  Panel,
  Param,
  ProvenanceBadge,
  Readout,
  Seg,
  ServiceBanner,
  Tag,
} from '../WorkspaceShared'
import { HmdPanel } from '../vault/HmdPanel'
import { SanitizerPanel } from '../vault/SanitizerPanel'

const MYSTERY_CODES = [
  { value: 'BIO.MYSTERY.COASTAL.FISH_LIKE', label: 'BIO.MYSTERY.COASTAL.FISH_LIKE' },
  { value: 'BIO.MYSTERY.COASTAL', label: 'BIO.MYSTERY.COASTAL' },
]

interface LocalAnnotation {
  id: string
  code: string
  box: SpecBox
  visual: string[]
  edna: string[]
  consensus: string
  local: boolean
}

interface SoundVaultProps {
  online: boolean | null
  onProbe: () => void
}

function referenceView(): SpecView {
  return { t0: 0, t1: REFERENCE_DURATION_S, f0: 0, f1: REFERENCE_MAX_FREQ_HZ }
}

function recordingView(entry: RecordingCatalogEntry | undefined): SpecView {
  if (!entry) return referenceView()
  return {
    t0: 0,
    t1: entry.recording_asset.duration_s,
    f0: 0,
    f1: Math.min(entry.sample_rate_hz / 2, 12_000),
  }
}

function toLocalAnnotation(record: MysteryAnnotationRecord): LocalAnnotation {
  const annotation = record.annotation
  return {
    id: record.annotation_id,
    code: annotation.sound_code ?? annotation.taxon_id ?? 'BIO.MYSTERY.COASTAL',
    box: {
      t0: annotation.start_time_s,
      t1: annotation.end_time_s,
      f0: annotation.min_frequency_hz,
      f1: annotation.max_frequency_hz,
    },
    visual: record.visual_camera_frame_uris,
    edna: record.edna_voucher_ids,
    consensus: record.consensus_status,
    local: false,
  }
}

export function SoundVault({ online, onProbe }: SoundVaultProps) {
  const service = SERVICE_BY_ID.vault
  const reference = useMemo(() => generateReferenceSpectrogram(), [])
  const [mode, setMode] = useState<'spectrogram' | 'hmd' | 'sanitizer'>('spectrogram')
  const [colormap, setColormap] = useState<ColormapId>('ice')
  const [freqScale, setFreqScale] = useState<'linear' | 'log'>('linear')
  const [dbShift, setDbShift] = useState(0)
  const [channelIndex, setChannelIndex] = useState(0)
  const [interaction, setInteraction] = useState<'pan' | 'tag'>('pan')
  const [recordings, setRecordings] = useState<RecordingCatalogEntry[]>([])
  const [recordingsVersion, setRecordingsVersion] = useState(0)
  const [sourceId, setSourceId] = useState<string>('reference')
  const [view, setView] = useState<SpecView>(referenceView())
  const [selection, setSelection] = useState<SpecBox | null>(null)
  const [annotations, setAnnotations] = useState<LocalAnnotation[]>([])
  const [annotationsVersion, setAnnotationsVersion] = useState(0)

  const [remoteSpec, setRemoteSpec] = useState<Spectrogram | null>(null)
  const [remoteTileMeta, setRemoteTileMeta] = useState<{
    level: number
    channels: string[]
    units: string[]
  } | null>(null)
  const [remoteLoading, setRemoteLoading] = useState(false)
  const [remoteError, setRemoteError] = useState<string | null>(null)
  const [remoteVersion, setRemoteVersion] = useState(0)

  const [code, setCode] = useState(MYSTERY_CODES[0].value)
  const [confidence, setConfidence] = useState(0.8)
  const [frameUri, setFrameUri] = useState('')
  const [edna, setEdna] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitNote, setSubmitNote] = useState<string | null>(null)

  const isReference = sourceId === 'reference'
  const recording = recordings.find((entry) => entry.recording_id === sourceId)

  useEffect(() => {
    const controller = new AbortController()
    void getJson<RecordingCatalogEntry[]>(service.url, '/v1/recordings?limit=50', controller.signal)
      .then((list) => setRecordings(list))
      .catch(() => {
        if (!controller.signal.aborted) setRecordings([])
      })
    return () => controller.abort()
  }, [service.url, recordingsVersion, online])

  useEffect(() => {
    if (isReference) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setRemoteLoading(true)
      setRemoteError(null)
      const query = new URLSearchParams({
        t0: view.t0.toFixed(3),
        t1: view.t1.toFixed(3),
        fmin: view.f0.toFixed(1),
        fmax: view.f1.toFixed(1),
      })
      void getJson<SpectrogramTile>(
        service.url,
        `/v1/recordings/${encodeURIComponent(sourceId)}/spectrogram?${query.toString()}`,
        controller.signal,
      )
        .then((tile) => {
          const safeIdx = Math.min(channelIndex, Math.max(0, tile.psd_db.length - 1))
          const channel = tile.psd_db[safeIdx] ?? []
          const nF = tile.frequency_hz.length
          const nT = tile.time_s.length
          const db = new Float32Array(nF * nT)
          for (let f = 0; f < nF; f += 1) {
            const row = channel[f] ?? []
            for (let t = 0; t < nT; t += 1) {
              db[f * nT + t] = row[t] ?? -120
            }
          }
          setRemoteTileMeta({
            level: tile.level,
            channels: tile.channel_types,
            units: tile.units_by_channel,
          })
          setRemoteSpec(makeSpectrogram(tile.frequency_hz, tile.time_s, db))
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted) {
            setRemoteError(cause instanceof Error ? cause.message : 'Spectrogram request failed')
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setRemoteLoading(false)
        })
    }, 220)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [channelIndex, isReference, remoteVersion, service.url, sourceId, view])

  useEffect(() => {
    if (isReference) return
    const controller = new AbortController()
    void getJson<{ items: MysteryAnnotationRecord[] }>(
      service.url,
      `/v1/mystery-annotations?recording_id=${encodeURIComponent(sourceId)}`,
      controller.signal,
    )
      .then((response) => setAnnotations(response.items.map(toLocalAnnotation)))
      .catch(() => {
        // Offline annotation history stays empty; the banner exposes Retry.
      })
    return () => controller.abort()
  }, [annotationsVersion, isReference, service.url, sourceId])

  const baseSpecData = isReference ? reference : remoteSpec
  const specData = useMemo(() => {
    if (!baseSpecData) return null
    if (dbShift === 0) return baseSpecData
    return {
      ...baseSpecData,
      minDb: baseSpecData.minDb - dbShift,
      maxDb: baseSpecData.maxDb - dbShift,
    }
  }, [baseSpecData, dbShift])
  const fullBounds = useMemo(
    () => (isReference ? referenceView() : recordingView(recording)),
    [isReference, recording],
  )
  const specView = view

  const selectSource = (id: string) => {
    setSourceId(id)
    setChannelIndex(0)
    setSelection(null)
    setSubmitError(null)
    setSubmitNote(null)
    setAnnotations([])
    setRemoteTileMeta(null)
    const entry = recordings.find((item) => item.recording_id === id)
    setView(id === 'reference' ? referenceView() : recordingView(entry))
  }

  const resetView = () => {
    setView(isReference ? referenceView() : recordingView(recording))
  }

  const retryVault = () => {
    onProbe()
    setRecordingsVersion((value) => value + 1)
    setRemoteVersion((value) => value + 1)
    setAnnotationsVersion((value) => value + 1)
  }

  const handleSelect = (box: SpecBox) => {
    setSelection(box)
    setSubmitError(null)
    setSubmitNote(null)
  }

  const submitAnnotation = async () => {
    if (!selection) return
    const visual = frameUri
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
    for (const uri of visual) {
      try {
        const parsed = new URL(uri)
        if (!parsed.protocol.startsWith('http')) {
          setSubmitError(`Visual frame URI must be http(s): ${uri}`)
          return
        }
      } catch {
        setSubmitError(`Invalid visual frame URL: ${uri}`)
        return
      }
    }
    const vouchers = edna
      .split(/[\s,]+/)
      .map((value) => value.trim())
      .filter(Boolean)
    setSubmitError(null)
    setSubmitNote(null)
    const box: SpecBox = {
      t0: Number(selection.t0.toFixed(3)),
      t1: Number(selection.t1.toFixed(3)),
      f0: Number(selection.f0.toFixed(1)),
      f1: Number(selection.f1.toFixed(1)),
    }
    if (box.t1 <= box.t0 || box.f1 <= box.f0) {
      setSubmitError('Selection is too small to tag.')
      return
    }
    if (isReference) {
      setAnnotations((current) => [
        ...current,
        {
          id: `local-${Date.now()}`,
          code,
          box,
          visual,
          edna: vouchers,
          consensus: 'local_draft',
          local: true,
        },
      ])
      setSelection(null)
      setSubmitNote('Draft stored for this session only. Select a registered recording to persist it.')
      return
    }
    setSubmitting(true)
    try {
      const record = await postJson<MysteryAnnotationRecord>(service.url, '/v1/mystery-annotations', {
        recording_id: sourceId,
        annotation: {
          start_time_s: box.t0,
          end_time_s: box.t1,
          min_frequency_hz: box.f0,
          max_frequency_hz: box.f1,
          taxon_id: code,
          sound_code: code,
          sound_type: 'mystery_sound',
          behavioral_context: 'unknown',
          confidence_score: confidence,
          annotator_type: 'human_expert',
        },
        visual_camera_frame_uris: visual,
        edna_voucher_ids: vouchers,
      })
      setAnnotations((current) => [toLocalAnnotation(record), ...current])
      setSelection(null)
      setAnnotationsVersion((value) => value + 1)
      setSubmitNote(`Saved annotation ${record.annotation_id.slice(0, 8)} · revision ${record.revision}`)
    } catch (cause) {
      onProbe()
      setSubmitError(cause instanceof Error ? cause.message : 'Annotation request failed')
    } finally {
      setSubmitting(false)
    }
  }

  const canvasAnnotations: SpecAnnotation[] = annotations.map((item) => ({
    id: item.id,
    box: item.box,
    label: item.code.replace('BIO.MYSTERY.', 'M.'),
  }))

  const activeUnit =
    (!isReference && remoteTileMeta?.units[channelIndex]) || 'dB re 1 µPa²/Hz'
  const viewSpanT = view.t1 - view.t0
  const viewSpanF = view.f1 - view.f0
  const sourceLabel = isReference ? REFERENCE_RECORDING_ID : sourceId
  const localCount = annotations.filter((item) => item.local).length

  const loadingSpec = !isReference && remoteLoading && !specData
  const errorSpec = !isReference ? remoteError : null

  return (
    <div className="workspace">
      <aside className="rail">
        <section className="rail-section rail-section-tight">
          <h2 className="rail-label">Workspace</h2>
          <Seg
            full
            label="Vault workspace"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'spectrogram', label: 'Spec' },
              { value: 'hmd', label: 'HMD' },
              { value: 'sanitizer', label: 'Sanitizer' },
            ]}
          />
        </section>

        <section className="rail-section">
          <h2 className="rail-label">Source</h2>
          <select
            className="select"
            aria-label="Recording source"
            value={sourceId}
            onChange={(event) => selectSource(event.target.value)}
          >
            <option value="reference">REF · synthetic shelf tile</option>
            {recordings.map((entry) => (
              <option key={entry.recording_id} value={entry.recording_id}>
                {entry.recording_id}
              </option>
            ))}
          </select>
          <dl className="kv kv-gap">
            <dt>Source</dt>
            <dd>{sourceLabel}</dd>
            <dt>Kind</dt>
            <dd>{isReference ? 'Reference synthetic' : 'Vault Zarr tile'}</dd>
            <dt>Duration</dt>
            <dd>{isReference ? '60.0 s' : `${(recording?.recording_asset.duration_s ?? 0).toFixed(1)} s`}</dd>
            <dt>Sample rate</dt>
            <dd>
              {isReference
                ? '16.0 kHz'
                : `${((recording?.sample_rate_hz ?? 0) / 1000).toFixed(1)} kHz`}
            </dd>
            {!isReference && remoteSpec && (
              <>
                <dt>Tile level</dt>
                <dd>{remoteLoading ? 'Refreshing…' : `L${remoteTileMeta?.level ?? 0}`}</dd>
              </>
            )}
            {!isReference && recording?.recording_asset.deployment?.sensor_depth_m !== undefined && (
              <>
                <dt>Sensor depth</dt>
                <dd>{recording.recording_asset.deployment.sensor_depth_m.toFixed(0)} m</dd>
              </>
            )}
          </dl>
          {!isReference && remoteTileMeta && remoteTileMeta.channels.length > 1 && (
            <>
              <span className="param-label-block">Channel</span>
              <select
                className="select"
                aria-label="Sensor channel"
                value={String(channelIndex)}
                onChange={(event) => setChannelIndex(Number(event.target.value))}
              >
                {remoteTileMeta.channels.map((ch, idx) => (
                  <option key={ch} value={String(idx)}>
                    {ch}
                  </option>
                ))}
              </select>
            </>
          )}
        </section>

        {mode === 'spectrogram' && (
          <>
            <section className="rail-section">
              <h2 className="rail-label">Viewport</h2>
              <span className="param-label-block param-label-flush">
                Colormap
              </span>
              <div className="mt-8">
                <Seg
                  full
                  label="Colormap"
                  value={colormap}
                  onChange={setColormap}
                  options={[
                    { value: 'ice', label: 'Ice' },
                    { value: 'magma', label: 'Magma' },
                  ]}
                />
              </div>
              <span className="param-label-block">Frequency axis</span>
              <div className="mt-8">
                <Seg
                  full
                  label="Frequency scale"
                  value={freqScale}
                  onChange={setFreqScale}
                  options={[
                    { value: 'linear', label: 'Linear' },
                    { value: 'log', label: 'Log' },
                  ]}
                />
              </div>
              <div className="mt-14">
                <Param
                  label="Gain offset"
                  value={dbShift}
                  min={-15}
                  max={15}
                  step={1}
                  unit="dB"
                  digits={0}
                  onChange={setDbShift}
                />
              </div>
              <span className="param-label-block">Pointer</span>
              <div className="mt-8">
                <Seg
                  full
                  label="Pointer mode"
                  value={interaction}
                  onChange={setInteraction}
                  options={[
                    { value: 'pan', label: 'Pan' },
                    { value: 'tag', label: 'Tag box' },
                  ]}
                />
              </div>
              <button type="button" className="button button-block" onClick={resetView}>
                Reset view
              </button>
              <div className="form-note">
                {interaction === 'pan'
                  ? 'Drag to pan. Wheel to zoom. Double-click to reset.'
                  : 'Drag a time–frequency box to tag. Wheel still zooms.'}
              </div>
            </section>

            <section className="rail-section">
              <h2 className="rail-label">Tag selection</h2>
              {selection ? (
                <>
                  <dl className="kv">
                    <dt>Time</dt>
                    <dd>
                      {selection.t0.toFixed(2)}–{selection.t1.toFixed(2)} s
                    </dd>
                    <dt>Frequency</dt>
                    <dd>
                      {selection.f0.toFixed(0)}–{selection.f1.toFixed(0)} Hz
                    </dd>
                  </dl>
                  <span className="param-label-block">Code</span>
                  <select
                    className="select"
                    aria-label="Mystery sound code"
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                  >
                    {MYSTERY_CODES.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <div className="mt-14">
                    <Param
                      label="Confidence"
                      value={confidence}
                      min={0.5}
                      max={1}
                      step={0.05}
                      unit=""
                      onChange={setConfidence}
                    />
                  </div>
                  <label className="param-label-block" htmlFor="frame-uri">
                    Visual frame URL
                  </label>
                  <input
                    id="frame-uri"
                    className="input"
                    type="text"
                    placeholder="https://…/frame.jpg"
                    value={frameUri}
                    onChange={(event) => setFrameUri(event.target.value)}
                  />
                  <label className="param-label-block" htmlFor="edna-voucher">
                    eDNA voucher IDs
                  </label>
                  <input
                    id="edna-voucher"
                    className="input"
                    type="text"
                    placeholder="EDNA-0042, EDNA-0043"
                    value={edna}
                    onChange={(event) => setEdna(event.target.value)}
                  />
                  <div className="form-actions">
                    <button
                      type="button"
                      className="button button-xs"
                      disabled={submitting || (!isReference && online === false)}
                      onClick={() => void submitAnnotation()}
                    >
                      {submitting
                        ? 'Saving…'
                        : isReference
                          ? 'Add local draft'
                          : 'Save annotation'}
                    </button>
                    <button
                      type="button"
                      className="button button-xs"
                      onClick={() => {
                        setSelection(null)
                        setSubmitError(null)
                      }}
                    >
                      Clear
                    </button>
                  </div>
                  {isReference && (
                    <div className="form-note">
                      Reference tile is not a vault recording. Drafts stay in this session.
                    </div>
                  )}
                  {online === false && !isReference && (
                    <div className="form-error">Vault API is offline. Retry before saving.</div>
                  )}
                  {submitError && <div className="form-error">{submitError}</div>}
                  {submitNote && <div className="form-note">{submitNote}</div>}
                </>
              ) : (
                <div className="anno-empty">
                  {submitNote ?? 'Switch to Tag box and drag on the spectrogram to capture a BIO.MYSTERY.* annotation.'}
                </div>
              )}
            </section>

            <section className="rail-section">
              <h2 className="rail-label">Annotations · {annotations.length}</h2>
              {annotations.length === 0 ? (
                <div className="anno-empty">No annotations for this source.</div>
              ) : (
                <div className="anno-list">
                  {annotations.map((item) => (
                    <div className="anno-item" key={item.id}>
                      <div className="anno-head">
                        <span className="anno-code">{item.code}</span>
                        <Tag tone={item.consensus === 'consensus_reached' ? 'pressure' : 'neutral'}>
                          {item.local ? 'LOCAL' : item.consensus === 'consensus_reached' ? 'CONSENSUS' : 'PENDING'}
                        </Tag>
                      </div>
                      <span className="anno-meta">
                        {item.box.t0.toFixed(1)}–{item.box.t1.toFixed(1)} s ·{' '}
                        {item.box.f0.toFixed(0)}–{item.box.f1.toFixed(0)} Hz
                      </span>
                      <span className="anno-meta">
                        {item.visual.length} visual · {item.edna.length} eDNA
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        <div className="rail-foot">
          Zarr PSD tiles · dB re 1 µPa²/Hz · 60 s synthetic reference shelf
        </div>
      </aside>

      <section className="stage">
        {mode === 'sanitizer' ? (
          <SanitizerPanel
            sourceId={sourceId}
            online={online}
            onProbe={onProbe}
            colormap={colormap}
          />
        ) : mode === 'hmd' ? (
          <HmdPanel sourceId={sourceId} online={online} onProbe={onProbe} />
        ) : (
          <>
            <ServiceBanner
              service={service}
              online={online}
              note="reference tile active"
              onRetry={retryVault}
            />
            <div className="readouts">
              <Readout label="Source" value={sourceLabel} detail={isReference ? 'Synthetic reference' : 'Vault recording'} />
              <Readout
                label="View span"
                value={`${viewSpanT.toFixed(viewSpanT < 10 ? 2 : 1)} s`}
                unit={`· ${(viewSpanF / 1000).toFixed(1)} kHz`}
                tone="pressure"
                detail={`${(viewSpanF).toFixed(0)} Hz window`}
              />
              <Readout
                label="Box selection"
                value={
                  selection
                    ? `${(selection.t1 - selection.t0).toFixed(2)} s`
                    : '—'
                }
                unit={selection ? `× ${(selection.f1 - selection.f0).toFixed(0)} Hz` : undefined}
                tone="motion"
                detail={selection ? `${selection.f0.toFixed(0)}–${selection.f1.toFixed(0)} Hz` : 'No box'}
              />
              <Readout
                label="Annotations"
                value={annotations.length.toFixed(0)}
                detail={localCount > 0 ? `${localCount} local draft` : 'Vault records'}
              />
            </div>

            <div className="stage-grid">
              <Panel
                label="Spectrogram"
                action={
                  <div className="panel-tools">
                    <ProvenanceBadge
                      source={isReference ? 'reference' : 'live'}
                      detail={isReference ? 'Synthetic reference tile' : 'mariphony-vault :8001'}
                    />
                    <span className="panel-meta">
                      {isReference
                        ? 'REFERENCE TILE'
                        : remoteLoading
                          ? 'LOADING TILE'
                          : `ZARR · ${sourceId}`}
                    </span>
                    <Seg
                      label="Pointer mode"
                      value={interaction}
                      onChange={setInteraction}
                      options={[
                        { value: 'pan', label: 'Pan' },
                        { value: 'tag', label: 'Tag' },
                      ]}
                    />
                  </div>
                }
                footer={
                  <div className="scene-legend">
                    <span>
                      <i className={`swatch ${colormap === 'ice' ? 'swatch-pressure' : 'swatch-motion'}`} />
                      {colormap === 'ice' ? 'Monochrome ice' : 'Magma'} · {activeUnit}
                    </span>
                    <span>
                      {interaction === 'pan'
                        ? 'Drag pan · wheel zoom · double-click reset'
                        : 'Drag tag box · wheel zoom'}
                    </span>
                    <span className="legend-meta">
                      {specView.t0.toFixed(1)}–{specView.t1.toFixed(1)} s ·{' '}
                      {(specView.f0 / 1000).toFixed(1)}–{(specView.f1 / 1000).toFixed(1)} kHz
                    </span>
                  </div>
                }
              >
                {loadingSpec && <LoadingState label="Fetching spectrogram tile" />}
                {errorSpec && !loadingSpec && <ErrorState message={errorSpec} onRetry={retryVault} />}
                {!loadingSpec && !errorSpec && specData && (
                  <SpectrogramCanvas
                    data={specData}
                    colormap={colormap}
                    view={specView}
                    fullBounds={fullBounds}
                    freqScale={freqScale}
                    unitLabel={activeUnit.startsWith('dB') ? 'dB' : activeUnit}
                    mode={interaction}
                    selection={selection}
                    annotations={canvasAnnotations}
                    onViewChange={setView}
                    onSelect={handleSelect}
                  />
                )}
              </Panel>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
