import type { EChartsOption } from 'echarts'
import { useMemo, useState } from 'react'
import { useDebouncedRequest } from '../../hooks/useDebouncedRequest'
import {
  axisLine,
  axisName,
  axisTick,
  baseOption,
  INK,
  lineWidth,
  splitLine,
} from '../../lib/chart'
import { SERVICE_BY_ID } from '../../lib/services'
import type { PhysicsView, RayProfileKind, RayTraceRequest, RayTraceResponse } from '../../types'
import { Chart } from '../Chart'
import {
  ErrorState,
  LoadingState,
  Panel,
  Param,
  ProvenanceBadge,
  Readout,
  Seg,
  ServiceBanner,
} from '../WorkspaceShared'
import { PhysicsTabs } from './PhysicsTabs'

interface RayTraceProps {
  view: PhysicsView
  onViewChange: (view: PhysicsView) => void
  online: boolean | null
  onProbe: () => void
}

export function RayTrace({ view, onViewChange, online, onProbe }: RayTraceProps) {
  const service = SERVICE_BY_ID.physics
  const [profile, setProfile] = useState<RayProfileKind>('munk')
  const [frequencyHz, setFrequencyHz] = useState(250)
  const [sourceDepthM, setSourceDepthM] = useState(1000)
  const [maxRangeKm, setMaxRangeKm] = useState(65)
  const [waterDepthM, setWaterDepthM] = useState(5000)
  const [ph, setPh] = useState(8.1)
  const [tlMode, setTlMode] = useState<'incoherent' | 'coherent'>('incoherent')

  const payload = useMemo<RayTraceRequest>(
    () => ({
      profile,
      frequency_hz: frequencyHz,
      source_depth_m: Math.min(sourceDepthM, waterDepthM - 50),
      max_range_m: maxRangeKm * 1000,
      water_depth_m: waterDepthM,
      n_rays: 31,
      min_angle_deg: -15,
      max_angle_deg: 15,
      range_grid_count: 64,
      depth_grid_count: 32,
      ph,
      ice_draft_m: 0,
    }),
    [frequencyHz, maxRangeKm, ph, profile, sourceDepthM, waterDepthM],
  )

  const { data, loading, error, retry } = useDebouncedRequest<RayTraceResponse>(
    service.url,
    online === false ? null : '/v1/propagation/ray-trace',
    payload,
  )

  const heatmapOption = useMemo<EChartsOption>(() => {
    if (!data) return {}
    const tlGrid = tlMode === 'incoherent' ? data.tl_incoherent_db : data.tl_coherent_db
    const xLabels = data.ranges_m.map((r) => (r / 1000).toFixed(1))
    const yLabels = data.depths_m.map((z) => Math.round(z).toString())
    const cells: [number, number, number][] = []
    for (let zi = 0; zi < tlGrid.length; zi += 1) {
      const row = tlGrid[zi] ?? []
      for (let ri = 0; ri < row.length; ri += 1) {
        cells.push([ri, zi, Number((row[ri] ?? 120).toFixed(1))])
      }
    }
    return {
      ...baseOption(),
      grid: { top: 24, right: 64, bottom: 42, left: 56 },
      tooltip: {
        position: 'top',
        backgroundColor: '#18181B',
        borderColor: '#27272A',
        textStyle: { color: '#FAFAFA', fontFamily: 'JetBrains Mono, monospace', fontSize: 11 },
        formatter: (params: unknown) => {
          const p = params as { value?: [number, number, number] }
          if (!p.value) return ''
          const [ri, zi, tl] = p.value
          return `Range: ${xLabels[ri] ?? ''} km<br/>Depth: ${yLabels[zi] ?? ''} m<br/>TL: ${tl.toFixed(1)} dB`
        },
      },
      xAxis: {
        type: 'category',
        data: xLabels,
        name: 'Range (km)',
        nameLocation: 'middle',
        nameGap: 26,
        nameTextStyle: axisName,
        axisLine,
        axisLabel: { ...axisTick, interval: 7 },
      },
      yAxis: {
        type: 'category',
        data: yLabels,
        inverse: true,
        name: 'Depth (m)',
        nameTextStyle: axisName,
        axisLine,
        axisLabel: { ...axisTick, interval: 5 },
      },
      visualMap: {
        min: 55,
        max: 115,
        calculable: false,
        orient: 'vertical',
        right: 6,
        top: 'middle',
        inRange: {
          color: ['#38BDF8', '#0284C7', '#1E3A5F', '#18181B', '#09090B'],
        },
        textStyle: { color: INK.secondary, fontSize: 10 },
        text: ['115 dB', '55 dB'],
      },
      series: [
        {
          name: 'TL (dB)',
          type: 'heatmap',
          data: cells,
          progressive: 0,
        },
      ],
    }
  }, [data, tlMode])

  const rayOption = useMemo<EChartsOption>(() => {
    if (!data) return {}
    const raySeries = data.rays.slice(0, 15).map((ray, idx) => ({
      name: `${ray.launch_angle_deg.toFixed(1)}°`,
      type: 'line' as const,
      showSymbol: false,
      lineStyle: {
        color: idx % 3 === 0 ? INK.pressure : idx % 3 === 1 ? INK.motion : 'rgba(250,250,250,0.45)',
        width: lineWidth,
      },
      data: ray.ranges_m.map((r, i) => [Number((r / 1000).toFixed(2)), ray.depths_m[i] ?? 0]),
    }))
    return {
      ...baseOption(),
      grid: { top: 20, right: 20, bottom: 40, left: 56 },
      xAxis: {
        type: 'value',
        name: 'Range (km)',
        nameLocation: 'middle',
        nameGap: 26,
        nameTextStyle: axisName,
        min: 0,
        max: maxRangeKm,
        axisLine,
        splitLine,
        axisLabel: axisTick,
      },
      yAxis: {
        type: 'value',
        inverse: true,
        name: 'Depth (m)',
        nameTextStyle: axisName,
        min: 0,
        max: waterDepthM,
        axisLine,
        splitLine,
        axisLabel: axisTick,
      },
      series: raySeries,
    }
  }, [data, maxRangeKm, waterDepthM])

  const minTlDb = useMemo(() => {
    if (!data) return null
    const grid = tlMode === 'incoherent' ? data.tl_incoherent_db : data.tl_coherent_db
    let best = Infinity
    for (const row of grid) {
      for (const v of row) {
        if (v < best) best = v
      }
    }
    return Number.isFinite(best) ? best : null
  }, [data, tlMode])

  return (
    <div className="workspace">
      <aside className="rail" aria-label="2D Gaussian beam ray trace parameters">
        <PhysicsTabs view={view} onChange={onViewChange} />
        <section className="rail-section">
          <h2 className="rail-label">Sound-Speed Profile</h2>
          <Seg
            full
            label="Sound-speed profile"
            value={profile}
            onChange={setProfile}
            options={[
              { value: 'munk', label: 'Munk' },
              { value: 'thermocline', label: 'Thermo' },
              { value: 'isovelocity', label: 'Iso' },
            ]}
          />
          <Seg
            full
            label="Transmission loss mode"
            value={tlMode}
            onChange={setTlMode}
            options={[
              { value: 'incoherent', label: 'Incoherent TL' },
              { value: 'coherent', label: 'Coherent TL' },
            ]}
          />
        </section>
        <section className="rail-section">
          <h2 className="rail-label">Geometry &amp; Seawater</h2>
          <Param
            label="Frequency"
            value={frequencyHz}
            unit="Hz"
            min={50}
            max={2000}
            step={25}
            onChange={setFrequencyHz}
          />
          <Param
            label="Source Depth"
            value={sourceDepthM}
            unit="m"
            min={50}
            max={Math.max(100, waterDepthM - 100)}
            step={50}
            onChange={setSourceDepthM}
          />
          <Param
            label="Max Range"
            value={maxRangeKm}
            unit="km"
            min={10}
            max={120}
            step={5}
            onChange={setMaxRangeKm}
          />
          <Param
            label="Water Depth"
            value={waterDepthM}
            unit="m"
            min={200}
            max={5500}
            step={100}
            onChange={setWaterDepthM}
          />
          <Param
            label="Seawater pH"
            value={ph}
            unit=""
            min={7.4}
            max={8.3}
            step={0.05}
            digits={2}
            onChange={setPh}
          />
        </section>
      </aside>

      <section className="stage">
        <ServiceBanner service={service} online={online} note="2D Gaussian beam solver" onRetry={onProbe} />
        <div className="readouts">
          <Readout
            label="Profile"
            value={profile.toUpperCase()}
            detail="Jensen et al. (2011)"
          />
          <Readout
            label="Traced Rays"
            value={data ? String(data.rays.length) : '—'}
            detail="±15° Gaussian beam fan"
          />
          <Readout
            label="Min TL (dB)"
            value={minTlDb !== null ? `${minTlDb.toFixed(1)}` : '—'}
            unit="dB"
            tone="pressure"
          />
          <Readout
            label="Source Depth"
            value={String(Math.min(sourceDepthM, waterDepthM - 50))}
            unit="m"
            detail={`pH ${ph.toFixed(2)}`}
          />
        </div>

        {error && <ErrorState message={error} onRetry={retry} />}
        {loading && !data && <LoadingState label="Tracing 2D Gaussian beams…" />}

        {data && (
          <div className="stage-grid stage-grid-split">
            <Panel
              label="2D Transmission Loss TL(r, z)"
              action={<ProvenanceBadge source="live" detail="POST :8000/v1/propagation/ray-trace" />}
            >
              <Chart option={heatmapOption} />
            </Panel>
            <Panel
              label="Eigenray & Refracted Channel Trajectories"
              action={<span className="panel-meta">SOFAR convergence &amp; boundary reflections</span>}
            >
              <Chart option={rayOption} />
            </Panel>
          </div>
        )}
      </section>
    </div>
  )
}
