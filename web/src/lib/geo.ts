import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson'
import type { StyleSpecification } from 'maplibre-gl'

export type LngLat = [number, number]

export const MAP_CENTER: LngLat = [-63.3, 44.15]
export const MAP_ZOOM = 6.05
export const MAP_BOUNDS: [number, number, number, number] = [-68.2, 41.6, -58.6, 46.8]

function landPolygon(coordinates: LngLat[]): Feature<Polygon> {
  const ring = coordinates[0][0] === coordinates[coordinates.length - 1][0] &&
    coordinates[0][1] === coordinates[coordinates.length - 1][1]
    ? coordinates
    : [...coordinates, coordinates[0]]
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: [ring] },
  }
}

export const LAND: FeatureCollection<Polygon> = {
  type: 'FeatureCollection',
  features: [
    // Nova Scotia mainland
    landPolygon([
      [-66.35, 45.05], [-65.3, 45.2], [-64.2, 45.35], [-63.0, 45.5], [-62.1, 45.25],
      [-61.4, 45.45], [-60.75, 45.95], [-60.35, 45.85], [-60.95, 45.05], [-61.45, 44.55],
      [-62.3, 44.45], [-63.1, 44.65], [-63.75, 44.45], [-64.5, 44.35], [-65.2, 43.95],
      [-65.75, 43.5], [-66.1, 43.6], [-65.85, 44.25], [-66.3, 44.6],
    ]),
    // Cape Breton Island
    landPolygon([
      [-61.3, 45.65], [-60.7, 46.0], [-60.3, 46.3], [-60.05, 46.05], [-60.55, 45.75],
      [-60.95, 45.5],
    ]),
    // New Brunswick
    landPolygon([
      [-68.0, 45.2], [-66.5, 45.15], [-65.3, 45.35], [-64.45, 45.7], [-64.6, 46.3],
      [-66.0, 46.55], [-68.0, 46.4],
    ]),
    // Prince Edward Island
    landPolygon([
      [-64.45, 46.65], [-63.2, 46.6], [-62.1, 46.45], [-62.5, 46.15], [-63.6, 46.25],
    ]),
    // Sable Island
    landPolygon([
      [-60.18, 43.92], [-59.82, 43.93], [-59.82, 43.98], [-60.18, 43.97],
    ]),
    // Newfoundland south coast
    landPolygon([
      [-59.9, 46.9], [-58.6, 47.1], [-58.6, 47.9], [-59.9, 47.9],
    ]),
  ],
}

export const BASEMAP_STYLE: StyleSpecification = {
  version: 8,
  name: 'mariphony-dark',
  sources: {
    land: { type: 'geojson', data: LAND },
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#09090B' } },
    { id: 'land-fill', type: 'fill', source: 'land', paint: { 'fill-color': '#1A1A20' } },
    {
      id: 'land-line',
      type: 'line',
      source: 'land',
      paint: { 'line-color': '#3A3A42', 'line-width': 1 },
    },
  ],
}

export const SHIPPING_LANE: LngLat[] = [
  [-66.9, 42.3], [-65.8, 42.95], [-64.6, 43.55], [-63.5, 44.0], [-62.35, 44.55],
  [-61.2, 45.2], [-60.3, 45.85],
]

export const LANE_BRANCH: LngLat[] = [
  [-63.5, 44.0], [-63.62, 44.45], [-63.6, 44.66],
]

export const LANE_GEOJSON: Feature<LineString> = {
  type: 'Feature',
  properties: {},
  geometry: { type: 'LineString', coordinates: SHIPPING_LANE },
}

export interface StressorZone {
  id: string
  label: string
  kind: 'mining' | 'wind' | 'seismic' | 'fishing'
  ring: LngLat[]
  note: string
}

function closed(ring: LngLat[]): LngLat[] {
  return [...ring, ring[0]]
}

export const STRESSORS: StressorZone[] = [
  {
    id: 'mining',
    label: 'Deep-sea mining · claim A',
    kind: 'mining',
    note: 'Polymetallic nodule claim, 1,850 km²',
    ring: closed([
      [-63.25, 42.55], [-62.25, 42.55], [-62.05, 43.05], [-63.05, 43.15],
    ]),
  },
  {
    id: 'wind',
    label: 'Floating wind · lease 1',
    kind: 'wind',
    note: 'Floating array, 48 × 15 MW, pile driving',
    ring: closed([
      [-64.5, 42.72], [-63.65, 42.68], [-63.55, 43.02], [-64.4, 43.08],
    ]),
  },
  {
    id: 'seismic',
    label: 'Seismic survey · block 7',
    kind: 'seismic',
    note: 'Airgun survey window, 60-day programme',
    ring: closed([
      [-65.3, 42.85], [-64.65, 42.82], [-64.55, 43.12], [-65.2, 43.18],
    ]),
  },
  {
    id: 'fishing',
    label: 'Small-vessel fishing grounds',
    kind: 'fishing',
    note: 'Inshore fleet, seasonal effort',
    ring: closed([
      [-65.85, 44.05], [-65.0, 43.98], [-64.55, 44.3], [-65.35, 44.55],
    ]),
  },
]

export interface VesselPoint {
  position: LngLat
  weight: number
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function gaussian(random: () => number): number {
  const u = Math.max(random(), 1e-9)
  const v = random()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

function samplePolyline(
  points: LngLat[],
  random: () => number,
  jitter: number,
): LngLat {
  const totalSegments = points.length - 1
  const segment = Math.min(totalSegments - 1, Math.floor(random() * totalSegments))
  const mix = random()
  const [aLon, aLat] = points[segment]
  const [bLon, bLat] = points[segment + 1]
  const lon = aLon + (bLon - aLon) * mix + gaussian(random) * jitter
  const lat = aLat + (bLat - aLat) * mix + gaussian(random) * jitter * 0.55
  return [
    Math.min(MAP_BOUNDS[2] - 0.1, Math.max(MAP_BOUNDS[0] + 0.1, lon)),
    Math.min(MAP_BOUNDS[3] - 0.1, Math.max(MAP_BOUNDS[1] + 0.1, lat)),
  ]
}

function isOnLand(point: LngLat): boolean {
  for (const feature of LAND.features) {
    const ring = feature.geometry.coordinates[0]
    let inside = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      const intersects =
        yi > point[1] !== yj > point[1] &&
        point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
      if (intersects) inside = !inside
    }
    if (inside) return true
  }
  return false
}

const coastalHotspots: { center: LngLat; spread: number; weight: number }[] = [
  { center: [-65.55, 44.3], spread: 0.22, weight: 0.9 },
  { center: [-64.4, 44.75], spread: 0.2, weight: 0.8 },
  { center: [-63.3, 44.75], spread: 0.22, weight: 0.7 },
  { center: [-62.1, 45.15], spread: 0.22, weight: 0.8 },
  { center: [-61.1, 45.45], spread: 0.2, weight: 0.6 },
  { center: [-60.05, 43.95], spread: 0.28, weight: 0.7 },
  { center: [-61.8, 44.05], spread: 0.35, weight: 0.5 },
]

function buildVessels(seed: number, count: number, coastal: boolean): VesselPoint[] {
  const random = mulberry32(seed)
  const points: VesselPoint[] = []
  let guard = 0
  while (points.length < count && guard < count * 12) {
    guard += 1
    if (!coastal) {
      const onBranch = random() < 0.18
      const point = samplePolyline(onBranch ? LANE_BRANCH : SHIPPING_LANE, random, onBranch ? 0.12 : 0.24)
      if (isOnLand(point)) continue
      points.push({ position: point, weight: 0.35 + random() * 0.65 })
    } else {
      const hotspot = coastalHotspots[Math.floor(random() * coastalHotspots.length)]
      const point: LngLat = [
        hotspot.center[0] + gaussian(random) * hotspot.spread,
        hotspot.center[1] + gaussian(random) * hotspot.spread * 0.55,
      ]
      if (
        point[0] < MAP_BOUNDS[0] + 0.15 ||
        point[0] > MAP_BOUNDS[2] - 0.15 ||
        point[1] < MAP_BOUNDS[1] + 0.15 ||
        point[1] > MAP_BOUNDS[3] - 0.15 ||
        isOnLand(point)
      ) {
        continue
      }
      points.push({ position: point, weight: hotspot.weight * (0.4 + random() * 0.6) })
    }
  }
  return points
}

export const AIS_VESSELS: VesselPoint[] = buildVessels(8123, 280, false)
export const NON_AIS_VESSELS: VesselPoint[] = buildVessels(4471, 220, true)

export function vesselGeoJson(points: VesselPoint[]): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: points.map((point) => ({
      type: 'Feature',
      properties: { weight: point.weight },
      geometry: { type: 'Point', coordinates: point.position },
    })),
  }
}

/** Build a polygon corridor around a polyline. Width is the full corridor width in nautical miles. */
export function corridorPolygon(line: LngLat[], widthNm: number): LngLat[] {
  const halfLat = widthNm / 2 / 60
  const left: LngLat[] = []
  const right: LngLat[] = []
  for (let index = 0; index < line.length; index += 1) {
    const previous = line[Math.max(0, index - 1)]
    const next = line[Math.min(line.length - 1, index + 1)]
    const cosLat = Math.cos((line[index][1] * Math.PI) / 180)
    const dx = (next[0] - previous[0]) * cosLat
    const dy = next[1] - previous[1]
    const length = Math.hypot(dx, dy) || 1
    const normalLon = (-dy / length) * (halfLat / cosLat)
    const normalLat = (dx / length) * halfLat
    left.push([line[index][0] + normalLon, line[index][1] + normalLat])
    right.push([line[index][0] - normalLon, line[index][1] - normalLat])
  }
  return [...left, ...right.reverse(), left[0]]
}

export function corridorLengthNm(line: LngLat[]): number {
  let total = 0
  for (let index = 1; index < line.length; index += 1) {
    const [aLon, aLat] = line[index - 1]
    const [bLon, bLat] = line[index]
    const midLat = ((aLat + bLat) / 2) * (Math.PI / 180)
    const dx = (bLon - aLon) * Math.cos(midLat)
    const dy = bLat - aLat
    total += Math.hypot(dx, dy) * 60
  }
  return total
}
