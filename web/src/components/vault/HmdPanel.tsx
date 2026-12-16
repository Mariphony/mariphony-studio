import type { EChartsOption } from 'echarts'
import { useEffect, useMemo, useState } from 'react'
import { getJson } from '../../lib/api'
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
import type { HmdSpectrumResponse } from '../../types'
import { Chart } from '../Chart'
import { Panel, ProvenanceBadge, Readout, ServiceBanner, Tag } from '../WorkspaceShared'

interface HmdPanelProps {
  sourceId: string
  online: boolean | null
  onProbe: () => void
}

const PUBLIC_DATASETS = [
  {
    id: 'noaa-soundcoop',
    title: 'NOAA NCEI SoundCoop (GCP)',
    doi: '10.25921/PF0H-SQ72',
    format: 'HMD NetCDF / WAV',
    cmd: 'uv run mariphony-vault fetch noaa-soundcoop "data/soundcoop/README.txt" --live',
  },
  {
    id: 'mbari-pacific-sound',
    title: 'MBARI Pacific Sound (AWS Open)',
    doi: '16 kHz & 256 kHz',
    format: 'WAV / HMD',
    cmd: 'uv run mariphony-vault fetch mbari-pacific-sound "MARS/README.txt" --live',
  },
  {
    id: 'reefset',
    title: 'ReefSet Coral Bioacoustics',
    doi: '10.1098/rstb.2024.0280',
    format: 'WAV + labels',
    cmd: 'uv run mariphony-vault fetch reefset "README.md" --live',
  },
  {
    id: 'watkins',
    title: 'Watkins Marine Mammal DB (WHOI)',
    doi: '10.1121/2.0000358',
    format: 'WAV cuts',
    cmd: 'uv run mariphony-vault fetch watkins "catalog.csv" --live',
  },
  {
    id: 'shipsear',
    title: 'ShipsEar Vessel Noise DB',
    doi: '10.1016/j.apacoust.2016.06.008',
    format: 'WAV + AIS',
    cmd: 'uv run mariphony-vault fetch shipsear "metadata.csv" --live',
  },
] as const

function syntheticReferenceHmd(): { freqs: number[]; median: number[] } {
  const freqs: number[] = []
  for (let f = 10; f <= 435; f += 5) freqs.push(f)
  let f = 440
  while (f <= 8000) {
    freqs.push(Number(f.toFixed(1)))
    f *= 1.035
  }
  const median = freqs.map((hz) => {
    const ambient = 68 - 14 * Math.log10(hz / 100)
    const ship63 = 18 * Math.exp(-0.5 * ((hz - 63) / 9) ** 2)
    const ship125 = 12 * Math.exp(-0.5 * ((hz - 125) / 14) ** 2)
    const whale = 14 * Math.exp(-0.5 * ((hz - 180) / 10) ** 2)
    const reef = 15 * Math.exp(-0.5 * ((hz - 1850) / 280) ** 2)
    return Number((ambient + ship63 + ship125 + whale + reef).toFixed(2))
  })
  return { freqs, median }
}

export function HmdPanel({ sourceId, online, onProbe }: HmdPanelProps) {
  const service = SERVICE_BY_ID.vault
  const [liveHmd, setLiveHmd] = useState<HmdSpectrumResponse | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const isReference = sourceId === 'reference'

  useEffect(() => {
    if (isReference || online === false) {
      setLiveHmd(null)
      return
    }
    const controller = new AbortController()
    void getJson<HmdSpectrumResponse>(
      service.url,
      `/v1/recordings/${encodeURIComponent(sourceId)}/hmd?averaging_window_s=60&f_min_hz=10&f_max_hz=8000`,
      controller.signal,
    )
      .then((res) => setLiveHmd(res))
      .catch(() => {
        if (!controller.signal.aborted) setLiveHmd(null)
      })
    return () => controller.abort()
  }, [isReference, online, service.url, sourceId])

  const seriesData = useMemo(() => {
    if (liveHmd && liveHmd.frequency_hz.length > 0 && liveHmd.psd_db.length > 0) {
      const nBands = liveHmd.frequency_hz.length
      const median = new Array<number>(nBands)
      for (let i = 0; i < nBands; i += 1) {
        const col = liveHmd.psd_db.map((row) => row[i] ?? 0).sort((a, b) => a - b)
        median[i] = col[Math.floor(col.length / 2)] ?? 0
      }
      return { freqs: liveHmd.frequency_hz, median, crossover: liveHmd.crossover_hz }
    }
    const ref = syntheticReferenceHmd()
    return { freqs: ref.freqs, median: ref.median, crossover: 435 }
  }, [liveHmd])

  const chartOption = useMemo<EChartsOption>(
    () => ({
      ...baseOption(),
      grid: { top: 24, right: 24, bottom: 42, left: 58 },
      xAxis: {
        type: 'log',
        min: 10,
        max: 8000,
        name: 'Frequency (Hz · 1 Hz ≤ 435 Hz, millidecade above)',
        nameLocation: 'middle',
        nameGap: 26,
        nameTextStyle: axisName,
        axisLine,
        splitLine,
        axisLabel: axisTick,
      },
      yAxis: {
        type: 'value',
        name: 'PSD (dB re 1 µPa²/Hz)',
        nameTextStyle: axisName,
        axisLine,
        splitLine,
        axisLabel: axisTick,
      },
      series: [
        {
          name: 'Median HMD PSD',
          type: 'line',
          showSymbol: false,
          lineStyle: { color: INK.pressure, width: lineWidth },
          data: seriesData.freqs.map((f, i) => [f, seriesData.median[i] ?? 0]),
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: INK.motion, type: 'dashed', width: 1.2 },
            label: { formatter: '435 Hz HMD', color: INK.motion, fontSize: 10 },
            data: [{ xAxis: seriesData.crossover }],
          },
        },
      ],
    }),
    [seriesData],
  )

  const copyCommand = (id: string, cmd: string) => {
    void navigator.clipboard?.writeText(cmd)
    setCopiedId(id)
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800)
  }

  return (
    <>
      <ServiceBanner service={service} online={online} note="HMD ISO 18405 active" onRetry={onProbe} />
      <div className="readouts">
        <Readout label="Standard" value="HMD" detail="NOAA SoundCoop / ADEON" tone="pressure" />
        <Readout label="Crossover" value="435" unit="Hz" detail="1 Hz → millidecade" tone="motion" />
        <Readout label="Bands" value={String(seriesData.freqs.length)} detail="ISO 18405 dB re 1 µPa²/Hz" />
        <Readout label="Connectors" value="5" detail="Anonymous HTTPS + SHA-256" />
      </div>

      <div className="stage-grid stage-grid-split">
        <Panel
          label="Hybrid Millidecade Spectrum (HMD)"
          action={
            <ProvenanceBadge
              source={liveHmd ? 'live' : 'reference'}
              detail={liveHmd ? `GET :8001/v1/recordings/${sourceId}/hmd` : 'Reference HMD soundscape'}
            />
          }
        >
          <Chart option={chartOption} />
        </Panel>

        <Panel
          label="Public Open Ocean Soundscape Connectors"
          action={<span className="panel-meta">mariphony-vault CLI</span>}
        >
          <div className="table-wrap">
            <table className="data-table data-table-compact">
              <thead>
                <tr>
                  <th>Archive</th>
                  <th>DOI / Band</th>
                  <th>Format</th>
                  <th>CLI</th>
                </tr>
              </thead>
              <tbody>
                {PUBLIC_DATASETS.map((ds) => (
                  <tr key={ds.id}>
                    <td className="name">{ds.title}</td>
                    <td className="num-cell">{ds.doi}</td>
                    <td>
                      <Tag>{ds.format}</Tag>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="button button-xs"
                        onClick={() => copyCommand(ds.id, ds.cmd)}
                      >
                        {copiedId === ds.id ? 'Copied' : 'Copy CLI'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </>
  )
}
