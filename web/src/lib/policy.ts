import { corridorLengthNm, SHIPPING_LANE } from './geo'

export type ComplianceStatus = 'PASS' | 'CAUTION' | 'FAIL'

export interface TaxonThreshold {
  id: string
  label: string
  splLimitDb: number
  accelLimitDb: number
  note: string
}

/** Screening thresholds in dB re 1 uPa (SPL) and dB re 1 um/s^2 (particle acceleration). */
export const TAXA: TaxonThreshold[] = [
  {
    id: 'right_whale',
    label: 'North Atlantic right whale',
    splLimitDb: 150,
    accelLimitDb: 140,
    note: 'Behavioural disturbance screening',
  },
  {
    id: 'fin_whale',
    label: 'Fin whale',
    splLimitDb: 160,
    accelLimitDb: 140,
    note: 'Low-frequency communication band',
  },
  {
    id: 'ziphiidae',
    label: 'Ziphiidae (beaked whales)',
    splLimitDb: 120,
    accelLimitDb: 140,
    note: 'Strict behavioural & sonar ceiling (120 dB caution / 140 dB fail)',
  },
  {
    id: 'harbour_porpoise',
    label: 'Harbour porpoise',
    splLimitDb: 140,
    accelLimitDb: 140,
    note: 'High-frequency specialist',
  },
  {
    id: 'atlantic_cod',
    label: 'Atlantic cod',
    splLimitDb: 150,
    accelLimitDb: 112,
    note: 'Spawning aggregation (swim bladder)',
  },
  {
    id: 'reef_fish',
    label: 'Reef fish larvae',
    splLimitDb: 145,
    accelLimitDb: 105,
    note: 'Early life-stage particle-motion sensitivity',
  },
]

export const CORRIDOR_SPEED_LIMIT_KN = 10

export interface ComplianceParams {
  sourceLevelDb: number
  rangeM: number
  frequencyHz: number
  speedKn: number
  corridorWidthNm: number
}

export interface ComplianceRow {
  taxon: TaxonThreshold
  splDb: number
  splMarginDb: number
  accelDb: number
  accelMarginDb: number
  worstMarginDb: number
  status: ComplianceStatus
}

export interface ComplianceResult {
  rows: ComplianceRow[]
  overall: ComplianceStatus
  passCount: number
  cautionCount: number
  failCount: number
  maxExceedanceDb: number
  receivedSplDb: number
  particleAccelDb: number
  transmissionLossDb: number
  speedReductionDb: number
  corridorLimitKn: number
  speedCompliant: boolean
  corridorLengthNm: number
}

function approxSeawaterAbsorptionDbPerKm(frequencyHz: number): number {
  // Simplified Thorp / Francois-Garrison reference curve (T=10 C, S=35 PSU, pH=8.1)
  const fKhz = Math.max(0.01, frequencyHz / 1000)
  const f2 = fKhz * fKhz
  return (0.11 * f2) / (1 + f2) + (44 * f2) / (4100 + f2) + 2.75e-4 * f2 + 0.003 * (f2 / (0.04 + f2))
}

export function evaluateCompliance(params: ComplianceParams): ComplianceResult {
  // Ross (1976) broadband speed-to-noise scaling relative to 18 kn reference (clamped >= 0)
  const speedReductionDb = Math.max(0, 60 * Math.log10(18 / Math.max(1, params.speedKn)))
  const alphaDbKm = approxSeawaterAbsorptionDbPerKm(params.frequencyHz)
  const transmissionLossDb =
    20 * Math.log10(Math.max(1, params.rangeM)) + alphaDbKm * (params.rangeM / 1000)
  const receivedSplDb = params.sourceLevelDb - speedReductionDb - transmissionLossDb
  // Plane-wave conversion: La (dB re 1 um/s^2) = Lp (dB re 1 uPa) + 20*log10(2*pi*f / (rho*c))
  const rhoC = 1025 * 1500
  const particleAccelDb =
    receivedSplDb + 20 * Math.log10((2 * Math.PI * Math.max(1, params.frequencyHz)) / rhoC)
  const rows: ComplianceRow[] = TAXA.map((taxon) => {
    const splMarginDb = receivedSplDb - taxon.splLimitDb
    const accelMarginDb = particleAccelDb - taxon.accelLimitDb
    const worstMarginDb = Math.max(splMarginDb, accelMarginDb)
    const status: ComplianceStatus =
      worstMarginDb > 0 ? 'FAIL' : worstMarginDb > -6 ? 'CAUTION' : 'PASS'
    return {
      taxon,
      splDb: receivedSplDb,
      splMarginDb,
      accelDb: particleAccelDb,
      accelMarginDb,
      worstMarginDb,
      status,
    }
  })
  const failCount = rows.filter((row) => row.status === 'FAIL').length
  const cautionCount = rows.filter((row) => row.status === 'CAUTION').length
  const passCount = rows.length - failCount - cautionCount
  const overall: ComplianceStatus = failCount > 0 ? 'FAIL' : cautionCount > 0 ? 'CAUTION' : 'PASS'
  return {
    rows,
    overall,
    passCount,
    cautionCount,
    failCount,
    maxExceedanceDb: Math.max(...rows.map((row) => row.worstMarginDb)),
    receivedSplDb,
    particleAccelDb,
    transmissionLossDb,
    speedReductionDb,
    corridorLimitKn: CORRIDOR_SPEED_LIMIT_KN,
    speedCompliant: params.speedKn <= CORRIDOR_SPEED_LIMIT_KN,
    corridorLengthNm: corridorLengthNm(SHIPPING_LANE),
  }
}

export interface EiaDocument {
  markdown: string
  html: string
  filenameBase: string
}

function signed(value: number, digits = 1): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`
}

export function buildEia(params: ComplianceParams, result: ComplianceResult): EiaDocument {
  const generated = new Date().toISOString().slice(0, 10)
  const filenameBase = `mariphony-eia-${generated}`
  const matrixRows = result.rows
    .map(
      (row) =>
        `| ${row.taxon.label} | ${row.splDb.toFixed(1)} | ${row.taxon.splLimitDb} | ${signed(
          row.splMarginDb,
        )} | ${row.accelDb.toFixed(1)} | ${row.taxon.accelLimitDb} | ${row.status} |`,
    )
    .join('\n')

  const reportHtmlRows = result.rows
    .map(
      (row) =>
        `<tr><td>${row.taxon.label}</td><td class="n">${row.splDb.toFixed(1)}</td><td class="n">${row.taxon.splLimitDb}</td><td class="n">${signed(
          row.splMarginDb,
        )}</td><td class="n">${row.accelDb.toFixed(1)}</td><td class="n">${row.taxon.accelLimitDb}</td><td><span class="s s-${row.status}">${row.status}</span></td></tr>`,
    )
    .join('\n')

  const markdown = `# Environmental Impact Assessment — Underwater Noise Screening

**Document:** ${filenameBase}
**Generated:** ${generated} (Mariphony Studio, automated screening draft)
**Status:** DRAFT FOR EXPERT REVIEW

## 1. Activity description

- Source level: ${params.sourceLevelDb.toFixed(1)} dB re 1 uPa at 1 m
- Assessment range: ${params.rangeM.toFixed(0)} m
- Dominant frequency: ${params.frequencyHz.toFixed(0)} Hz
- Transit speed: ${params.speedKn.toFixed(1)} kn (corridor limit ${result.corridorLimitKn} kn)
- Slowdown corridor width: ${params.corridorWidthNm.toFixed(1)} nm over ${result.corridorLengthNm.toFixed(0)} nm of lane

## 2. Propagation model

- Speed-reduction source benefit: ${result.speedReductionDb.toFixed(2)} dB
- Spreading + absorption loss: ${result.transmissionLossDb.toFixed(1)} dB
- Received sound pressure level: ${result.receivedSplDb.toFixed(1)} dB re 1 uPa
- Received particle acceleration level: ${result.particleAccelDb.toFixed(1)} dB re 1 um/s^2

## 3. Multi-taxa compliance matrix

| Taxon | SPL (dB) | SPL limit | Margin | Accel (dB) | Accel limit | Status |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
${matrixRows}

Overall determination: **${result.overall}** (${result.passCount} pass, ${result.cautionCount} caution, ${result.failCount} fail; worst margin ${signed(
    result.maxExceedanceDb,
  )} dB).

## 4. Mitigation measures

- Enforce the ${result.corridorLimitKn} kn speed limit inside the whale-safe corridor (${result.corridorLengthNm.toFixed(
    0,
  )} nm).
${
  result.speedCompliant
    ? '- Current transit speed is compliant with the corridor limit.'
    : `- Current transit speed exceeds the corridor limit by ${(params.speedKn - result.corridorLimitKn).toFixed(
        1,
      )} kn. Reduce speed or widen the buffer.`
}
- Maintain visual and passive-acoustic observers before and during transit.
- Apply soft-start for impulsive or construction sources and pause during detected whale presence.
- Re-run this screening when source level, range, speed, or corridor geometry changes.

## 5. Limitations

This automated screening uses fixed illustrative thresholds. It is a technical screening draft, not a regulatory decision. A qualified acoustic specialist must confirm thresholds, propagation assumptions, and local legal requirements.

## 6. Review

Prepared with Mariphony Studio. Machine-generated draft for expert review.
`

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${filenameBase}</title>
<style>
  body { margin: 0; padding: 28px 32px; background: #fafafa; color: #111113; font-family: Inter, system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 13px; line-height: 1.55; }
  h1 { margin: 0 0 4px; font-size: 18px; font-weight: 600; letter-spacing: -0.01em; }
  h2 { margin: 24px 0 8px; font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: #52525b; }
  p { margin: 6px 0; }
  .meta { font-family: "JetBrains Mono", ui-monospace, Menlo, monospace; font-size: 10.5px; color: #52525b; }
  ul { margin: 6px 0; padding-left: 18px; }
  li { margin: 3px 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11.5px; }
  th { padding: 6px 8px; border-bottom: 1px solid #d4d4d8; font-size: 10px; letter-spacing: 0.05em; text-transform: uppercase; text-align: left; color: #52525b; }
  td { padding: 6px 8px; border-bottom: 1px solid #e4e4e7; }
  th.n, td.n { text-align: right; font-family: "JetBrains Mono", ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; }
  .s { font-family: "JetBrains Mono", ui-monospace, Menlo, monospace; font-size: 10px; letter-spacing: 0.04em; }
  .s-PASS { color: #3f3f46; }
  .s-CAUTION { color: #b45309; }
  .s-FAIL { color: #be123c; }
  .foot { margin-top: 24px; padding-top: 10px; border-top: 1px solid #d4d4d8; font-size: 11px; color: #52525b; }
</style>
</head>
<body>
<h1>Environmental Impact Assessment — Underwater Noise Screening</h1>
<p class="meta">${filenameBase} · ${generated} · DRAFT FOR EXPERT REVIEW</p>

<h2>1. Activity description</h2>
<ul>
  <li>Source level: ${params.sourceLevelDb.toFixed(1)} dB re 1 uPa at 1 m</li>
  <li>Assessment range: ${params.rangeM.toFixed(0)} m</li>
  <li>Dominant frequency: ${params.frequencyHz.toFixed(0)} Hz</li>
  <li>Transit speed: ${params.speedKn.toFixed(1)} kn (corridor limit ${result.corridorLimitKn} kn)</li>
  <li>Slowdown corridor width: ${params.corridorWidthNm.toFixed(1)} nm over ${result.corridorLengthNm.toFixed(0)} nm of lane</li>
</ul>

<h2>2. Propagation model</h2>
<ul>
  <li>Speed-reduction source benefit: ${result.speedReductionDb.toFixed(2)} dB</li>
  <li>Spreading + absorption loss: ${result.transmissionLossDb.toFixed(1)} dB</li>
  <li>Received sound pressure level: ${result.receivedSplDb.toFixed(1)} dB re 1 uPa</li>
  <li>Received particle acceleration level: ${result.particleAccelDb.toFixed(1)} dB re 1 um/s^2</li>
</ul>

<h2>3. Multi-taxa compliance matrix</h2>
<table>
  <thead><tr><th>Taxon</th><th class="n">SPL dB</th><th class="n">SPL limit</th><th class="n">Margin</th><th class="n">Accel dB</th><th class="n">Accel limit</th><th>Status</th></tr></thead>
  <tbody>
${reportHtmlRows}
  </tbody>
</table>
<p><strong>Overall determination: ${result.overall}</strong> — ${result.passCount} pass, ${result.cautionCount} caution, ${result.failCount} fail; worst margin ${signed(
    result.maxExceedanceDb,
  )} dB.</p>

<h2>4. Mitigation measures</h2>
<ul>
  <li>Enforce the ${result.corridorLimitKn} kn speed limit inside the whale-safe corridor (${result.corridorLengthNm.toFixed(0)} nm).</li>
  <li>${
    result.speedCompliant
      ? 'Current transit speed is compliant with the corridor limit.'
      : `Current transit speed exceeds the corridor limit by ${(params.speedKn - result.corridorLimitKn).toFixed(1)} kn. Reduce speed or widen the buffer.`
  }</li>
  <li>Maintain visual and passive-acoustic observers before and during transit.</li>
  <li>Apply soft-start for impulsive or construction sources and pause during detected whale presence.</li>
  <li>Re-run this screening when source level, range, speed, or corridor geometry changes.</li>
</ul>

<h2>5. Limitations</h2>
<p>This automated screening uses fixed illustrative thresholds. It is a technical screening draft, not a regulatory decision. A qualified acoustic specialist must confirm thresholds, propagation assumptions, and local legal requirements.</p>

<p class="foot">Prepared with Mariphony Studio ${generated}. Machine-generated draft for expert review.</p>
</body>
</html>`

  return { markdown, html, filenameBase }
}

export function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
