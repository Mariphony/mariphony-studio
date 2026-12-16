import type { Layer, PickingInfo } from '@deck.gl/core'
import { PathLayer, PolygonLayer, ScatterplotLayer } from '@deck.gl/layers'
import { useMemo, useState } from 'react'
import { useDebouncedRequest } from '../../hooks/useDebouncedRequest'
import {
  SHIPPING_LANE,
  corridorPolygon,
  corridorLengthNm,
  type LngLat,
} from '../../lib/geo'
import {
  CORRIDOR_SPEED_LIMIT_KN,
  TAXA,
  buildEia,
  downloadText,
  evaluateCompliance,
  type ComplianceParams,
  type ComplianceStatus,
} from '../../lib/policy'
import { SERVICE_BY_ID } from '../../lib/services'
import { OceanMap, type MapLegendItem } from '../OceanMap'
import {
  Panel,
  Param,
  ProvenanceBadge,
  Readout,
  Seg,
  ServiceBanner,
  Tag,
} from '../WorkspaceShared'

interface PolicyRoutingProps {
  online: boolean | null
  onProbe: () => void
}

type PolicyView = 'compliance' | 'restoration'

interface MetricCheckApi {
  metric: string
  unit: string
  measured: number | null
  caution_limit: number
  fail_limit: number
  margin_to_fail: number | null
  status: 'PASS' | 'CAUTION' | 'FAIL' | 'NOT_ASSESSED'
}

interface TaxonEvaluationApi {
  group: string
  label: string
  status: 'PASS' | 'CAUTION' | 'FAIL' | 'NOT_ASSESSED'
  checks: MetricCheckApi[]
  governing_metric: string | null
  governing_margin: number | null
  behavioural_ceiling_exceeded: boolean
}

interface WeightedAssessmentApi {
  standard: 'nmfs_2024_v3' | 'southall_2019'
  hearing_group: 'LF' | 'HF' | 'VHF' | 'PCW' | 'OCW'
  label: string
  weighted_sel_24h_db: number
  tts_sel_limit_db: number
  injury_sel_limit_db: number
  sel_margin_to_injury_db: number
  status: string
}

interface RulebookEvaluationApi {
  rulebook_version: string
  overall_status: 'PASS' | 'CAUTION' | 'FAIL' | 'NOT_ASSESSED'
  pass_count: number
  caution_count: number
  fail_count: number
  masking_loss_pct: number | null
  taxon_results: TaxonEvaluationApi[]
  weighted_assessments?: WeightedAssessmentApi[]
}

interface RoutingApiResponse {
  vessel_id: string
  binding_speed_limit_kn: number
  evaluated_speed_kn: number
  zones: {
    zone_id: string
    cetacean_group: string
    radius_m: number
    recommended_speed_limit_kn: number
    source_level_reduction_db: number
  }[]
  zone_geojson: {
    features: {
      geometry: { coordinates: [number, number][][] }
      properties: { taxon_code?: string; max_speed_kn?: number; radius_m?: number }
    }[]
  }
  propagation: {
    absorption_db_per_km: number
    radius_m: number
  }
  mepc_score: {
    score: number
    rating: string
    source_level_reduction_db: number
  }
}

interface EiaApiResponse {
  determination: string
  markdown: string
  html: string
}

interface RestorationApiResponse {
  plan: {
    required_source_level_db: number
    playback_gain_db: number
    headroom_db: number
    feasible: boolean
    ready_for_deployment: boolean
    speakers: { speaker_id: string; latitude_deg: number; longitude_deg: number; x_m: number; y_m: number }[]
    near_field: {
      min_listener_distance_m: number
      nearest_habitat_distance_m: number
      spherical_acceleration_db: number
      near_field_boost_db: number
      compliant: boolean
    }
    coverage: { min_spl_db: number; mean_spl_db: number; max_spl_db: number; spread_db: number }
  }
  tracking: {
    sustained_recovery: boolean
    positive_period_count: number
    total_period_count: number
    summary: string
    periods: { period_label: string; effect_size: number; p_value: number; positive: boolean }[]
  } | null
}

function vesselPositions(fractions: number[]): LngLat[] {
  const positions: LngLat[] = []
  for (const fraction of fractions) {
    const scaled = fraction * (SHIPPING_LANE.length - 1)
    const index = Math.min(SHIPPING_LANE.length - 2, Math.floor(scaled))
    const mix = scaled - index
    const [aLon, aLat] = SHIPPING_LANE[index]
    const [bLon, bLat] = SHIPPING_LANE[index + 1]
    positions.push([aLon + (bLon - aLon) * mix, aLat + (bLat - aLat) * mix])
  }
  return positions
}

const VESSEL_TRACKS = vesselPositions([0.16, 0.38, 0.62, 0.84])
const ASSESSMENT_DATE = new Date().toISOString().slice(0, 10)

function statusTone(status: ComplianceStatus | string) {
  if (status === 'FAIL') return 'alert' as const
  if (status === 'CAUTION') return 'motion' as const
  return 'neutral' as const
}

export function PolicyRouting({ online, onProbe }: PolicyRoutingProps) {
  const service = SERVICE_BY_ID.policy
  const [view, setView] = useState<PolicyView>('compliance')
  const [sourceLevelDb, setSourceLevelDb] = useState(195)
  const [rangeM, setRangeM] = useState(200)
  const [frequencyHz, setFrequencyHz] = useState(120)
  const [speedKn, setSpeedKn] = useState(14)
  const [corridorWidthNm, setCorridorWidthNm] = useState(6)
  const [format, setFormat] = useState<'markdown' | 'html'>('markdown')

  // Reef restoration params
  const [habitatRadiusM, setHabitatRadiusM] = useState(50)
  const [speakerCount, setSpeakerCount] = useState(3)
  const [targetEdgeSpl, setTargetEdgeSpl] = useState(118)

  const params = useMemo<ComplianceParams>(
    () => ({ sourceLevelDb, rangeM, frequencyHz, speedKn, corridorWidthNm }),
    [sourceLevelDb, rangeM, frequencyHz, speedKn, corridorWidthNm],
  )
  const localCompliance = useMemo(() => evaluateCompliance(params), [params])
  const localEia = useMemo(() => buildEia(params, localCompliance), [localCompliance, params])
  const corridorNm = corridorLengthNm(SHIPPING_LANE)

  const exposurePayload = useMemo(
    () => ({
      exposure: {
        scenario_id: 'studio-screening',
        spl_rms_db: Number(localCompliance.receivedSplDb.toFixed(2)),
        spl_peak_db: Number((localCompliance.receivedSplDb + 12).toFixed(2)),
        sel_cum_db: Number((localCompliance.receivedSplDb + 6).toFixed(2)),
        particle_acceleration_db: Number(localCompliance.particleAccelDb.toFixed(2)),
        baseline_band_noise_db: 95.0,
        exposed_band_noise_db: Number(Math.max(95.0, localCompliance.receivedSplDb - 40).toFixed(2)),
      },
      rulebook_version: '2026.1',
      spectrum: {
        frequencies_hz: [63, 125, 250, 500, 1000, 2000, 4000, 8000],
        band_levels_db: [
          Number((localCompliance.receivedSplDb - 14).toFixed(1)),
          Number((localCompliance.receivedSplDb - 10).toFixed(1)),
          Number((localCompliance.receivedSplDb - 8).toFixed(1)),
          Number((localCompliance.receivedSplDb - 11).toFixed(1)),
          Number((localCompliance.receivedSplDb - 16).toFixed(1)),
          Number((localCompliance.receivedSplDb - 21).toFixed(1)),
          Number((localCompliance.receivedSplDb - 26).toFixed(1)),
          Number((localCompliance.receivedSplDb - 31).toFixed(1)),
        ],
        duration_s: 86400,
        impulsivity: 'non_impulsive',
      },
    }),
    [localCompliance.particleAccelDb, localCompliance.receivedSplDb],
  )

  const thresholdsReq = useDebouncedRequest<RulebookEvaluationApi>(
    service.url,
    online === false ? null : '/v1/thresholds/evaluate',
    exposurePayload,
  )

  const routingPayload = useMemo(
    () => ({
      detections: [
        {
          annotation: {
            start_time_s: 0,
            end_time_s: 12,
            min_frequency_hz: 40,
            max_frequency_hz: 600,
            taxon_id: 'BIO.MAMMAL.MYSTICETE.HUMPBACK',
            sound_type: 'song',
            behavioral_context: 'foraging',
            confidence_score: 0.92,
            annotator_type: 'ai_model',
          },
          latitude_deg: 44.1,
          longitude_deg: -63.2,
        },
        {
          annotation: {
            start_time_s: 0,
            end_time_s: 5,
            min_frequency_hz: 1500,
            max_frequency_hz: 32000,
            taxon_id: 'BIO.MAMMAL.ODONTOCETE.ZIPHIIDAE',
            sound_type: 'echolocation_click',
            behavioral_context: 'foraging',
            confidence_score: 0.89,
            annotator_type: 'ai_model',
          },
          latitude_deg: 44.45,
          longitude_deg: -62.75,
        },
      ],
      vessel: {
        vessel_id: 'MV-SCOTIAN-01',
        reference_speed_kn: 18.0,
        planned_speed_kn: speedKn,
      },
      propagation: {
        frequency_hz: frequencyHz,
        vessel_source_level_db: sourceLevelDb,
        behavioural_threshold_db: 120.0,
        spreading_log10: 20.0,
      },
    }),
    [frequencyHz, sourceLevelDb, speedKn],
  )

  const routingReq = useDebouncedRequest<RoutingApiResponse>(
    service.url,
    online === false ? null : '/v1/maritime/slowdown-corridor',
    routingPayload,
  )

  const eiaPayload = useMemo(() => {
    const evals = thresholdsReq.data?.taxon_results
    if (!evals || evals.length === 0) return null
    return {
      project: {
        project_id: 'MARIPHONY-STUDIO-01',
        project_name: 'Scotian Shelf Transit & Acoustic Screening',
        developer: 'Mariphony Studio Operator',
        activity_type: 'Maritime transit & acoustic monitoring',
        country: 'Canada',
        region: 'Scotian Shelf',
        latitude_deg: 44.1,
        longitude_deg: -63.2,
        start_date: ASSESSMENT_DATE,
        duration_days: 30,
      },
      footprints: [
        {
          footprint_id: 'FP-01',
          label: 'Reference vessel transit',
          source_type: 'vessel',
          latitude_deg: 44.1,
          longitude_deg: -63.2,
          frequency_min_hz: Math.max(10, frequencyHz * 0.5),
          frequency_max_hz: frequencyHz * 2.0,
          source_level_db: sourceLevelDb,
          radius_m: routingReq.data?.propagation.radius_m ?? rangeM,
          duration_hours: 24.0,
        },
      ],
      evaluations: evals,
      rulebook_version: '2026.1',
    }
  }, [frequencyHz, rangeM, routingReq.data, sourceLevelDb, thresholdsReq.data])

  const eiaReq = useDebouncedRequest<EiaApiResponse>(
    service.url,
    online === false || eiaPayload === null ? null : '/v1/eia/generate',
    eiaPayload ?? {},
  )

  const restorationPayload = useMemo(
    () => ({
      plan: {
        site: { latitude_deg: 44.6, longitude_deg: -63.5, habitat_radius_m: habitatRadiusM },
        speaker_count: speakerCount,
        target_spl_db_at_edge: targetEdgeSpl,
      },
      monitoring: {
        metric: 'larval_settlement_per_m2',
        unit: 'settlers/m²',
        periods: [
          {
            period_label: '6 months',
            control_before: [10.1, 10.3, 9.9, 10.2],
            control_after: [10.4, 10.2, 10.6, 10.3],
            impact_before: [10.0, 10.2, 9.8, 10.1],
            impact_after: [15.1, 15.4, 14.9, 15.2],
          },
          {
            period_label: '12 months',
            control_before: [10.0, 10.2, 9.8, 10.1],
            control_after: [10.2, 10.1, 10.3, 10.0],
            impact_before: [10.1, 10.0, 9.9, 10.2],
            impact_after: [15.8, 16.0, 15.4, 15.7],
          },
        ],
      },
    }),
    [habitatRadiusM, speakerCount, targetEdgeSpl],
  )

  const restorationReq = useDebouncedRequest<RestorationApiResponse>(
    service.url,
    online === false || view !== 'restoration' ? null : '/v1/restoration/plan-and-track',
    restorationPayload,
  )

  const bindingLimit = routingReq.data?.binding_speed_limit_kn ?? CORRIDOR_SPEED_LIMIT_KN

  const layers = useMemo(() => {
    const list: Layer[] = [
      new PathLayer<{ path: LngLat[] }>({
        id: 'shipping-lane',
        data: [{ path: SHIPPING_LANE }],
        getPath: (item) => item.path,
        getColor: [161, 161, 170, 150],
        getWidth: 1.5,
        widthUnits: 'pixels',
      }),
      new PolygonLayer<{ ring: LngLat[] }>({
        id: 'slowdown-corridor',
        data: [{ ring: corridorPolygon(SHIPPING_LANE, corridorWidthNm) }],
        getPolygon: (item) => item.ring,
        getFillColor: [56, 189, 248, 34],
        getLineColor: [56, 189, 248, 200],
        getLineWidth: 1,
        lineWidthUnits: 'pixels',
        stroked: true,
        filled: true,
      }),
    ]

    if (routingReq.data) {
      list.push(
        new PolygonLayer<{
          ring: [number, number][]
          taxon_code?: string
          max_speed_kn?: number
          radius_m?: number
        }>({
          id: 'live-detection-zones',
          data: routingReq.data.zone_geojson.features.map((f) => ({
            ring: f.geometry.coordinates[0] ?? [],
            taxon_code: f.properties.taxon_code,
            max_speed_kn: f.properties.max_speed_kn,
            radius_m: f.properties.radius_m,
          })),
          getPolygon: (d) => d.ring,
          getFillColor: [245, 158, 11, 38],
          getLineColor: [245, 158, 11, 210],
          getLineWidth: 1.5,
          lineWidthUnits: 'pixels',
          stroked: true,
          filled: true,
          pickable: true,
        }),
      )
    }

    list.push(
      new ScatterplotLayer<{ position: LngLat; speedKn: number }>({
        id: 'corridor-vessels',
        data: VESSEL_TRACKS.map((position) => ({ position, speedKn })),
        getPosition: (item) => item.position,
        getRadius: 7000,
        radiusUnits: 'meters',
        getFillColor: (item) =>
          item.speedKn <= bindingLimit ? [56, 189, 248, 230] : [244, 63, 94, 230],
        stroked: true,
        getLineColor: [9, 9, 11, 255],
        getLineWidth: 2,
        lineWidthUnits: 'pixels',
        pickable: true,
      }),
    )
    return list
  }, [bindingLimit, corridorWidthNm, routingReq.data, speedKn])

  const liveEval = thresholdsReq.data
  const eiaDoc = eiaReq.data
    ? {
        markdown: eiaReq.data.markdown,
        html: eiaReq.data.html,
        filenameBase: localEia.filenameBase,
      }
    : localEia

  const download = () => {
    if (format === 'markdown') {
      downloadText(`${eiaDoc.filenameBase}.md`, eiaDoc.markdown, 'text/markdown;charset=utf-8')
    } else {
      downloadText(`${eiaDoc.filenameBase}.html`, eiaDoc.html, 'text/html;charset=utf-8')
    }
  }

  const speedExceedance = speedKn - bindingLimit
  const speedCompliant = speedKn <= bindingLimit
  const overallStatus = liveEval ? liveEval.overall_status : localCompliance.overall
  const passCount = liveEval ? liveEval.pass_count : localCompliance.passCount
  const cautionCount = liveEval ? liveEval.caution_count : localCompliance.cautionCount
  const failCount = liveEval ? liveEval.fail_count : localCompliance.failCount

  const retryAll = () => {
    onProbe()
    thresholdsReq.retry()
    routingReq.retry()
    eiaReq.retry()
    restorationReq.retry()
  }

  const mapLegend: MapLegendItem[] = [
    { label: `Vessel ≤ ${bindingLimit} kn`, color: '#38bdf8' },
    { label: 'Vessel over limit', color: '#f43f5e' },
    { label: 'Slowdown corridor', color: '#38bdf8' },
    { label: 'Cetacean exclusion zone', color: '#f59e0b' },
  ]

  const formatTooltip = (info: PickingInfo): string | null => {
    const obj = info.object as Record<string, unknown> | undefined
    if (!obj) return null
    if (typeof obj.taxon_code === 'string') {
      return `${obj.taxon_code} · limit ${String(obj.max_speed_kn ?? '?')} kn · R=${Number(obj.radius_m ?? 0).toFixed(0)} m`
    }
    if (typeof obj.speedKn === 'number') {
      return `Transit speed: ${obj.speedKn.toFixed(1)} kn (limit ${bindingLimit} kn)`
    }
    return null
  }

  const isLive = Boolean(liveEval || routingReq.data || restorationReq.data)

  return (
    <div className="workspace">
      <aside className="rail">
        <section className="rail-section rail-section-tight">
          <h2 className="rail-label">Policy module</h2>
          <Seg
            full
            label="Policy module"
            value={view}
            onChange={setView}
            options={[
              { value: 'compliance', label: 'Compliance' },
              { value: 'restoration', label: 'Restoration' },
            ]}
          />
        </section>

        {view === 'compliance' ? (
          <>
            <section className="rail-section">
              <h2 className="rail-label">Scenario</h2>
              <Param
                label="Source level"
                value={sourceLevelDb}
                min={140}
                max={200}
                step={1}
                unit="dB"
                digits={0}
                onChange={setSourceLevelDb}
              />
              <Param
                label="Assessment range"
                value={rangeM}
                min={50}
                max={2000}
                step={10}
                unit="m"
                digits={0}
                onChange={setRangeM}
              />
              <Param
                label="Dominant frequency"
                value={frequencyHz}
                min={20}
                max={2000}
                step={10}
                unit="Hz"
                digits={0}
                onChange={setFrequencyHz}
              />
              <Param
                label="Vessel speed"
                value={speedKn}
                min={4}
                max={20}
                step={0.5}
                unit="kn"
                digits={1}
                onChange={setSpeedKn}
              />
              <Param
                label="Corridor width"
                value={corridorWidthNm}
                min={1}
                max={12}
                step={0.5}
                unit="nm"
                digits={1}
                onChange={setCorridorWidthNm}
              />
            </section>

            <section className="rail-section">
              <h2 className="rail-label">Enforcement</h2>
              <dl className="kv">
                <dt>Binding limit</dt>
                <dd>{bindingLimit.toFixed(0)} kn</dd>
                <dt>Corridor length</dt>
                <dd>{corridorNm.toFixed(0)} nm</dd>
                <dt>Speed benefit</dt>
                <dd>{localCompliance.speedReductionDb.toFixed(2)} dB</dd>
                <dt>MEPC score</dt>
                <dd>
                  {routingReq.data
                    ? `${routingReq.data.mepc_score.score.toFixed(0)}/100 (${routingReq.data.mepc_score.rating})`
                    : '—'}
                </dd>
              </dl>
              <div className="form-actions">
                <Tag tone={speedCompliant ? 'pressure' : 'alert'}>
                  {speedCompliant ? 'COMPLIANT' : 'EXCEEDANCE'}
                </Tag>
                <span className="panel-meta">
                  {speedCompliant
                    ? 'Within corridor limit'
                    : `+${speedExceedance.toFixed(1)} kn over limit`}
                </span>
              </div>
            </section>
          </>
        ) : (
          <section className="rail-section">
            <h2 className="rail-label">Reef acoustic playback</h2>
            <Param
              label="Habitat radius"
              value={habitatRadiusM}
              min={15}
              max={200}
              step={5}
              unit="m"
              digits={0}
              onChange={setHabitatRadiusM}
            />
            <Param
              label="Speaker count"
              value={speakerCount}
              min={1}
              max={8}
              step={1}
              unit="units"
              digits={0}
              onChange={setSpeakerCount}
            />
            <Param
              label="Target edge SPL"
              value={targetEdgeSpl}
              min={100}
              max={135}
              step={1}
              unit="dB"
              digits={0}
              onChange={setTargetEdgeSpl}
            />
          </section>
        )}

        <div className="rail-foot">
          {isLive
            ? 'Live mariphony-policy :8004 · Rulebook 2026.1 · Ross 60 log10'
            : 'Local Ross 60 log10 + particle-acceleration fallback'}
        </div>
      </aside>

      <section className="stage">
        <ServiceBanner
          service={service}
          online={online}
          note="built-in screening rule set active"
          onRetry={retryAll}
        />

        {view === 'restoration' ? (
          <>
            <div className="readouts">
              <Readout
                label="Readiness"
                value={
                  restorationReq.data
                    ? restorationReq.data.plan.ready_for_deployment
                      ? 'READY'
                      : 'CHECK'
                    : 'OFFLINE'
                }
                tone={restorationReq.data?.plan.ready_for_deployment ? 'pressure' : 'motion'}
                detail="Reef playback protocol"
              />
              <Readout
                label="Required SL"
                value={
                  restorationReq.data
                    ? restorationReq.data.plan.required_source_level_db.toFixed(1)
                    : '—'
                }
                unit="dB re 1 µPa"
                tone="pressure"
                detail={
                  restorationReq.data
                    ? `Headroom ${restorationReq.data.plan.headroom_db.toFixed(1)} dB`
                    : undefined
                }
              />
              <Readout
                label="Near-field boost"
                value={
                  restorationReq.data
                    ? restorationReq.data.plan.near_field.near_field_boost_db.toFixed(2)
                    : '—'
                }
                unit="dB"
                tone={restorationReq.data?.plan.near_field.compliant ? 'neutral' : 'alert'}
                detail={
                  restorationReq.data
                    ? `Min dist ${restorationReq.data.plan.near_field.min_listener_distance_m.toFixed(1)} m`
                    : undefined
                }
              />
              <Readout
                label="BACI recovery"
                value={
                  restorationReq.data?.tracking
                    ? restorationReq.data.tracking.sustained_recovery
                      ? 'SUSTAINED'
                      : 'PARTIAL'
                    : '—'
                }
                tone={restorationReq.data?.tracking?.sustained_recovery ? 'pressure' : 'motion'}
                detail={
                  restorationReq.data?.tracking
                    ? `${restorationReq.data.tracking.positive_period_count}/${restorationReq.data.tracking.total_period_count} periods`
                    : 'Port 8004 required'
                }
              />
            </div>
            <div className="stage-grid stage-grid-split">
              <Panel
                label="Speaker ring & near-field compliance"
                action={<ProvenanceBadge source={restorationReq.data ? 'live' : 'local'} />}
              >
                {restorationReq.data ? (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Speaker</th>
                          <th className="num-cell">X (m)</th>
                          <th className="num-cell">Y (m)</th>
                          <th className="num-cell">Lat</th>
                          <th className="num-cell">Lon</th>
                        </tr>
                      </thead>
                      <tbody>
                        {restorationReq.data.plan.speakers.map((s) => (
                          <tr key={s.speaker_id}>
                            <td className="name">{s.speaker_id}</td>
                            <td className="num-cell">{s.x_m.toFixed(1)}</td>
                            <td className="num-cell">{s.y_m.toFixed(1)}</td>
                            <td className="num-cell">{s.latitude_deg.toFixed(4)}</td>
                            <td className="num-cell">{s.longitude_deg.toFixed(4)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="anno-empty">
                    Start mariphony-policy on port 8004 to compute calibrated speaker ring placements and BACI statistics.
                  </div>
                )}
              </Panel>
              <Panel
                label="BACI monitoring summary"
                action={<ProvenanceBadge source={restorationReq.data ? 'live' : 'local'} />}
              >
                {restorationReq.data?.tracking ? (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Period</th>
                          <th className="num-cell">Effect size</th>
                          <th className="num-cell">p-value</th>
                          <th>Positive</th>
                        </tr>
                      </thead>
                      <tbody>
                        {restorationReq.data.tracking.periods.map((p) => (
                          <tr key={p.period_label}>
                            <td className="name">{p.period_label}</td>
                            <td className="num-cell">+{p.effect_size.toFixed(2)}</td>
                            <td className="num-cell">{p.p_value.toExponential(2)}</td>
                            <td>
                              <Tag tone={p.positive ? 'pressure' : 'neutral'}>
                                {p.positive ? 'YES' : 'NO'}
                              </Tag>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="form-note" style={{ padding: '12px' }}>
                      {restorationReq.data.tracking.summary}
                    </div>
                  </div>
                ) : (
                  <div className="anno-empty">Awaiting live BACI endpoint response.</div>
                )}
              </Panel>
            </div>
          </>
        ) : (
          <>
            <div className="readouts">
              <Readout
                label="Determination"
                value={overallStatus}
                tone={statusTone(overallStatus)}
                detail={`${passCount} pass · ${cautionCount} caution · ${failCount} fail`}
              />
              <Readout
                label="Received SPL"
                value={localCompliance.receivedSplDb.toFixed(1)}
                unit="dB re 1 µPa"
                tone="pressure"
                detail={`${sourceLevelDb} dB @ 1 m · ${rangeM} m`}
              />
              <Readout
                label="Particle accel"
                value={localCompliance.particleAccelDb.toFixed(1)}
                unit="dB re 1 µm/s²"
                tone="motion"
                detail="Plane-wave estimate"
              />
              <Readout
                label="MEPC score"
                value={routingReq.data ? routingReq.data.mepc_score.score.toFixed(0) : '—'}
                unit={routingReq.data ? '/ 100' : undefined}
                tone="pressure"
                detail={
                  routingReq.data
                    ? `${routingReq.data.mepc_score.rating} · dSL ${routingReq.data.mepc_score.source_level_reduction_db.toFixed(1)} dB`
                    : `${TAXA.length} local taxa`
                }
              />
              <Readout
                label="Corridor"
                value={`${corridorNm.toFixed(0)} nm`}
                unit={`× ${corridorWidthNm.toFixed(1)} nm`}
                tone="pressure"
                detail={`Limit ${bindingLimit} kn · ship ${speedKn.toFixed(1)} kn`}
              />
            </div>

            <div className="stage-grid policy-grid">
              <Panel
                className="policy-matrix"
                label="Multi-taxa compliance matrix"
                action={
                  <span className="panel-tools">
                    <ProvenanceBadge
                      source={liveEval ? 'live' : 'local'}
                      detail={
                        liveEval
                          ? `mariphony-policy Rulebook ${liveEval.rulebook_version}`
                          : 'Local fallback screening'
                      }
                    />
                    <span className="panel-meta">SPL + ACCEL + MASKING</span>
                  </span>
                }
                footer={
                  <div className="scene-legend">
                    <span>Limits: dB re 1 µPa · dB re 1 µm/s²</span>
                    <span className="legend-meta">
                      {liveEval ? `Rulebook ${liveEval.rulebook_version}` : 'Local screening'}
                    </span>
                  </div>
                }
              >
                <div className="table-wrap">
                  <table className="data-table data-table-tight">
                    <thead>
                      <tr>
                        <th>Taxon</th>
                        <th className="num-cell">Governing</th>
                        <th className="num-cell">Margin</th>
                        <th>Ceiling</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {liveEval
                        ? liveEval.taxon_results.map((row) => (
                            <tr key={row.group}>
                              <td className="name">{row.label}</td>
                              <td className="num-cell">{row.governing_metric ?? '—'}</td>
                              <td className="num-cell">
                                {row.governing_margin !== null
                                  ? `${row.governing_margin >= 0 ? '+' : ''}${row.governing_margin.toFixed(1)}`
                                  : '—'}
                              </td>
                              <td>
                                {row.behavioural_ceiling_exceeded ? (
                                  <Tag tone="alert">EXCEEDED</Tag>
                                ) : (
                                  <Tag>OK</Tag>
                                )}
                              </td>
                              <td>
                                <Tag tone={statusTone(row.status)}>{row.status}</Tag>
                              </td>
                            </tr>
                          ))
                        : localCompliance.rows.map((row) => (
                            <tr key={row.taxon.id}>
                              <td className="name" title={row.taxon.note}>
                                {row.taxon.label}
                              </td>
                              <td className="num-cell">
                                {row.splMarginDb >= row.accelMarginDb ? 'spl_rms_db' : 'particle_accel_db'}
                              </td>
                              <td className="num-cell">
                                {row.worstMarginDb >= 0 ? '+' : ''}
                                {row.worstMarginDb.toFixed(1)}
                              </td>
                              <td>
                                {row.taxon.id === 'ziphiidae' && row.splDb >= 120 ? (
                                  <Tag tone="alert">EXCEEDED</Tag>
                                ) : (
                                  <Tag>OK</Tag>
                                )}
                              </td>
                              <td>
                                <Tag tone={statusTone(row.status)}>{row.status}</Tag>
                              </td>
                            </tr>
                          ))}
                    </tbody>
                  </table>
                </div>
                {liveEval?.weighted_assessments && liveEval.weighted_assessments.length > 0 && (
                  <div className="table-wrap mt-14">
                    <table className="data-table data-table-compact">
                      <thead>
                        <tr>
                          <th>NMFS 2024 v3.0 / Southall 2019</th>
                          <th>Group</th>
                          <th className="num-cell">SEL_24h</th>
                          <th className="num-cell">Margin</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {liveEval.weighted_assessments
                          .filter((w) => w.standard === 'nmfs_2024_v3')
                          .map((w) => (
                            <tr key={`${w.standard}-${w.hearing_group}`}>
                              <td className="name">NMFS 2024 v3.0</td>
                              <td>{w.hearing_group}</td>
                              <td className="num-cell">{w.weighted_sel_24h_db.toFixed(1)} dB</td>
                              <td className="num-cell">
                                {w.sel_margin_to_injury_db >= 0 ? '+' : ''}
                                {w.sel_margin_to_injury_db.toFixed(1)} dB
                              </td>
                              <td>
                                <Tag tone={statusTone(w.status)}>{w.status}</Tag>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>

              <Panel
                className="policy-map"
                label="Whale-safe slowdown corridor"
                action={
                  <span className="panel-tools">
                    <ProvenanceBadge source={routingReq.data ? 'live' : 'local'} />
                    <span className="panel-meta">
                      LIMIT {bindingLimit} KN · {corridorWidthNm.toFixed(1)} nm
                    </span>
                  </span>
                }
              >
                <OceanMap
                  layers={layers}
                  ariaLabel="Whale-safe shipping slowdown corridor map"
                  legend={mapLegend}
                  formatTooltip={formatTooltip}
                />
              </Panel>

              <Panel
                className="policy-eia"
                label="Automated EIA draft"
                action={
                  <div className="panel-tools">
                    <ProvenanceBadge source={eiaReq.data ? 'live' : 'local'} />
                    <Seg
                      label="EIA preview format"
                      value={format}
                      onChange={setFormat}
                      options={[
                        { value: 'markdown', label: 'MD' },
                        { value: 'html', label: 'HTML' },
                      ]}
                    />
                    <button type="button" className="button button-xs" onClick={download}>
                      Export
                    </button>
                  </div>
                }
                footer={
                  <div className="scene-legend">
                    <span>Expert review required before regulatory filing</span>
                    <span className="legend-meta">{eiaDoc.filenameBase}</span>
                  </div>
                }
              >
                {format === 'markdown' ? (
                  <pre className="eia-preview">{eiaDoc.markdown}</pre>
                ) : (
                  <iframe
                    className="eia-frame"
                    title="EIA HTML preview"
                    sandbox=""
                    srcDoc={eiaDoc.html}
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
