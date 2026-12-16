import { useState, type ReactNode } from 'react'
import type { ServiceConfig } from '../lib/services'
import { Slider } from './ui/slider'

export type Tone = 'neutral' | 'pressure' | 'motion' | 'alert'

interface ReadoutProps {
  label: string
  value?: string
  unit?: string
  tone?: Tone
  detail?: string
}

export function Readout({ label, value = '—', unit, tone = 'neutral', detail }: ReadoutProps) {
  return (
    <div className="readout">
      <span className="readout-label">{label}</span>
      <span className={`readout-value ${tone === 'neutral' ? '' : `tone-${tone}`}`}>
        {value}
        {unit && <span className="readout-unit">{unit}</span>}
      </span>
      {detail && <span className="readout-detail">{detail}</span>}
    </div>
  )
}

interface PanelProps {
  label: string
  action?: ReactNode
  footer?: ReactNode
  children: ReactNode
  className?: string
}

export function Panel({ label, action, footer, children, className }: PanelProps) {
  return (
    <section className={`panel ${className ?? ''}`}>
      <header className="panel-head">
        <span className="panel-label">{label}</span>
        {action}
      </header>
      <div className="panel-body">{children}</div>
      {footer}
    </section>
  )
}

interface ParamProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit: string
  digits?: number
  onChange: (value: number) => void
}

const bound = (value: number) => {
  if (Number.isInteger(value)) return String(value)
  return String(Number(value.toPrecision(4)))
}

export function Param({
  label,
  value,
  min,
  max,
  step,
  unit,
  digits = 2,
  onChange,
}: ParamProps) {
  const [draft, setDraft] = useState<string | null>(null)

  const commitDraft = () => {
    if (draft === null) return
    const parsed = Number.parseFloat(draft)
    if (Number.isFinite(parsed)) {
      onChange(Math.min(max, Math.max(min, parsed)))
    }
    setDraft(null)
  }

  return (
    <div className="param">
      <div className="param-head">
        <span className="param-label">{label}</span>
        <span className="param-field">
          <input
            className="param-input"
            type="text"
            inputMode="decimal"
            aria-label={unit ? `${label} (${unit})` : label}
            value={draft ?? value.toFixed(digits)}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commitDraft}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                commitDraft()
                event.currentTarget.blur()
              } else if (event.key === 'Escape') {
                setDraft(null)
                event.currentTarget.blur()
              }
            }}
          />
          {unit && <span className="param-unit">{unit}</span>}
        </span>
      </div>
      <Slider label={label} value={value} min={min} max={max} step={step} onChange={onChange} />
      <div className="param-scale">
        <span>{bound(min)}</span>
        <span>{bound(max)}</span>
      </div>
    </div>
  )
}

interface SegOption<T extends string> {
  value: T
  label: string
}

interface SegProps<T extends string> {
  label: string
  value: T
  options: SegOption<T>[]
  onChange: (value: T) => void
  full?: boolean
}

export function Seg<T extends string>({ label, value, options, onChange, full }: SegProps<T>) {
  return (
    <div className={`seg ${full ? 'seg-full' : ''}`} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Tag({
  children,
  tone = 'neutral',
}: {
  children: ReactNode
  tone?: Tone
}) {
  return <span className={`tag ${tone === 'neutral' ? '' : `tag-${tone}`}`}>{children}</span>
}

interface ServiceBannerProps {
  service: ServiceConfig
  online: boolean | null
  note: string
  onRetry: () => void
}

export function ServiceBanner({ service, online, note, onRetry }: ServiceBannerProps) {
  if (online !== false) return null
  return (
    <div className="banner" role="status">
      <i className="banner-dot" />
      <strong>{service.label} API offline</strong>
      <span className="banner-url">{service.url}</span>
      <span className="banner-spacer" />
      <span>{note}</span>
      <button type="button" className="button button-xs" onClick={onRetry}>
        Retry
      </button>
    </div>
  )
}

export function ServiceOnline({ online }: { online: boolean | null }) {
  return (
    <span className={`panel-meta ${online ? 'tone-live' : ''}`}>
      {online === null ? 'Checking API' : online ? 'API live' : 'API offline'}
    </span>
  )
}

export function ProvenanceBadge({
  source,
  detail,
}: {
  source: 'live' | 'local' | 'reference'
  detail?: string
}) {
  const isLive = source === 'live'
  const label = isLive ? 'LIVE API' : source === 'reference' ? 'REFERENCE' : 'LOCAL MODEL'
  return (
    <span
      className={`provenance-pill ${isLive ? 'provenance-pill-live' : 'provenance-pill-local'}`}
      title={detail}
    >
      {label}
    </span>
  )
}

export function LoadingState({ label }: { label: string }) {
  return (
    <div className="state" role="status">
      <span className="spinner" />
      <span>{label}</span>
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="state state-error" role="alert">
      <span>Service unavailable</span>
      <span className="state-detail">{message}</span>
      <button type="button" className="button" onClick={onRetry}>
        Retry
      </button>
    </div>
  )
}
