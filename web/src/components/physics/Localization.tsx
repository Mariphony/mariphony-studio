import type { EChartsOption } from 'echarts'
import { useMemo, useState } from 'react'
import { useDebouncedRequest } from '../../hooks/useDebouncedRequest'
import { postJson } from '../../lib/api'
import { axisLine, axisName, axisTick, baseOption, INK, splitLine } from '../../lib/chart'
import { SERVICE_BY_ID } from '../../lib/services'
import type {
  LocalizationCorridorResponse,
  PhysicsView,
  Tdoa3DRequest,
  Tdoa3DResponse,
  VectorDoaRequest,
  VectorDoaResponse,
} from '../../types'
import { Chart } from '../Chart'
import {
  ErrorState,
  LoadingState,
  Panel,
  Param,
  ProvenanceBadge,
  Readout,
  ServiceBanner,
} from '../WorkspaceShared'
import { PhysicsTabs } from './PhysicsTabs'

interface LocalizationProps {
  view: PhysicsView
  onViewChange: (view: PhysicsView) => void
  online: boolean | null
  onProbe: () => void
}

const ARRAY_SENSORS: [number, number, number][] = [
  [0, 0, -15],
  [500, 0, -30],
  [0, 500, -45],
  [500, 500, -120],
  [250, 250, -220],
]

export function Localization({ view, onViewChange, online, onProbe }: LocalizationProps) {
  const physicsService = SERVICE_BY_ID.physics
  const policyService = SERVICE_BY_ID.policy

  const [whaleEastM, setWhaleEastM] = useState(420)
  const [whaleNorthM, setWhaleNorthM] = useState(-260)
  const [whaleDepthM, setWhaleDepthM] = useState(180)
  const [timingSigmaMs, setTimingSigmaMs] = useState(1.0)
  const [corridor, setCorridor] = useState<LocalizationCorridorResponse | null>(null)
  const [corridorError, setCorridorError] = useState<string | null>(null)
  const [corridorLoading, setCorridorLoading] = useState(false)

  const doaPayload = useMemo<VectorDoaRequest>(() => {
    const fs = 8000
    const n = 256
    const norm = Math.hypot(whaleEastM, whaleNorthM, -whaleDepthM) || 1
    const ux = whaleEastM / norm
    const uy = whaleNorthM / norm
    const uz = -whaleDepthM / norm
    const rhoC = 1025 * 1500
    const pressure: number[] = []
    const vx: number[] = []
    const vy: number[] = []
    const vz: number[] = []
    for (let i = 0; i < n; i += 1) {
      const t = i / fs
      const p = Math.sin(2 * Math.PI * 500 * t) + 0.4 * Math.sin(2 * Math.PI * 1100 * t)
      pressure.push(p)
      vx.push((-p / rhoC) * ux)
      vy.push((-p / rhoC) * uy)
      vz.push((-p / rhoC) * uz)
    }
    return {
      pressure,
      velocity_xyz: [vx, vy, vz],
      sample_rate_hz: fs,
      freq_band_hz: [200, 1800],
      pointing_to_source: true,
    }
  }, [whaleEastM, whaleNorthM, whaleDepthM])

  const tdoaPayload = useMemo<Tdoa3DRequest>(() => {
    const c = 1500
    const dists = ARRAY_SENSORS.map(([sx, sy, sz]) =>
      Math.hypot(whaleEastM - sx, whaleNorthM - sy, -whaleDepthM - sz),
    )
    const delays = dists.slice(1).map((d) => (d - dists[0]) / c)
    return {
      sensor_positions_xyz_m: ARRAY_SENSORS,
      delays_s: delays,
      sound_speed_m_s: c,
      timing_sigma_s: timingSigmaMs * 1e-3,
    }
  }, [whaleEastM, whaleNorthM, whaleDepthM, timingSigmaMs])

  const doa = useDebouncedRequest<VectorDoaResponse>(
    physicsService.url,
    '/v1/localization/vector-doa',
    doaPayload,
    150,
  )
  const tdoa = useDebouncedRequest<Tdoa3DResponse>(
    physicsService.url,
    '/v1/localization/tdoa-3d',
    tdoaPayload,
    150,
  )

  const previewPolicyCorridor = async () => {
    if (!tdoa.data) return
    setCorridorLoading(true)
    setCorridorError(null)
    try {
      const res = await postJson<LocalizationCorridorResponse>(
        policyService.url,
        '/v1/maritime/corridor-from-localization',
        {
          anchor_latitude_deg: 44.0,
          anchor_longitude_deg: -63.0,
          localized_enu_xyz_m: tdoa.data.position_xyz_m,
          sigma_xy_m: tdoa.data.sigma_xy_m,
          padding_sigma_multiplier: 2.0,
          cetacean_group: 'baleen_whale',
        },
      )
      setCorridor(res)
    } catch (err) {
      setCorridorError(err instanceof Error ? err.message : 'Policy corridor request failed')
    } finally {
      setCorridorLoading(false)
    }
  }

  const polarOption = useMemo<EChartsOption>(() => {
    const az = doa.data?.azimuth_deg ?? 0
    return {
      ...baseOption(),
      polar: { radius: '74%' },
      angleAxis: {
        type: 'value',
        startAngle: 90,
        clockwise: true,
        min: 0,
        max: 360,
        interval: 45,
        axisLine,
        axisLabel: axisTick,
        splitLine,
      },
      radiusAxis: {
        min: 0,
        max: 1,
        axisLine: { show: false },
        axisLabel: { show: false },
        splitLine,
      },
      series: [
        {
          type: 'line',
          coordinateSystem: 'polar',
          showSymbol: true,
          symbolSize: 8,
          itemStyle: { color: INK.pressure },
          lineStyle: { color: INK.pressure, width: 2 },
          data: [
            [0, az],
            [0.95, az],
          ],
        },
      ],
    }
  }, [doa.data])

  const arrayOption = useMemo<EChartsOption>(() => {
    const pos = tdoa.data?.position_xyz_m ?? [whaleEastM, whaleNorthM, -whaleDepthM]
    const sx = tdoa.data?.sigma_xyz_m[0] ?? 10
    const sy = tdoa.data?.sigma_xyz_m[1] ?? 10
    const ellipse: [number, number][] = []
    for (let i = 0; i <= 48; i += 1) {
      const th = (2 * Math.PI * i) / 48
      ellipse.push([pos[0] + 2 * sx * Math.cos(th), pos[1] + 2 * sy * Math.sin(th)])
    }
    return {
      ...baseOption(),
      grid: { left: 56, right: 20, top: 24, bottom: 40 },
      xAxis: {
        type: 'value',
        name: 'East (m)',
        nameLocation: 'middle',
        nameGap: 24,
        nameTextStyle: axisName,
        axisLine,
        axisLabel: axisTick,
        splitLine,
      },
      yAxis: {
        type: 'value',
        name: 'North (m)',
        nameTextStyle: axisName,
        axisLine,
        axisLabel: axisTick,
        splitLine,
      },
      series: [
        {
          name: 'Hydrophone Array',
          type: 'scatter',
          symbol: 'triangle',
          symbolSize: 10,
          itemStyle: { color: INK.pressure },
          data: ARRAY_SENSORS.map(([x, y]) => [x, y]),
        },
        {
          name: 'Localized Whale (TDOA)',
          type: 'scatter',
          symbolSize: 11,
          itemStyle: { color: INK.motion },
          data: [[pos[0], pos[1]]],
        },
        {
          name: '2σ Uncertainty Ellipse',
          type: 'line',
          showSymbol: false,
          lineStyle: { color: INK.alert, width: 1.5, type: 'dashed' },
          data: ellipse,
        },
      ],
    }
  }, [tdoa.data, whaleEastM, whaleNorthM, whaleDepthM])

  return (
    <div className="workspace-grid">
      <aside className="rail">
        <PhysicsTabs view={view} onChange={onViewChange} />

        <section className="rail-section">
          <h2 className="rail-label">Synthetic Whale Source (ENU)</h2>
          <Param
            label="East (x)"
            value={whaleEastM}
            min={-600}
            max={900}
            step={20}
            unit="m"
            onChange={setWhaleEastM}
          />
          <Param
            label="North (y)"
            value={whaleNorthM}
            min={-600}
            max={900}
            step={20}
            unit="m"
            onChange={setWhaleNorthM}
          />
          <Param
            label="Depth (|z|)"
            value={whaleDepthM}
            min={20}
            max={500}
            step={10}
            unit="m"
            onChange={setWhaleDepthM}
          />
          <Param
            label="TDOA Timing σ"
            value={timingSigmaMs}
            min={0.1}
            max={5.0}
            step={0.1}
            digits={1}
            unit="ms"
            onChange={setTimingSigmaMs}
          />
        </section>

        <section className="rail-section">
          <h2 className="rail-label">Closed-Loop Policy</h2>
          <button
            type="button"
            className="btn-primary"
            style={{ width: '100%' }}
            disabled={!tdoa.data || corridorLoading}
            onClick={previewPolicyCorridor}
          >
            {corridorLoading ? 'Computing Corridor…' : 'Preview Slowdown Corridor (:8004)'}
          </button>
          {corridorError ? (
            <p className="panel-meta" style={{ color: INK.alert, marginTop: 8 }}>
              {corridorError}
            </p>
          ) : null}
          {corridor ? (
            <div style={{ marginTop: 10, display: 'grid', gap: 6 }}>
              <Readout
                label="Whale WGS84"
                value={`${corridor.whale_latitude_deg.toFixed(4)}°, ${corridor.whale_longitude_deg.toFixed(4)}°`}
              />
              <Readout
                label="Padded Radius"
                value={`${(corridor.padded_radius_m / 1000).toFixed(2)} km`}
                detail={`+${corridor.uncertainty_padding_m.toFixed(0)} m (2σ)`}
              />
              <Readout
                label="Speed / Ross ΔSL"
                value={`${corridor.recommended_speed_limit_kn} kn`}
                detail={`-${corridor.source_level_reduction_db.toFixed(1)} dB`}
              />
            </div>
          ) : null}
        </section>
      </aside>

      <section className="stage">
        <ServiceBanner
          service={physicsService}
          online={online}
          note="Vector DOA & 3D TDOA localization"
          onRetry={onProbe}
        />

        <div className="readouts">
          <Readout
            label="Vector DOA Azimuth"
            value={doa.data ? `${doa.data.azimuth_deg.toFixed(1)}°` : '—'}
            detail="Nehorai & Paldi (1994)"
            tone="pressure"
          />
          <Readout
            label="Elevation"
            value={doa.data ? `${doa.data.elevation_deg.toFixed(1)}°` : '—'}
            detail={doa.data ? doa.data.field_regime : '—'}
          />
          <Readout
            label="3D TDOA Fix"
            value={
              tdoa.data
                ? `(${tdoa.data.position_xyz_m[0].toFixed(0)}, ${tdoa.data.position_xyz_m[1].toFixed(0)}, ${tdoa.data.position_xyz_m[2].toFixed(0)}) m`
                : '—'
            }
            detail="Spiesberger & Fristrup (1990)"
          />
          <Readout
            label="GDOP / 2σ_xy"
            value={tdoa.data ? tdoa.data.gdop.toFixed(2) : '—'}
            detail={tdoa.data ? `±${(2 * tdoa.data.sigma_xy_m).toFixed(1)} m` : '—'}
            tone="motion"
          />
        </div>

        {(doa.error || tdoa.error) && (
          <ErrorState
            message={doa.error ?? tdoa.error ?? 'Localization error'}
            onRetry={() => {
              doa.retry()
              tdoa.retry()
            }}
          />
        )}
        {doa.loading && !doa.data && <LoadingState label="Solving DOA & 3D TDOA…" />}

        <div className="stage-grid stage-grid-split">
          <Panel
            label="Vector-Sensor Active-Intensity DOA"
            action={<ProvenanceBadge source="live" detail="POST :8000/v1/localization/vector-doa" />}
          >
            <Chart option={polarOption} />
          </Panel>

          <Panel
            label="5-Hydrophone 3D TDOA Array & 2σ Ellipse"
            action={<ProvenanceBadge source="live" detail="POST :8000/v1/localization/tdoa-3d" />}
          >
            <Chart option={arrayOption} />
          </Panel>
        </div>
      </section>
    </div>
  )
}
