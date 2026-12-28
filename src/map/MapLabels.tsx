import type { ZoomTransform } from 'd3-zoom'
import type { Atlas, Selection } from '../data/types'
import type { Point } from '../lib/arcs'
import type { MapGeometry, MapSize } from './projection'

type Label = { point: Point; text: string; kind: 'selected' | 'borrow' | 'return' | 'hub' | 'district' }
type Box = { x: number; y: number; right: number; bottom: number }

function overlaps(a: Box, b: Box) {
  return a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y
}

export function MapLabels({ atlas, geometry, size, transform, nets, selection, mrt, toolsSize }: {
  atlas: Atlas; geometry: MapGeometry; size: MapSize; transform: ZoomTransform
  nets: number[]; selection: Selection | null; mrt: boolean; toolsSize: MapSize
}) {
  const labels: Label[] = []
  if (selection) {
    const { kind, index } = selection
    labels.push(kind === 'station'
      ? { point: geometry.stations[index], text: atlas.stations[index].name, kind: 'selected' }
      : { point: geometry.districtCenters[index], text: atlas.districts.names[index], kind: 'selected' })
  } else {
    const ranked = nets.map((net, index) => ({ net, index })).sort((a, b) => b.net - a.net || a.index - b.index)
    for (const { net, index } of [...ranked.slice(0, 3), ...ranked.slice(-3).reverse()]) {
      if (net) labels.push({ point: geometry.stations[index], text: atlas.stations[index].name, kind: net > 0 ? 'borrow' : 'return' })
    }
  }
  const narrow = size.width < 520
  if (mrt) {
    for (const { point, transfer, name } of geometry.mrt) {
      if (transfer) labels.push({ point, text: name, kind: 'hub' })
    }
  }
  for (const { center, feature } of geometry.districts) {
    labels.push({ point: center, text: feature.properties.name, kind: 'district' })
  }

  // Match the zoom toolbar's right and bottom insets, with room for the text outline.
  const occupied: Box[] = [{
    x: size.width - toolsSize.width - 13,
    y: size.height - toolsSize.height - 16,
    right: size.width - 7,
    bottom: size.height - 10,
  }]
  const shownStations = new Set<string>()
  return <svg className="map-labels" width={size.width} height={size.height} aria-hidden="true">
    {labels.map(({ point, text, kind }, index) => {
      if (!point) return null
      const [px, py] = transform.apply(point)
      if (px < 0 || px > size.width || py < 0 || py > size.height) return null
      const selectedStation = kind === 'selected' && selection?.kind === 'station'
      const station = kind === 'selected' || kind === 'borrow' || kind === 'return'
      const stationKey = text.replace(/\s*[(（][^()（）]*出口[)）]\s*$/, '')
      if (station && shownStations.has(stationKey)) return null
      const name = kind === 'borrow' || kind === 'return' ? stationKey : text
      const label = kind !== 'selected' && narrow && name.length > 12 ? name.slice(0, 11) + '…' : name
      const width = Math.min(size.width - 14, label.length * (kind === 'selected' ? 13 : 12) + 4)
      const candidates = station
        ? [[px + 10, py - 12], [px - width - 7, py - 12], [px + 10, py + 23], [px - width - 7, py + 23]]
        : [[px - width / 2, py - (kind === 'hub' ? 8 : 0)]]
      const placement = candidates.map(([x, y]) => ({
        x: Math.min(size.width - width - 7, Math.max(7, x)),
        y: Math.min(size.height - 9, y),
      })).find(({ x, y }) => y >= 45 && !occupied.some((box) =>
        overlaps(box, { x: x - 3, y: y - 14, right: x + width, bottom: y + 5 })))
      if (!placement && !selectedStation) return null
      if (placement) {
        const { x, y } = placement
        occupied.push({ x: x - 3, y: y - 14, right: x + width, bottom: y + 5 })
        if (station) shownStations.add(stationKey)
      }
      return <g key={index} className={`map-label map-label--${kind}`}>
        {selectedStation && <circle cx={px} cy={py} r="15" className="map-selection-ring" />}
        {placement && <text x={placement.x} y={placement.y}>{label}</text>}
      </g>
    })}
  </svg>
}
