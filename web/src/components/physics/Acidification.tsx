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
  splitLine,
} from '../../lib/chart'
import { SERVICE_BY_ID } from '../../lib/services'
import type { AbsorptionRequest, AbsorptionResponse } from '../../types'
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

interface AcidificationProps {
  view: 'acidification'
  onViewChange: (view: 'tank' | 'particle' | 'acidification') => void
  online: boolean | null
  onProbe: () => void
}

export function Acidification({ view, onViewChange, online, onProbe }: AcidificationProps) {
  const service = SERVICE_BY_ID.physics
  const [targetPh, setTargetPh] = useState(7.7)
  const [temperature, setTemperature] = useState(15)
  const [salinity, setSalinity] = useState(35)
  const [depth, setDepth] = useState(1000)
  const [yScale, setYScale] = useState<'log' | 'value'>('log')

  const payload: AbsorptionRequest = {
    temperature_c: temperature,
    salinity_psu: salinity,
    depth_m: depth,
    baseline_ph: 8.2,
    target_ph: targetPh,
    frequency_min_hz: 200,
    frequency_max_hz: 20_000,
    point_count: 72,
  }
  const { data, error, loading, retry } = useDebouncedRequest<AbsorptionResponse>(
    service.url,
    '/v1/seawater/absorption',
    payload,
  )
  const retryAll = () => {
    onProbe()
    retry()
  }

  const referenceIndex = useMemo(() => {
    if (!data || data.frequency_hz.length === 0) return -1
    let closest = 0
    let smallest = Number.POSITIVE_INFINITY
    data.frequency_hz.forEach((frequency, index) => {
      const delta = Math.abs(frequency - data.range_gain_reference_frequency_hz)
      if (delta < smallest) {
        smallest = delta
        closest = index
      }
    })
    return closest
  }, [data])

  const option = useMemo<EChartsOption>(
    () => ({
      ...baseOption('axis'),
      grid: { top: 58, left: 56, right: 22, bottom: 46 },
      legend: {
        ...legendStyle,
        top: 10,
        data: ['Baseline · pH 8.20', `Target · pH ${targetPh.toFixed(2)}`],
      },
      xAxis: {
        type: 'log',
        name: 'FREQUENCY — Hz',
        nameLocation: 'middle',
        nameGap: 28,
        nameTextStyle: axisName,
        axisLabel: axisTick,
        axisLine,
        axisTick: { show: false },
        splitLine,
        minorSplitLine: { lineStyle: { color: 'rgba(255, 255, 255, 0.03)', width: 1 } },
      },
      yAxis: {
        type: yScale,
        min: yScale === 'log' ? 1e-3 : 0,
        name: 'dB/km',
        nameTextStyle: axisName,
        axisLabel: axisTick,
        axisLine,
        axisTick: { show: false },
        splitLine,
      },
      series: [
        {
          name: 'Baseline · pH 8.20',
          type: 'line',
          showSymbol: false,
          lineStyle: { width: lineWidth, color: INK.pressure },
          itemStyle: { color: INK.pressure },
          emphasis: { disabled: true },
          data: (data?.frequency_hz ?? []).map((frequency, index) => [
            frequency,
            data?.baseline_absorption_db_per_km[index] ?? 0,
          ]),
        },
        {
          name: `Target · pH ${targetPh.toFixed(2)}`,
          type: 'line',
          showSymbol: false,
          lineStyle: { width: lineWidth, color: INK.motion },
          itemStyle: { color: INK.motion },
          emphasis: { disabled: true },
          data: (data?.frequency_hz ?? []).map((frequency, index) => [
            frequency,
            data?.target_absorption_db_per_km[index] ?? 0,
          ]),
        },
      ],
    }),
    [data, targetPh, yScale],
  )

  const referenceDelta =
    data && referenceIndex >= 0 ? data.target_minus_baseline_db_per_km[referenceIndex] : undefined
  const referenceFrequency = data?.range_gain_reference_frequency_hz ?? 0
  const rangeGain = data?.low_frequency_range_increase_percent

  return (
    <div className="workspace">
      <aside className="rail">
        <PhysicsTabs view={view} onChange={onViewChange} />
        <section className="rail-section">
          <h2 className="rail-label">Scenario</h2>
          <Param
            label="Target pH"
            value={targetPh}
            min={7.6}
            max={8.2}
            step={0.05}
            unit="pH"
            onChange={setTargetPh}
          />
          <Param
            label="Temperature"
            value={temperature}
            min={-2}
            max={22}
            step={0.5}
            unit="°C"
            digits={1}
            onChange={setTemperature}
          />
          <Param
            label="Salinity"
            value={salinity}
            min={30}
            max={35}
            step={0.1}
            unit="PSU"
            digits={1}
            onChange={setSalinity}
          />
          <Param
            label="Depth"
            value={depth}
            min={0}
            max={3500}
            step={50}
            unit="m"
            digits={0}
            onChange={setDepth}
          />
        </section>

        <div className="rail-foot">Francois–Garrison 1982 · boric-acid relaxation</div>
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
            label="Low-frequency range gain"
            value={
              rangeGain === undefined
                ? '—'
                : `${rangeGain >= 0 ? '+' : ''}${rangeGain.toFixed(1)}`
            }
            unit="%"
            tone="motion"
            detail="Inverse absorption ratio"
          />
          <Readout
            label="Absorption change"
            value={
              referenceDelta === undefined
                ? '—'
                : `${referenceDelta >= 0 ? '+' : ''}${referenceDelta.toFixed(3)}`
            }
            unit="dB/km"
            tone="motion"
            detail={`at ${referenceFrequency.toFixed(0)} Hz · pH ${targetPh.toFixed(2)}`}
          />
        </div>

        <div className="stage-grid">
          <Panel
            label="Absorption response"
            action={
              <span className="panel-tools">
                {data && <ProvenanceBadge source="live" detail="mariphony-physics :8000" />}
                <Seg
                  label="Y scale"
                  value={yScale}
                  options={[
                    { value: 'log', label: 'Log' },
                    { value: 'value', label: 'Linear' },
                  ]}
                  onChange={setYScale}
                />
                <span className="panel-meta">
                  {temperature.toFixed(1)} °C · {salinity.toFixed(1)} PSU · {depth.toFixed(0)} m
                </span>
              </span>
            }
          >
            {loading && <LoadingState label="Sweeping absorption spectrum" />}
            {error && <ErrorState message={error} onRetry={retryAll} />}
            {!loading && !error && data && <Chart option={option} />}
          </Panel>
        </div>
      </section>
    </div>
  )
}
