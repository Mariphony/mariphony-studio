import type { EChartsOption } from 'echarts'
import { useMemo, useState } from 'react'
import { useDebouncedRequest } from '../../hooks/useDebouncedRequest'
import {
  axisLine,
  axisName,
  axisTick,
  baseOption,
  INK,
  legendStyle,
  lineWidth,
  MONO,
  splitLine,
} from '../../lib/chart'
import { SERVICE_BY_ID } from '../../lib/services'
import type { ParticleFieldRequest, ParticleFieldResponse } from '../../types'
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

interface ParticleMotionProps {
  view: 'particle'
  onViewChange: (view: 'tank' | 'particle' | 'acidification') => void
  online: boolean | null
  onProbe: () => void
}

export function ParticleMotion({ view, onViewChange, online, onProbe }: ParticleMotionProps) {
  const service = SERVICE_BY_ID.physics
  const [frequency, setFrequency] = useState(1000)
  const [range, setRange] = useState(100)

  const payload: ParticleFieldRequest = {
    frequency_hz: frequency,
    source_pressure_pa_at_reference: 1,
    reference_distance_m: 1,
    range_min_m: 0.1,
    range_max_m: range,
    temperature_c: 15,
    salinity_psu: 35,
    depth_m: 100,
    density_kg_m3: 1025,
    point_count: 96,
  }
  const { data, error, loading, retry } = useDebouncedRequest<ParticleFieldResponse>(
    service.url,
    '/v1/particle-motion/field',
    payload,
  )
  const retryAll = () => {
    onProbe()
    retry()
  }
  const nearFieldDistance = data ? data.sound_speed_m_s / (2 * Math.PI * frequency) : 0

  const option = useMemo<EChartsOption>(
    () => ({
      ...baseOption('axis'),
      grid: { top: 58, left: 58, right: 124, bottom: 46 },
      legend: {
        ...legendStyle,
        top: 10,
        data: ['Pressure', 'Velocity', 'Acceleration'],
      },
      xAxis: {
        type: 'log',
        name: 'RANGE — m',
        nameLocation: 'middle',
        nameGap: 28,
        nameTextStyle: axisName,
        axisLabel: axisTick,
        axisLine,
        axisTick: { show: false },
        splitLine,
        minorSplitLine: { lineStyle: { color: 'rgba(255, 255, 255, 0.03)', width: 1 } },
      },
      yAxis: [
        {
          type: 'log',
          name: 'Pa',
          nameTextStyle: axisName,
          axisLabel: {
            ...axisTick,
            showMinLabel: false,
            formatter: (v: number) => v.toExponential(0),
          },
          axisLine,
          axisTick: { show: false },
          splitLine,
          minorSplitLine: { show: false },
        },
        {
          type: 'log',
          name: 'm/s',
          nameTextStyle: axisName,
          position: 'right',
          axisLabel: {
            ...axisTick,
            showMinLabel: false,
            formatter: (v: number) => v.toExponential(0),
          },
          axisLine,
          axisTick: { show: false },
          splitLine: { show: false },
        },
        {
          type: 'log',
          name: 'm/s²',
          nameTextStyle: axisName,
          position: 'right',
          offset: 62,
          axisLabel: {
            ...axisTick,
            showMinLabel: false,
            formatter: (v: number) => v.toExponential(0),
          },
          axisLine,
          axisTick: { show: false },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: 'Pressure',
          type: 'line',
          showSymbol: false,
          lineStyle: { width: lineWidth, color: INK.pressure },
          itemStyle: { color: INK.pressure },
          emphasis: { disabled: true },
          data: (data?.distance_m ?? []).map((distance, index) => [
            distance,
            data?.pressure_pa[index] ?? 0,
          ]),
          markLine: {
            symbol: 'none',
            silent: true,
            data: [
              {
                xAxis: nearFieldDistance,
                lineStyle: { color: INK.muted, type: 'dashed', width: 1 },
                label: {
                  formatter: 'kr = 1',
                  color: INK.muted,
                  fontSize: 9,
                  fontFamily: MONO,
                  rotate: 0,
                  distance: 6,
                  position: 'insideEndTop',
                },
              },
            ],
          },
        },
        {
          name: 'Velocity',
          type: 'line',
          yAxisIndex: 1,
          showSymbol: false,
          lineStyle: { width: lineWidth, color: INK.motion },
          itemStyle: { color: INK.motion },
          emphasis: { disabled: true },
          data: (data?.distance_m ?? []).map((distance, index) => [
            distance,
            data?.particle_velocity_m_s[index] ?? 0,
          ]),
        },
        {
          name: 'Acceleration',
          type: 'line',
          yAxisIndex: 2,
          showSymbol: false,
          lineStyle: { width: 1, type: 'dotted', color: INK.muted },
          itemStyle: { color: INK.muted },
          emphasis: { disabled: true },
          data: (data?.distance_m ?? []).map((distance, index) => [
            distance,
            data?.particle_acceleration_m_s2[index] ?? 0,
          ]),
        },
      ],
    }),
    [data, nearFieldDistance],
  )

  return (
    <div className="workspace">
      <aside className="rail">
        <PhysicsTabs view={view} onChange={onViewChange} />
        <section className="rail-section">
          <h2 className="rail-label">Source</h2>
          <Param
            label="Frequency"
            value={frequency}
            min={200}
            max={10000}
            step={100}
            unit="Hz"
            digits={0}
            onChange={setFrequency}
          />
          <Param
            label="Max range"
            value={range}
            min={10}
            max={1000}
            step={10}
            unit="m"
            digits={0}
            onChange={setRange}
          />
        </section>

        <div className="rail-foot">Lossless homogeneous fluid · 15 °C / 35 PSU / 100 m</div>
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
            label="Near-field boundary"
            value={data ? nearFieldDistance.toFixed(2) : '—'}
            unit="m"
            tone="motion"
            detail="kr = 1"
          />
          <Readout
            label="Sound speed"
            value={data ? data.sound_speed_m_s.toFixed(1) : '—'}
            unit="m/s"
            tone="pressure"
            detail="Mackenzie 1981"
          />
          <Readout
            label="Velocity boost"
            value={
              data?.velocity_boost_ratio[0] !== undefined
                ? data.velocity_boost_ratio[0].toFixed(2)
                : '—'
            }
            unit="×"
            tone="motion"
            detail={
              data ? `√(1 + (kr)⁻²) at ${data.distance_m[0]?.toFixed(2) ?? '—'} m` : undefined
            }
          />
        </div>

        <div className="stage-grid">
          <Panel
            label="Pressure & particle motion"
            action={
              <span className="panel-tools">
                {data && <ProvenanceBadge source="live" detail="mariphony-physics :8000" />}
                <span className="panel-meta">{frequency.toLocaleString()} Hz</span>
              </span>
            }
          >
            {loading && <LoadingState label="Calculating radial field" />}
            {error && <ErrorState message={error} onRetry={retryAll} />}
            {!loading && !error && data && <Chart option={option} />}
          </Panel>
        </div>
      </section>
    </div>
  )
}
