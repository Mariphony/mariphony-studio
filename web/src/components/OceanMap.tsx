import type { Layer, PickingInfo } from '@deck.gl/core'
import { MapboxOverlay } from '@deck.gl/mapbox'
import { Map as MapLibreMap, setWorkerUrl, type IControl } from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useRef, useState } from 'react'
import { BASEMAP_STYLE, MAP_BOUNDS } from '../lib/geo'

// Vite must serve the worker as a bundled asset; the pre-bundled dependency URL does not resolve in dev.
setWorkerUrl(maplibreWorkerUrl)

export interface MapLegendItem {
  label: string
  color: string
}

interface OceanMapProps {
  layers: Layer[]
  ariaLabel: string
  legend?: MapLegendItem[]
  formatTooltip?: (info: PickingInfo) => string | null
}

const cloneLayers = (list: Layer[]): Layer[] => list.map((layer) => layer.clone({}) as Layer)

export function OceanMap({ layers, ariaLabel, legend, formatTooltip }: OceanMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<MapboxOverlay | null>(null)
  const layersRef = useRef(layers)
  const tooltipFnRef = useRef(formatTooltip)
  const [failed, setFailed] = useState(false)
  const [tooltip, setTooltip] = useState<{ x: number; y: number; text: string } | null>(null)

  useEffect(() => {
    layersRef.current = layers
  }, [layers])

  useEffect(() => {
    tooltipFnRef.current = formatTooltip
  }, [formatTooltip])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let map: MapLibreMap | null = null
    let disposed = false
    let failTimer = 0
    try {
      map = new MapLibreMap({
        container,
        style: BASEMAP_STYLE,
        bounds: [
          [MAP_BOUNDS[0], MAP_BOUNDS[1]],
          [MAP_BOUNDS[2], MAP_BOUNDS[3]],
        ],
        fitBoundsOptions: { padding: 18 },
        maxBounds: MAP_BOUNDS,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      })
      map.on('load', () => {
        if (disposed || !map) return
        const overlay = new MapboxOverlay({
          interleaved: false,
          layers: cloneLayers(layersRef.current),
          onHover: (info) => {
            const text = tooltipFnRef.current?.(info) ?? null
            if (text && info.x >= 0 && info.y >= 0) {
              setTooltip({ x: info.x + 12, y: info.y + 12, text })
            } else {
              setTooltip(null)
            }
          },
        })
        map.addControl(overlay as unknown as IControl)
        overlayRef.current = overlay
      })
    } catch {
      overlayRef.current?.finalize()
      overlayRef.current = null
      map?.remove()
      failTimer = window.setTimeout(() => setFailed(true), 0)
    }

    const observer = new ResizeObserver(() => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        map?.resize()
      }
    })
    observer.observe(container)

    return () => {
      disposed = true
      observer.disconnect()
      window.clearTimeout(failTimer)
      overlayRef.current?.finalize()
      overlayRef.current = null
      map?.remove()
    }
  }, [])

  useEffect(() => {
    const container = containerRef.current
    if (container && container.clientWidth > 0 && container.clientHeight > 0) {
      overlayRef.current?.setProps({ layers: cloneLayers(layers) })
    }
  }, [layers])

  return (
    <div className="map-wrap" role="region" aria-label={ariaLabel}>
      <div ref={containerRef} className="map-canvas" />
      {legend && legend.length > 0 && (
        <div className="map-overlay-legend" aria-label="Map legend">
          {legend.map((item) => (
            <div className="map-legend-item" key={item.label}>
              <span className="map-legend-swatch" style={{ background: item.color }} />
              <span>{item.label}</span>
            </div>
          ))}
        </div>
      )}
      {tooltip && (
        <div
          className="map-tooltip"
          style={{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }}
        >
          {tooltip.text}
        </div>
      )}
      {failed && <div className="map-fallback">Map rendering unavailable in this browser</div>}
    </div>
  )
}
