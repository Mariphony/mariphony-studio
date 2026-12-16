import type { Layer, PickingInfo } from '@deck.gl/core'
import { PathLayer, PolygonLayer, ScatterplotLayer } from '@deck.gl/layers'
import type { EChartsOption } from 'echarts'
import { useMemo, useState } from 'react'
import { useDebouncedRequest } from '../../hooks/useDebouncedRequest'
import { runPcod } from '../../lib/analytics'
import {
  axisLine,
  axisName,
  axisTick,
  baseOption,
  INK,
  legendStyle,
  lineWidth,
  splitLine,
} from '../../lib/chart'
import {
  AIS_VESSELS,
  NON_AIS_VESSELS,
  SHIPPING_LANE,
  STRESSORS,
  type LngLat,
  type StressorZone,
  type VesselPoint,
} from '../../lib/geo'
import { SERVICE_BY_ID } from '../../lib/services'
import { Chart } from '../Chart'
import { OceanMap, type MapLegendItem } from '../OceanMap'
import {
  Panel,
  Param,
  ProvenanceBadge,
  Readout,
  Seg,
  ServiceBanner,
} from '../WorkspaceShared'

type VesselMode = 'ais' | 'non_ais' | 'both'
type TwinModule = 'pcod' | 'sources' | 'cascade'
type SourceKind =
  | 'deep_sea_mining'
  | 'floating_offshore_wind'
  | 'aquaculture_deterrent'
  | 'autonomous_marine_drone'
type TaxonKey = 'ziphiidae' | 'baleen_whale' | 'vocal_teleost' | 'benthic_crustacean'

interface NonAisGapApiResponse {
  latitudes_deg: number[]
  longitudes_deg: number[]
  noise_gap_db: number[][]
  max_noise_gap_db: number
  mean_noise_gap_db: number
  estimated_dark_fleet_fraction: number
}

interface SourceFootprintApiResponse {
  source_type: string
  frequency_hz: number
  sound_speed_m_s: number
  absorption_db_per_km: number
  radial_profile: {
    range_m: number
    spl_db: number
    particle_velocity_m_s: number
    particle_accel_db: number
  }[]
  geojson: {
    features: {
      geometry: { coordinates: [number, number][][] }
      properties: { range_m: number; spl_db: number; particle_accel_db: number }
    }[]
  }
}

interface PcodApiResponse {
  taxon: string
  taxon_label: string
  years: number[]
  mean_population: number[]
  p05_population: number[]
  p50_population: number[]
  p95_population: number[]
  mean_energy_reserve: number[]
  quasi_extinction_probability: number
  final_population_change_pct: number
}

interface CascadeApiResponse {
  interaction_mode: string
  additive_risk_index: number
  synergistic_interaction_bonus: number
  cumulative_risk_index: number
  years: number[]
  biomass_trajectories: Record<string, number[]>
  final_biomass_change_pct: Record<string, number>
}

interface SobolIndexDto {
  parameter: string
  label: string
  first_order_si: number
  total_effect_sti: number
  interaction_strength: number
  rank: number
}

interface PcodSensitivityApiResponse {
  taxon: string
  taxon_label: string
  n_base_samples: number
  total_model_evaluations: number
  mean_final_change_pct: number
  std_final_change_pct: number
  indices: SobolIndexDto[]
}

interface OceanTwinProps {
  online: boolean | null
  onProbe: () => void
}

export function OceanTwin({ online, onProbe }: OceanTwinProps) {
  const service = SERVICE_BY_ID.twin
  const [module, setModule] = useState<TwinModule>('pcod')
  const [vesselMode, setVesselMode] = useState<VesselMode>('both')
  const [showEmerging, setShowEmerging] = useState(true)
  const [showStressors, setShowStressors] = useState(true)

  // PCoD state
  const [taxon, setTaxon] = useState<TaxonKey>('ziphiidae')
  const [shippingIntensity, setShippingIntensity] = useState(65)
  const [constructionDays, setConstructionDays] = useState(90)
  const [miningIntensity, setMiningIntensity] = useState(20)
  const [mitigation, setMitigation] = useState(30)

  // Emerging source state
  const [sourceKind, setSourceKind] = useState<SourceKind>('deep_sea_mining')
  const [waterPh, setWaterPh] = useState(8.0)
  const [propagationMode, setPropagationMode] = useState<'analytical' | 'ray_trace'>('analytical')

  // Multi-stressor state
  const [thermalAnomalyC, setThermalAnomalyC] = useState(1.5)
  const [acidDeltaPh, setAcidDeltaPh] = useState(-0.2)
  const [hypoxiaFrac, setHypoxiaFrac] = useState(0.15)
  const [fishingRate, setFishingRate] = useState(0.12)
  const [interactionMode, setInteractionMode] = useState<'synergistic' | 'additive'>('synergistic')

  const effectiveDays = Math.min(
    365,
    Math.round(
      (constructionDays + shippingIntensity * 0.6 + miningIntensity * 0.8) * (1 - mitigation / 140),
    ),
  )
  const maskingSeverity = Math.min(1, (shippingIntensity / 100) * (1 - mitigation / 150))

  // Live API requests (gated when offline === false)
  const gapReq = useDebouncedRequest<NonAisGapApiResponse>(
    service.url,
    online === false ? null : '/v1/vessels/non-ais-gap',
    useMemo(
      () => ({
        ais_tracks: AIS_VESSELS.slice(0, 12).map((v, i) => ({
          vessel_id: `AIS-${i + 1}`,
          lat_deg: v.position[1],
          lon_deg: v.position[0],
          source_level_db: 158 + v.weight * 8,
        })),
        acoustic_detections: NON_AIS_VESSELS.slice(0, 8).map((v, i) => ({
          node_id: `HYD-${i + 1}`,
          lat_deg: v.position[1],
          lon_deg: v.position[0],
          received_psd_db: 108 + v.weight * 12,
          detection_radius_m: 12000,
        })),
        grid_bounds: {
          min_lat: 42.8,
          max_lat: 45.2,
          min_lon: -65.2,
          max_lon: -61.0,
          nx: 14,
          ny: 12,
        },
      }),
      [],
    ),
  )

  const pcodReq = useDebouncedRequest<PcodApiResponse>(
    service.url,
    online === false ? null : '/v1/ecology/pcod',
    useMemo(
      () => ({
        taxon,
        disturbance_days_per_year: effectiveDays,
        communication_masking_severity: maskingSeverity,
        years: 20,
        n_simulations: 200,
      }),
      [effectiveDays, maskingSeverity, taxon],
    ),
  )

  const sensitivityReq = useDebouncedRequest<PcodSensitivityApiResponse>(
    service.url,
    online === false ? null : '/v1/ecology/pcod-sensitivity',
    useMemo(
      () => ({
        taxon,
        years: 20,
        n_base_samples: 64,
        seed: 42,
      }),
      [taxon],
    ),
  )

  const sourcePayload = useMemo(() => {
    const srcMap: Record<SourceKind, Record<string, unknown>> = {
      deep_sea_mining: { source_type: 'deep_sea_mining', collector_sl_db: 188 + miningIntensity * 0.1 },
      floating_offshore_wind: { source_type: 'floating_offshore_wind', snap_probability: 0.25 },
      aquaculture_deterrent: { source_type: 'aquaculture_deterrent', num_pens: 6 },
      autonomous_marine_drone: { source_type: 'autonomous_marine_drone', sonar_duty_cycle: 0.15 },
    }
    return {
      source: srcMap[sourceKind],
      environment: {
        temperature_c: 6.0,
        salinity_psu: 34.8,
        depth_m: sourceKind === 'deep_sea_mining' ? 3800 : 80,
        ph: waterPh,
      },
      origin_lat_deg: 43.9,
      origin_lon_deg: -62.9,
      ranges_m: [100, 500, 1000, 2500, 5000, 10000, 25000],
      propagation_mode: propagationMode,
      sound_speed_profile: sourceKind === 'deep_sea_mining' ? 'munk' : 'thermocline',
    }
  }, [miningIntensity, propagationMode, sourceKind, waterPh])

  const sourceReq = useDebouncedRequest<SourceFootprintApiResponse>(
    service.url,
    online === false ? null : '/v1/sources/footprint',
    sourcePayload,
  )

  const cascadeReq = useDebouncedRequest<CascadeApiResponse>(
    service.url,
    online === false ? null : '/v1/ecology/multi-stressor-cascade',
    useMemo(
      () => ({
        acoustic_pressure_stress: Math.min(1, (shippingIntensity + miningIntensity) / 160),
        particle_motion_masking: Math.min(1, constructionDays / 180),
        thermal_anomaly_c: thermalAnomalyC,
        acidification_delta_ph: acidDeltaPh,
        hypoxia_do_decline_frac: hypoxiaFrac,
        fishing_mortality_rate: fishingRate,
        interaction_mode: interactionMode,
        years: 20,
      }),
      [
        acidDeltaPh,
        constructionDays,
        fishingRate,
        hypoxiaFrac,
        interactionMode,
        miningIntensity,
        shippingIntensity,
        thermalAnomalyC,
      ],
    ),
  )

  const localPcod = useMemo(
    () =>
      runPcod({
        shippingIntensity,
        constructionDays,
        miningIntensity,
        mitigation,
      }),
    [constructionDays, miningIntensity, mitigation, shippingIntensity],
  )

  const pcodLive = pcodReq.data
  const gapLive = gapReq.data

  const layers = useMemo(() => {
    const list: Layer[] = []
    if (vesselMode === 'ais' || vesselMode === 'both') {
      list.push(
        new ScatterplotLayer<VesselPoint>({
          id: 'ais-vessel-density',
          data: AIS_VESSELS,
          getPosition: (point) => point.position,
          getRadius: (point) => 2200 + point.weight * 2800,
          radiusUnits: 'meters',
          getFillColor: (point) => [56, 189, 248, Math.round(90 + point.weight * 120)],
          pickable: true,
        }),
      )
    }
    if (vesselMode === 'non_ais' || vesselMode === 'both') {
      list.push(
        new ScatterplotLayer<VesselPoint>({
          id: 'non-ais-vessel-density',
          data: NON_AIS_VESSELS,
          getPosition: (point) => point.position,
          getRadius: (point) => 2200 + point.weight * 2800,
          radiusUnits: 'meters',
          getFillColor: (point) => [245, 158, 11, Math.round(90 + point.weight * 120)],
          pickable: true,
        }),
      )
    }
    if (gapLive && (vesselMode === 'non_ais' || vesselMode === 'both')) {
      const gapPts: { position: LngLat; gapDb: number }[] = []
      gapLive.latitudes_deg.forEach((lat, iy) => {
        gapLive.longitudes_deg.forEach((lon, ix) => {
          const val = gapLive.noise_gap_db[iy]?.[ix] ?? 0
          if (val > 0.5) gapPts.push({ position: [lon, lat], gapDb: val })
        })
      })
      list.push(
        new ScatterplotLayer<{ position: LngLat; gapDb: number }>({
          id: 'live-noise-gap',
          data: gapPts,
          getPosition: (d) => d.position,
          getRadius: (d) => Math.min(6000, 1200 + d.gapDb * 250),
          radiusUnits: 'meters',
          getFillColor: [245, 158, 11, 95],
          pickable: true,
        }),
      )
    }
    if (showEmerging) {
      if (sourceReq.data) {
        list.push(
          new PolygonLayer<{
            ring: [number, number][]
            range_m: number
            spl_db: number
          }>({
            id: 'live-source-rings',
            data: sourceReq.data.geojson.features.map((f) => ({
              ring: f.geometry.coordinates[0] ?? [],
              range_m: f.properties.range_m,
              spl_db: f.properties.spl_db,
            })),
            getPolygon: (d) => d.ring,
            getFillColor: [244, 63, 94, 18],
            getLineColor: [244, 63, 94, 155],
            getLineWidth: 1,
            lineWidthUnits: 'pixels',
            stroked: true,
            filled: true,
            pickable: true,
          }),
        )
      } else {
        list.push(
          new PolygonLayer<StressorZone>({
            id: 'emerging-footprints',
            data: STRESSORS.filter((zone) => zone.kind === 'mining' || zone.kind === 'wind'),
            getPolygon: (zone) => zone.ring,
            getFillColor: (zone) =>
              zone.kind === 'mining' ? [244, 63, 94, 40] : [245, 158, 11, 40],
            getLineColor: (zone) =>
              zone.kind === 'mining' ? [244, 63, 94, 170] : [245, 158, 11, 170],
            getLineWidth: 1,
            lineWidthUnits: 'pixels',
            stroked: true,
            filled: true,
            pickable: true,
          }),
        )
      }
    }
    if (showStressors) {
      list.push(
        new PathLayer<{ path: LngLat[] }>({
          id: 'shipping-lane',
          data: [{ path: SHIPPING_LANE }],
          getPath: (item) => item.path,
          getColor: [161, 161, 170, 180],
          getWidth: 2,
          widthUnits: 'pixels',
        }),
        new PolygonLayer<StressorZone>({
          id: 'stressor-zone',
          data: STRESSORS.filter((zone) => zone.kind === 'seismic' || zone.kind === 'fishing'),
          getPolygon: (zone) => zone.ring,
          getFillColor: (zone) =>
            zone.kind === 'seismic' ? [161, 161, 170, 34] : [161, 161, 170, 20],
          getLineColor: [161, 161, 170, 140],
          getLineWidth: 1,
          lineWidthUnits: 'pixels',
          stroked: true,
          filled: true,
          pickable: true,
        }),
      )
    }
    return list
  }, [gapLive, showEmerging, showStressors, sourceReq.data, vesselMode])

  const chartOption = useMemo<EChartsOption>(() => {
    if (module === 'sources' && sourceReq.data) {
      const pts = sourceReq.data.radial_profile
      return {
        ...baseOption('axis'),
        grid: { top: 48, left: 54, right: 56, bottom: 44 },
        legend: { ...legendStyle, top: 8, data: ['SPL (dB re 1 µPa)', 'Accel (dB re 1 µm/s²)'] },
        xAxis: {
          type: 'log',
          name: 'RANGE — m',
          nameLocation: 'middle',
          nameGap: 26,
          nameTextStyle: axisName,
          axisLabel: axisTick,
          axisLine,
          axisTick: { show: false },
          splitLine,
        },
        yAxis: [
          {
            type: 'value',
            name: 'dB µPa',
            nameTextStyle: axisName,
            scale: true,
            axisLabel: axisTick,
            axisLine,
            axisTick: { show: false },
            splitLine,
          },
          {
            type: 'value',
            name: 'dB µm/s²',
            nameTextStyle: axisName,
            position: 'right',
            scale: true,
            axisLabel: axisTick,
            axisLine,
            axisTick: { show: false },
            splitLine: { show: false },
          },
        ],
        series: [
          {
            name: 'SPL (dB re 1 µPa)',
            type: 'line',
            showSymbol: false,
            lineStyle: { width: lineWidth, color: INK.pressure },
            itemStyle: { color: INK.pressure },
            data: pts.map((p) => [p.range_m, p.spl_db]),
          },
          {
            name: 'Accel (dB re 1 µm/s²)',
            type: 'line',
            yAxisIndex: 1,
            showSymbol: false,
            lineStyle: { width: lineWidth, color: INK.motion },
            itemStyle: { color: INK.motion },
            data: pts.map((p) => [p.range_m, p.particle_accel_db]),
          },
        ],
      }
    }

    if (module === 'cascade' && cascadeReq.data) {
      const cas = cascadeReq.data
      const seriesMeta: { key: string; label: string; color: string }[] = [
        { key: 'plankton_larvae', label: 'Plankton', color: '#38bdf8' },
        { key: 'forage_fish', label: 'Forage fish', color: '#10b981' },
        { key: 'benthic_invertebrates', label: 'Benthic inv.', color: '#f59e0b' },
        { key: 'apex_marine_mammals', label: 'Apex mammals', color: '#f43f5e' },
      ]
      return {
        ...baseOption('axis'),
        grid: { top: 48, left: 48, right: 20, bottom: 44 },
        legend: { ...legendStyle, top: 8, data: seriesMeta.map((s) => s.label) },
        xAxis: {
          type: 'value',
          min: 0,
          max: cas.years[cas.years.length - 1] ?? 20,
          name: 'YEAR',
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
          min: 0,
          name: 'BIOMASS (REL)',
          nameTextStyle: axisName,
          axisLabel: axisTick,
          axisLine,
          axisTick: { show: false },
          splitLine,
        },
        series: seriesMeta.map((s) => ({
          name: s.label,
          type: 'line',
          showSymbol: false,
          lineStyle: { width: lineWidth, color: s.color },
          itemStyle: { color: s.color },
          data: cas.years.map((yr, idx) => [yr, cas.biomass_trajectories[s.key]?.[idx] ?? 1]),
        })),
      }
    }

    if (pcodLive) {
      return {
        ...baseOption('axis'),
        grid: { top: 52, left: 54, right: 22, bottom: 44 },
        legend: { ...legendStyle, top: 10, data: ['Mean', 'p50', 'p05–p95'] },
        xAxis: {
          type: 'value',
          min: 0,
          max: pcodLive.years[pcodLive.years.length - 1] ?? 20,
          interval: 5,
          name: 'HORIZON — yr',
          nameLocation: 'middle',
          nameGap: 28,
          nameTextStyle: axisName,
          axisLabel: axisTick,
          axisLine,
          axisTick: { show: false },
          splitLine,
        },
        yAxis: {
          type: 'value',
          name: 'ANIMALS',
          nameTextStyle: axisName,
          scale: true,
          axisLabel: axisTick,
          axisLine,
          axisTick: { show: false },
          splitLine,
        },
        series: [
          {
            name: 'p05–p95',
            type: 'line',
            showSymbol: false,
            lineStyle: { width: 1, type: 'dotted', color: INK.muted },
            data: pcodLive.years.map((yr, i) => [yr, pcodLive.p05_population[i]]),
          },
          {
            name: 'p95',
            type: 'line',
            showSymbol: false,
            lineStyle: { width: 1, type: 'dotted', color: INK.muted },
            data: pcodLive.years.map((yr, i) => [yr, pcodLive.p95_population[i]]),
          },
          {
            name: 'p50',
            type: 'line',
            showSymbol: false,
            lineStyle: { width: 1.5, type: 'dashed', color: INK.secondary },
            data: pcodLive.years.map((yr, i) => [yr, pcodLive.p50_population[i]]),
          },
          {
            name: 'Mean',
            type: 'line',
            showSymbol: false,
            lineStyle: {
              width: lineWidth,
              color: pcodLive.final_population_change_pct < -15 ? INK.alert : INK.pressure,
            },
            itemStyle: {
              color: pcodLive.final_population_change_pct < -15 ? INK.alert : INK.pressure,
            },
            data: pcodLive.years.map((yr, i) => [yr, pcodLive.mean_population[i]]),
          },
        ],
      }
    }

    const critical = localPcod.risk === 'CRITICAL'
    return {
      ...baseOption('axis'),
      grid: { top: 52, left: 54, right: 22, bottom: 44 },
      legend: { ...legendStyle, top: 10, data: ['Baseline', 'Scenario'] },
      xAxis: {
        type: 'value',
        min: 2026,
        max: 2046,
        interval: 5,
        name: 'YEAR',
        nameLocation: 'middle',
        nameGap: 28,
        nameTextStyle: axisName,
        axisLabel: { ...axisTick, formatter: (value: number) => String(value) },
        axisLine,
        axisTick: { show: false },
        splitLine,
      },
      yAxis: {
        type: 'value',
        name: 'ANIMALS',
        nameTextStyle: axisName,
        scale: true,
        axisLabel: axisTick,
        axisLine,
        axisTick: { show: false },
        splitLine,
      },
      series: [
        {
          name: 'Baseline',
          type: 'line',
          showSymbol: false,
          lineStyle: { width: lineWidth, color: INK.secondary, type: 'dashed' },
          itemStyle: { color: INK.secondary },
          emphasis: { disabled: true },
          data: localPcod.years.map((year, index) => [year, Number(localPcod.baseline[index].toFixed(1))]),
        },
        {
          name: 'Scenario',
          type: 'line',
          showSymbol: false,
          lineStyle: { width: lineWidth, color: critical ? INK.alert : INK.pressure },
          itemStyle: { color: critical ? INK.alert : INK.pressure },
          emphasis: { disabled: true },
          data: localPcod.years.map((year, index) => [year, Number(localPcod.scenario[index].toFixed(1))]),
        },
      ],
    }
  }, [cascadeReq.data, localPcod, module, pcodLive, sourceReq.data])

  const mapLegend: MapLegendItem[] = [
    { label: 'AIS vessel density', color: '#38bdf8' },
    { label: 'Non-AIS dark fleet', color: '#f59e0b' },
    { label: 'Emerging noise / mining', color: '#f43f5e' },
    { label: 'Shipping lane & seismic', color: '#a1a1aa' },
  ]

  const formatTooltip = (info: PickingInfo): string | null => {
    const obj = info.object as Record<string, unknown> | undefined
    if (!obj) return null
    if (typeof obj.spl_db === 'number') {
      return `Range ${Number(obj.range_m).toFixed(0)} m · ${obj.spl_db.toFixed(1)} dB re 1 µPa`
    }
    if (typeof obj.gapDb === 'number') {
      return `Unmapped dark-fleet gap: +${obj.gapDb.toFixed(1)} dB`
    }
    if (typeof obj.label === 'string') return obj.label
    if (typeof obj.weight === 'number') return `Vessel density weight: ${obj.weight.toFixed(2)}`
    return null
  }

  const isLive = Boolean(pcodLive || gapLive || sourceReq.data || cascadeReq.data)
  const retryAll = () => {
    onProbe()
    gapReq.retry()
    pcodReq.retry()
    sourceReq.retry()
    cascadeReq.retry()
  }

  const pcodChange = pcodLive ? pcodLive.final_population_change_pct : localPcod.changeVsStartPct
  const qeProb = pcodLive ? pcodLive.quasi_extinction_probability * 100 : null

  return (
    <div className="workspace">
      <aside className="rail">
        <section className="rail-section rail-section-tight">
          <h2 className="rail-label">Twin simulation</h2>
          <Seg
            full
            label="Twin simulation module"
            value={module}
            onChange={setModule}
            options={[
              { value: 'pcod', label: 'PCoD' },
              { value: 'sources', label: 'Sources' },
              { value: 'cascade', label: 'Cascade' },
            ]}
          />
        </section>

        <section className="rail-section">
          <h2 className="rail-label">Vessel heatmap</h2>
          <Seg
            full
            label="Vessel heatmap layer"
            value={vesselMode}
            onChange={setVesselMode}
            options={[
              { value: 'ais', label: 'AIS' },
              { value: 'non_ais', label: 'Non-AIS' },
              { value: 'both', label: 'Both' },
            ]}
          />
          <dl className="kv kv-gap">
            <dt>Dark-fleet fraction</dt>
            <dd>
              {gapLive ? `${(gapLive.estimated_dark_fleet_fraction * 100).toFixed(1)}%` : 'Local grid'}
            </dd>
            <dt>Max noise gap</dt>
            <dd>{gapLive ? `+${gapLive.max_noise_gap_db.toFixed(1)} dB` : '—'}</dd>
          </dl>
        </section>

        <section className="rail-section">
          <h2 className="rail-label">Layers</h2>
          <label className="check">
            Emerging noise footprints
            <span className="check-meta">{sourceReq.data ? 'Live' : '2'}</span>
            <input
              type="checkbox"
              checked={showEmerging}
              onChange={(event) => setShowEmerging(event.target.checked)}
            />
          </label>
          <label className="check">
            Multi-stressor pressure layers
            <span className="check-meta">3</span>
            <input
              type="checkbox"
              checked={showStressors}
              onChange={(event) => setShowStressors(event.target.checked)}
            />
          </label>
        </section>

        {module === 'sources' && (
          <section className="rail-section">
            <h2 className="rail-label">Emerging source</h2>
            <select
              className="select"
              aria-label="Emerging ocean source"
              value={sourceKind}
              onChange={(event) => setSourceKind(event.target.value as SourceKind)}
            >
              <option value="deep_sea_mining">Deep-sea nodule mining</option>
              <option value="floating_offshore_wind">Floating offshore wind</option>
              <option value="aquaculture_deterrent">Aquaculture ADD array</option>
              <option value="autonomous_marine_drone">Autonomous marine drone</option>
            </select>
            <div className="mt-14">
              <Seg
                full
                label="Propagation solver"
                value={propagationMode}
                onChange={setPropagationMode}
                options={[
                  { value: 'analytical', label: 'Analytical' },
                  { value: 'ray_trace', label: '2D Ray Trace' },
                ]}
              />
            </div>
            <div className="mt-14">
              <Param
                label="Seawater pH"
                value={waterPh}
                min={7.4}
                max={8.2}
                step={0.05}
                unit="pH"
                onChange={setWaterPh}
              />
            </div>
          </section>
        )}

        {module === 'cascade' && (
          <section className="rail-section">
            <h2 className="rail-label">Cumulative stressors</h2>
            <Seg
              full
              label="Stressor interaction mode"
              value={interactionMode}
              onChange={setInteractionMode}
              options={[
                { value: 'synergistic', label: 'Synergistic' },
                { value: 'additive', label: 'Additive' },
              ]}
            />
            <div className="mt-14">
              <Param
                label="Warming anomaly"
                value={thermalAnomalyC}
                min={0}
                max={4}
                step={0.2}
                unit="°C"
                digits={1}
                onChange={setThermalAnomalyC}
              />
              <Param
                label="Acidification ΔpH"
                value={acidDeltaPh}
                min={-0.6}
                max={0}
                step={0.05}
                unit="pH"
                onChange={setAcidDeltaPh}
              />
              <Param
                label="Hypoxia DO decline"
                value={hypoxiaFrac}
                min={0}
                max={0.8}
                step={0.05}
                unit=""
                onChange={setHypoxiaFrac}
              />
              <Param
                label="Fishing mortality"
                value={fishingRate}
                min={0}
                max={0.5}
                step={0.02}
                unit="/yr"
                onChange={setFishingRate}
              />
            </div>
          </section>
        )}

        <section className="rail-section">
          <h2 className="rail-label">PCoD scenario</h2>
          <select
            className="select"
            aria-label="Taxon life-history preset"
            value={taxon}
            onChange={(event) => setTaxon(event.target.value as TaxonKey)}
          >
            <option value="ziphiidae">Ziphiidae (beaked whales)</option>
            <option value="baleen_whale">Coastal baleen whales</option>
            <option value="vocal_teleost">Vocal teleost fishes</option>
            <option value="benthic_crustacean">Benthic crustaceans</option>
          </select>
          <div className="mt-14">
            <Param
              label="Shipping intensity"
              value={shippingIntensity}
              min={0}
              max={100}
              step={1}
              unit="%"
              digits={0}
              onChange={setShippingIntensity}
            />
            <Param
              label="Construction days"
              value={constructionDays}
              min={0}
              max={180}
              step={5}
              unit="d/yr"
              digits={0}
              onChange={setConstructionDays}
            />
            <Param
              label="Mining intensity"
              value={miningIntensity}
              min={0}
              max={100}
              step={1}
              unit="%"
              digits={0}
              onChange={setMiningIntensity}
            />
            <Param
              label="Mitigation"
              value={mitigation}
              min={0}
              max={100}
              step={5}
              unit="%"
              digits={0}
              onChange={setMitigation}
            />
          </div>
        </section>

        <div className="rail-foot">
          {isLive ? 'Live mariphony-twin :8003 + mariphony-physics' : 'Scotian Shelf local PCoD fallback'}
        </div>
      </aside>

      <section className="stage">
        <ServiceBanner
          service={service}
          online={online}
          note="local twin fallback active"
          onRetry={retryAll}
        />
        <div className="readouts">
          <Readout
            label="20-year population"
            value={`${pcodChange >= 0 ? '+' : ''}${pcodChange.toFixed(1)}`}
            unit="%"
            tone={pcodChange < -15 ? 'alert' : 'pressure'}
            detail={pcodLive ? `${pcodLive.taxon_label}` : 'Local PCoD'}
          />
          <Readout
            label="Quasi-extinction"
            value={qeProb !== null ? qeProb.toFixed(1) : localPcod.risk}
            unit={qeProb !== null ? '%' : undefined}
            tone={
              qeProb !== null
                ? qeProb > 10
                  ? 'alert'
                  : 'motion'
                : localPcod.risk === 'CRITICAL'
                  ? 'alert'
                  : 'motion'
            }
            detail={qeProb !== null ? '20-year Monte Carlo' : `Exposure ${(localPcod.exposureIndex * 100).toFixed(0)}%`}
          />
          <Readout
            label="Non-AIS noise gap"
            value={gapLive ? `+${gapLive.max_noise_gap_db.toFixed(1)}` : '—'}
            unit="dB"
            tone="motion"
            detail={
              gapLive
                ? `Mean +${gapLive.mean_noise_gap_db.toFixed(1)} dB · ${(gapLive.estimated_dark_fleet_fraction * 100).toFixed(0)}% dark`
                : 'Port 8003 offline'
            }
          />
          <Readout
            label="Cumulative risk"
            value={cascadeReq.data ? cascadeReq.data.cumulative_risk_index.toFixed(3) : '—'}
            tone={
              cascadeReq.data && cascadeReq.data.cumulative_risk_index > 0.65 ? 'alert' : 'pressure'
            }
            detail={
              cascadeReq.data
                ? `${cascadeReq.data.interaction_mode} (+${cascadeReq.data.synergistic_interaction_bonus.toFixed(3)} syn)`
                : 'Multi-stressor index'
            }
          />
        </div>

        <div className="stage-grid stage-grid-split">
          <Panel
            label="Scotian Shelf · dark fleet & stressor layers"
            action={
              <span className="panel-tools">
                <ProvenanceBadge
                  source={isLive ? 'live' : 'local'}
                  detail={isLive ? 'mariphony-twin :8003' : 'Local fallback layers'}
                />
                <span className="panel-meta">44.0°N · 63.0°W</span>
              </span>
            }
          >
            <OceanMap
              layers={layers}
              ariaLabel="Scotian Shelf ocean acoustic digital twin map"
              legend={mapLegend}
              formatTooltip={formatTooltip}
            />
          </Panel>

          <Panel
            label={
              module === 'sources'
                ? 'Emerging source radial footprint'
                : module === 'cascade'
                  ? '4-tier food-web cascade'
                  : '20-year PCoD population trajectory'
            }
            action={
              <span className="panel-tools">
                <ProvenanceBadge
                  source={
                    module === 'sources'
                      ? sourceReq.data
                        ? 'live'
                        : 'local'
                      : module === 'cascade'
                        ? cascadeReq.data
                          ? 'live'
                          : 'local'
                        : pcodLive
                          ? 'live'
                          : 'local'
                  }
                />
                <span className="panel-meta">
                  {module === 'sources' && sourceReq.data
                    ? `${propagationMode === 'ray_trace' ? '2D Beam · ' : ''}α = ${sourceReq.data.absorption_db_per_km.toFixed(4)} dB/km`
                    : `${effectiveDays} d/yr`}
                </span>
              </span>
            }
          >
            <Chart option={chartOption} />
          </Panel>
        </div>

        {module === 'pcod' && sensitivityReq.data && (
          <Panel
            label="PCoD Global Sensitivity (Sobol S_i / S_Ti · Saltelli 2010)"
            action={
              <span className="panel-tools">
                <ProvenanceBadge source="live" detail="POST :8003/v1/ecology/pcod-sensitivity" />
                <span className="panel-meta">
                  {sensitivityReq.data.total_model_evaluations} QMC evals
                </span>
              </span>
            }
          >
            <div className="table-wrap">
              <table className="data-table data-table-compact">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Parameter</th>
                    <th className="num-cell">First-order S_i</th>
                    <th className="num-cell">Total-effect S_Ti</th>
                    <th className="num-cell">Interaction</th>
                  </tr>
                </thead>
                <tbody>
                  {sensitivityReq.data.indices.map((row) => (
                    <tr key={row.parameter}>
                      <td className="num-cell">#{row.rank}</td>
                      <td className="name">{row.label}</td>
                      <td className="num-cell">{row.first_order_si.toFixed(3)}</td>
                      <td className="num-cell">{row.total_effect_sti.toFixed(3)}</td>
                      <td className="num-cell">{row.interaction_strength.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </section>
    </div>
  )
}
