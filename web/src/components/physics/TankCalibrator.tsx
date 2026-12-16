import type { EChartsOption } from 'echarts'
import { useMemo, useState } from 'react'
import { useDebouncedRequest } from '../../hooks/useDebouncedRequest'
import { axisLine, axisName, axisTick, baseOption, INK, MONO, splitLine } from '../../lib/chart'
import { SERVICE_BY_ID } from '../../lib/services'
import type { BoundaryCondition, TankModesRequest, TankModesResponse } from '../../types'
import { Chart } from '../Chart'
import { TankScene } from '../TankScene'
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

interface TankCalibratorProps {
  view: 'tank'
  onViewChange: (view: 'tank' | 'particle' | 'acidification') => void
  online: boolean | null
  onProbe: () => void
}

export function TankCalibrator({ view, onViewChange, online, onProbe }: TankCalibratorProps) {
  const service = SERVICE_BY_ID.physics
  const [dimensions, setDimensions] = useState({
    length_m: 1.2,
    width_m: 0.8,
    height_m: 0.9,
    water_depth_m: 0.72,
    target_frequency_hz: 1200,
    boundary_condition: 'pressure_release_surface' as BoundaryCondition,
  })
  const [field, setField] = useState<'pressure' | 'motion'>('pressure')

  const payload: TankModesRequest = {
    ...dimensions,
    water_depth_m: Math.min(dimensions.water_depth_m, dimensions.height_m),
    temperature_c: 18,
    salinity_psu: 35,
    density_kg_m3: 1025,
    reverberation_time_s: 0.5,
    max_mode_order: 4,
    grid_resolution: 32,
  }
  const { data, error, loading, retry } = useDebouncedRequest<TankModesResponse>(
    service.url,
    '/v1/tank/modes',
    payload,
  )
  const retryAll = () => {
    onProbe()
    retry()
  }

  const spectrumOption = useMemo<EChartsOption>(() => {
    const nearest = data?.nearest_mode
    const modes = data?.modes ?? []

    return {
      ...baseOption('item'),
      grid: { top: 24, left: 14, right: 26, bottom: 44 },
      xAxis: {
        type: 'value',
        min: 0,
        name: 'FREQUENCY — Hz',
        nameLocation: 'middle',
        nameGap: 26,
        nameTextStyle: axisName,
        axisLabel: axisTick,
        axisLine,
        axisTick: { show: false },
        splitLine,
      },
      yAxis: { type: 'value', min: 0, max: 1.25, show: false },
      series: [
        {
          type: 'scatter',
          data: modes.map((mode) => {
            const isNearest =
              nearest &&
              mode.nx === nearest.nx &&
              mode.ny === nearest.ny &&
              mode.nz === nearest.nz
            return {
              value: [mode.frequency_hz, 0.5 + (mode.nz % 3) * 0.14, mode.nx, mode.ny, mode.nz],
              symbolSize: isNearest ? 10 : 6,
              itemStyle: {
                color: isNearest ? INK.motion : INK.pressure,
                opacity: isNearest ? 1 : 0.85,
                borderColor: isNearest ? '#FAFAFA' : undefined,
                borderWidth: isNearest ? 1.5 : 0,
              },
            }
          }),
          emphasis: {
            itemStyle: { color: '#FAFAFA', opacity: 1 },
            scale: 1.5,
            label: { show: false },
          },
          markLine: {
            symbol: 'none',
            silent: true,
            data: [
              {
                xAxis: data?.schroeder_cutoff_hz ?? 0,
                lineStyle: { color: INK.muted, type: 'dashed', width: 1 },
                label: {
                  formatter: 'SCHROEDER',
                  color: INK.muted,
                  fontSize: 9,
                  fontFamily: MONO,
                  rotate: 0,
                  distance: 6,
                  position: 'insideEndTop',
                },
              },
              {
                xAxis: dimensions.target_frequency_hz,
                lineStyle: { color: INK.secondary, width: 1 },
                label: {
                  formatter: 'EXPERIMENT',
                  color: INK.secondary,
                  fontSize: 9,
                  fontFamily: MONO,
                  rotate: 0,
                  distance: 6,
                  position: 'insideEndTop',
                },
              },
            ],
          },
          tooltip: {
            formatter: (params: unknown) => {
              const item = params as { value?: unknown } | null
              const vals = Array.isArray(item?.value) ? item.value : null
              if (!vals || vals.length < 5) return ''
              const freq = Number(vals[0])
              const nx = Number(vals[2])
              const ny = Number(vals[3])
              const nz = Number(vals[4])
              return `Mode ${nx}·${ny}·${nz}<br/>${freq.toFixed(1)} Hz`
            },
          },
        },
      ],
    }
  }, [data, dimensions.target_frequency_hz])

  const update = (key: keyof typeof dimensions, value: number | BoundaryCondition) => {
    setDimensions((current) => ({ ...current, [key]: value }))
  }

  return (
    <div className="workspace">
      <aside className="rail">
        <PhysicsTabs view={view} onChange={onViewChange} />
        <section className="rail-section">
          <h2 className="rail-label">Geometry</h2>
          <Param
            label="Length"
            value={dimensions.length_m}
            min={0.4}
            max={2.5}
            step={0.05}
            unit="m"
            onChange={(value) => update('length_m', value)}
          />
          <Param
            label="Width"
            value={dimensions.width_m}
            min={0.4}
            max={2}
            step={0.05}
            unit="m"
            onChange={(value) => update('width_m', value)}
          />
          <Param
            label="Wall height"
            value={dimensions.height_m}
            min={0.4}
            max={2}
            step={0.05}
            unit="m"
            onChange={(value) => {
              update('height_m', value)
              if (dimensions.water_depth_m > value) update('water_depth_m', value)
            }}
          />
          <Param
            label="Water depth"
            value={Math.min(dimensions.water_depth_m, dimensions.height_m)}
            min={0.2}
            max={dimensions.height_m}
            step={0.02}
            unit="m"
            onChange={(value) => update('water_depth_m', value)}
          />
        </section>

        <section className="rail-section">
          <h2 className="rail-label">Calibration</h2>
          <Param
            label="Target frequency"
            value={dimensions.target_frequency_hz}
            min={100}
            max={8000}
            step={50}
            unit="Hz"
            digits={0}
            onChange={(value) => update('target_frequency_hz', value)}
          />

          <label className="param-label-block" htmlFor="boundary-condition">
            Surface
          </label>
          <select
            id="boundary-condition"
            className="select"
            value={dimensions.boundary_condition}
            onChange={(event) =>
              update('boundary_condition', event.target.value as BoundaryCondition)
            }
          >
            <option value="pressure_release_surface">Pressure release</option>
            <option value="rigid_all_walls">Rigid enclosure</option>
          </select>
        </section>

        <div className="rail-foot">Kinsler · rectangular cavity · 18 °C / 35 PSU</div>
      </aside>

      <section className="stage">
        <ServiceBanner
          service={service}
          online={online}
          note="physics calculations unavailable"
          onRetry={retryAll}
        />
        <div className="readouts">
          <Readout
            label="Sound speed"
            value={data ? data.sound_speed_m_s.toFixed(1) : '—'}
            unit="m/s"
            tone="pressure"
            detail="Mackenzie 1981"
          />
          <Readout
            label="Schroeder cutoff"
            value={data ? data.schroeder_cutoff_hz.toFixed(0) : '—'}
            unit="Hz"
            tone="motion"
            detail="Modal overlap"
          />
          <Readout
            label="Nearest mode"
            value={data ? data.nearest_mode.frequency_hz.toFixed(0) : '—'}
            unit="Hz"
            detail={
              data
                ? `n = ${data.nearest_mode.nx}·${data.nearest_mode.ny}·${data.nearest_mode.nz}`
                : undefined
            }
          />
          <Readout
            label="Experiment risk"
            value={
              data
                ? data.risk_score.replace('SEVERE_ARTIFACT', 'SEVERE').replace('_', ' ')
                : '—'
            }
            tone={
              data?.risk_score === 'SEVERE_ARTIFACT'
                ? 'alert'
                : data?.risk_score === 'CAUTION'
                  ? 'motion'
                  : 'neutral'
            }
            detail={
              data ? `Detuning ${(data.relative_detuning * 100).toFixed(1)} %` : undefined
            }
          />
        </div>

        <div className="stage-grid stage-grid-split">
          <Panel
            label="Standing wave · mid-depth slice"
            action={
              <div className="seg" aria-label="Displayed field">
                <button
                  type="button"
                  aria-pressed={field === 'pressure'}
                  onClick={() => setField('pressure')}
                >
                  Pressure
                </button>
                <button
                  type="button"
                  aria-pressed={field === 'motion'}
                  onClick={() => setField('motion')}
                >
                  Motion
                </button>
              </div>
            }
            footer={
              data ? (
                <div className="scene-legend">
                  <span>
                    <i
                      className={`swatch swatch-${field === 'pressure' ? 'pressure' : 'motion'}`}
                    />
                    {field === 'pressure' ? 'Normalized pressure' : 'Normalized |u|'}
                  </span>
                  <span className="legend-meta">
                    z = {data.standing_wave_slice.z_m.toFixed(2)} m
                  </span>
                </div>
              ) : undefined
            }
          >
            {loading && <LoadingState label="Solving cavity modes" />}
            {error && <ErrorState message={error} onRetry={retryAll} />}
            {!loading && !error && data && (
              <TankScene
                slice={data.standing_wave_slice}
                field={field}
                length={dimensions.length_m}
                width={dimensions.width_m}
                depth={payload.water_depth_m}
                wallHeight={dimensions.height_m}
              />
            )}
          </Panel>

          <Panel
            label="Resonance spectrum"
            action={
              <span className="panel-tools">
                {data && <ProvenanceBadge source="live" detail="mariphony-physics :8000" />}
                {data && <span className="panel-meta">{data.modes.length} modes</span>}
              </span>
            }
          >
            {loading && <LoadingState label="Calculating spectrum" />}
            {error && <ErrorState message={error} onRetry={retryAll} />}
            {!loading && !error && data && <Chart option={spectrumOption} />}
          </Panel>
        </div>
      </section>
    </div>
  )
}
