import { geoContains } from 'd3-geo'
import type { Selection } from '../data/types'
import type { Point } from '../lib/arcs'
import type { MapGeometry } from './projection'

export function hitTest(geometry: MapGeometry, point: Point, scale: number): Selection | null {
  let best = (10 / scale) ** 2
  let station = -1
  geometry.stations.forEach(([x, y], index) => {
    const distance = (x - point[0]) ** 2 + (y - point[1]) ** 2
    if (distance < best) {
      best = distance
      station = index
    }
  })
  if (station >= 0) return { kind: 'station', index: station }
  const coordinates = geometry.projection.invert?.(point)
  if (!coordinates) return null
  const district = geometry.districts.find(({ feature }) => geoContains(feature, coordinates))
  return district ? { kind: 'district', index: district.index } : null
}
