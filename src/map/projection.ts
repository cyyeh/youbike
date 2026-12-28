import { geoArea, geoMercator, geoPath } from 'd3-geo'
import type { GeoProjection } from 'd3-geo'
import type { Feature, Polygon } from 'geojson'
import type { Arc, Point } from '../lib/arcs'
import type { AreaGeometry, Atlas, DistrictProperties, Flow, Selection, Station } from '../data/types'
import { makeArc } from '../lib/arcs'
import { routeColor, stationName, transferStations } from '../lib/mrt'

export type MapSize = { width: number; height: number; dpr: number }
export type DistrictShape = {
  feature: Feature<AreaGeometry, DistrictProperties>
  index: number
  path: Path2D
  center: Point
}
export type Track = { path: Path2D; color: string }
export type MrtPoint = { point: Point; name: string; transfer: boolean }
export type FlowArc = { arc: Arc; value: number; distance: number }
export type MapGeometry = {
  projection: GeoProjection
  stations: Point[]
  districts: DistrictShape[]
  districtCenters: Point[]
  water: Path2D[]
  tracks: Track[]
  mrt: MrtPoint[]
  bounds: [Point, Point]
}

function quantile(sorted: number[], q: number) {
  return sorted[Math.round((sorted.length - 1) * q)]
}

function fitPoints(stations: Station[]): [Point, Point] {
  const lons = stations.map((station) => station.coordinates[0]).sort((a, b) => a - b)
  const lats = stations.map((station) => station.coordinates[1]).sort((a, b) => a - b)
  return [
    [quantile(lons, .02), quantile(lats, .02)],
    [quantile(lons, .98), quantile(lats, .98)],
  ]
}

// d3's spherical polygon winding is opposite to RFC 7946 for small polygons.
export function sphericalGeometry(geometry: AreaGeometry): AreaGeometry {
  function orient(coordinates: Polygon['coordinates']): Polygon['coordinates'] {
    return geoArea({ type: 'Polygon', coordinates }) > 2 * Math.PI
      ? coordinates.map((ring) => ring.slice().reverse())
      : coordinates
  }
  if (geometry.type === 'Polygon') return { ...geometry, coordinates: orient(geometry.coordinates) }
  return { ...geometry, coordinates: geometry.coordinates.map(orient) }
}

export function mapGeometry(atlas: Atlas, [width, height]: Point, points: [Point, Point]): MapGeometry {
  const padding = Math.min(24, width / 4, height / 4)
  const projection = geoMercator().fitExtent([[padding, padding], [width - padding, height - padding]],
    { type: 'MultiPoint', coordinates: points })
  const project = (point: number[]) => projection(point as Point)!
  const path = geoPath(projection)
  const districts = atlas.basemap.districts.features.map((original) => {
    const feature = { ...original, geometry: sphericalGeometry(original.geometry) }
    return {
      feature, path: new Path2D(path(feature) ?? ''), center: path.centroid(feature),
      index: atlas.districts.ids.indexOf(feature.properties.district_id),
    }
  })
  const districtCenters = new Array<Point>(atlas.districts.ids.length)
  districts.forEach((district) => { districtCenters[district.index] = district.center })
  const water = atlas.basemap.water.features.map((feature) => new Path2D(path(sphericalGeometry(feature.geometry)) ?? ''))
  const tracks = atlas.basemap.mrtLines.features.flatMap((feature) => {
    const color = routeColor(feature.properties.name)
    return color ? [{ color, path: new Path2D(path(feature) ?? '') }] : []
  })
  const names = atlas.basemap.mrtStations.features.map(({ properties }) => properties.name)
  const transfers = transferStations(names)
  const mrt = atlas.basemap.mrtStations.features.map((feature) => ({
    point: project(feature.geometry.coordinates),
    name: stationName(feature.properties.name),
    transfer: transfers.has(stationName(feature.properties.name)),
  }))
  return {
    projection, stations: atlas.stations.map(({ coordinates }) => project(coordinates)), districts, districtCenters,
    water, tracks, mrt, bounds: path.bounds({ type: 'FeatureCollection', features: districts.map(({ feature }) => feature) }),
  }
}

export { fitPoints }

export function visibleArcs(flows: Flow[], geometry: MapGeometry, selection: Selection | null) {
  const points = selection?.kind === 'district' ? geometry.districtCenters : geometry.stations
  return flows.flatMap(([origin, destination, value]): FlowArc[] => {
    const from = points[origin]
    const to = points[destination]
    if (!from || !to || origin === destination) return []
    const distance = Math.hypot(to[0] - from[0], to[1] - from[1])
    return distance > 0 ? [{ arc: makeArc(from, to), value, distance }] : []
  })
}
